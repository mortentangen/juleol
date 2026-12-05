import { adminClient, apiError, authenticate, gatewayOidcToken, HttpError, privateJson, readBody } from '../server/http.ts';
import { generateFollowup } from '../server/ai.ts';
import { MAX_ANSWER_LENGTH, parseAnswers, type ProfileAnswers } from '../shared/roastProfile.ts';

function parseFollowupAnswers(value: unknown) {
    if (!Array.isArray(value) || value.length > 2) throw new HttpError(400, 'Ugyldige oppfølgingssvar.');
    const answers = new Map<number, string>();
    for (const item of value) {
        if (!item || (item.slot !== 1 && item.slot !== 2) || answers.has(item.slot)
            || typeof item.answer !== 'string' || item.answer.length > MAX_ANSWER_LENGTH) {
            throw new HttpError(400, 'Ugyldige oppfølgingssvar.');
        }
        answers.set(item.slot, item.answer.trim());
    }
    return answers;
}

export async function POST(request: Request): Promise<Response> {
    let release: (() => Promise<void>) | undefined;
    try {
        const { client, user } = await authenticate(request);
        const body = await readBody(request);
        let answers: ProfileAnswers;
        try { answers = parseAnswers(body.answers); }
        catch (error) { throw new HttpError(400, error instanceof Error ? error.message : 'Ugyldige profilsvar.'); }
        if (!Object.values(answers).some(Boolean)) throw new HttpError(400, 'Skriv minst ett svar først.');
        const followupAnswers = parseFollowupAnswers(body.followupAnswers);
        const replaceSlot = body.replaceSlot;
        const expectedQuestion = body.expectedQuestion;
        if (replaceSlot !== undefined && replaceSlot !== 1 && replaceSlot !== 2) {
            throw new HttpError(400, 'Ugyldig oppfølgingsspørsmål.');
        }
        if (expectedQuestion !== undefined && (replaceSlot === undefined || typeof expectedQuestion !== 'string' ||
            expectedQuestion.length < 1 || expectedQuestion.length > 200)) {
            throw new HttpError(400, 'Ugyldig oppfølgingsspørsmål.');
        }
        const { data: organizer, error: accessError } = await client.rpc('is_tasting_organizer');
        if (accessError) throw accessError;
        if (organizer !== true) {
            const { data: tasting, error: membershipError } = await client.from('sessions')
                .select('id, session_participants!inner(user_id)')
                .eq('session_participants.user_id', user.id)
                .eq('is_active', true)
                .limit(1)
                .maybeSingle();
            if (membershipError) throw membershipError;
            if (!tasting) throw new HttpError(403, 'Bli med i en åpen smaking for å få oppfølgingsspørsmål.');
        }
        const admin = adminClient();
        // A question needs a profile row even before the user has saved any answers.
        const { error: profileError } = await client.from('participant_roast_profiles')
            .upsert({ user_id: user.id }, { onConflict: 'user_id', ignoreDuplicates: true, defaultToNull: false });
        if (profileError) throw profileError;
        const token = crypto.randomUUID();
        const { data: slot, error: reserveError } = await admin.rpc('reserve_roast_followup', {
            target: user.id, reservation: token, ...(replaceSlot !== undefined ? { replace_slot: replaceSlot } : {}),
        });
        if (reserveError) throw reserveError;
        if (!slot) throw new HttpError(409, replaceSlot === undefined
            ? 'Du har allerede to spørsmål, eller et spørsmål lages nå.'
            : 'Spørsmålet kunne ikke erstattes. Oppdater siden og prøv igjen.');
        release = async () => {
            const table = admin.from('roast_profile_followups');
            const cleanup = replaceSlot === undefined
                ? table.delete().is('question', null)
                : table.update({ reservation: null, reserved_until: null });
            await cleanup.eq('user_id', user.id).eq('slot', slot).eq('reservation', token);
        };
        const { data: previous, error: previousError } = await admin.from('roast_profile_followups').select('slot,question').eq('user_id', user.id).not('question', 'is', null).order('slot');
        if (previousError) throw previousError;
        if (expectedQuestion !== undefined && previous?.find(item => item.slot === replaceSlot)?.question !== expectedQuestion) {
            throw new HttpError(409, 'Spørsmålet er allerede endret. Oppdater siden og prøv igjen.');
        }
        // Deliberately omit boundaries: they must never inspire follow-up questions.
        const question = await generateFollowup({
            answers,
            previous: (previous || []).map(({ slot, question }) => ({
                question, answer: slot === replaceSlot ? '' : followupAnswers.get(slot) ?? '',
            })),
        }, gatewayOidcToken(request));
        if (previous?.some(item => item.question === question)) throw new HttpError(502, 'Nissen gjentok et spørsmål. Prøv igjen.');
        const { data: saved, error: saveError } = await admin.from('roast_profile_followups')
            .update({ question, ...(replaceSlot !== undefined ? { answer: '' } : {}), reservation: null, reserved_until: null })
            .eq('user_id', user.id).eq('slot', slot).eq('reservation', token)
            .select('user_id,slot,question,answer').single();
        if (saveError) throw saveError;
        release = undefined;
        return privateJson({ followup: saved });
    } catch (error) { return apiError(error); }
    finally { await release?.().catch(() => undefined); }
}
