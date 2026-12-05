import { createHash, randomUUID } from 'node:crypto';
import { adminClient, apiError, authenticate, gatewayOidcToken, HttpError, privateJson, readBody, uuid } from '../server/http.ts';
import { generateCommentary } from '../server/ai.ts';
import { calculateLeaderboardStats } from '../src/services/leaderboardService.ts';
import type { RatingWithRelations } from '../src/types/index.ts';
import { parseAnswers } from '../shared/roastProfile.ts';

export async function POST(request: Request): Promise<Response> {
    try {
        const { client } = await authenticate(request);
        const { data: organizer, error: accessError } = await client.rpc('is_tasting_organizer');
        if (accessError) throw accessError;
        if (organizer !== true) throw new HttpError(403, 'Bare arrangøren kan starte nissen.');
        const body = await readBody(request);
        if (!uuid(body.sessionId) || !['beer', 'award'].includes(String(body.kind))) throw new HttpError(400, 'Ugyldig smaking eller kommentar.');
        const { data: session, error: sessionError } = await client.from('sessions').select('host_id').eq('id', body.sessionId).maybeSingle();
        if (sessionError) throw sessionError;
        if (!session?.host_id) throw new HttpError(404, 'Fant ikke smakingen.');
        const admin = adminClient();
        const { data: participants, error: participantsError } = await admin.from('session_participants').select('user_id').eq('session_id', body.sessionId);
        if (participantsError) throw participantsError;
        const ids = [...new Set([session.host_id, ...(participants || []).map(p => p.user_id as string)])];
        const { data: ratings, error: ratingsError } = await admin.from('ratings').select('*,beers(*),profiles(full_name)').eq('session_id', body.sessionId).in('user_id', ids);
        if (ratingsError) throw ratingsError;
        const stats = calculateLeaderboardStats((ratings || []) as unknown as RatingWithRelations[], 'all');
        let facts: unknown;
        let targetIds: string[];
        if (body.kind === 'beer') {
            if (!uuid(body.beerId)) throw new HttpError(400, 'Velg et øl.');
            const score = stats.beerScores.find(s => s.beer.id === body.beerId);
            if (!score || ids.some(id => !score.ratings.some(r => r.user_id === id))) throw new HttpError(409, 'Vent til alle deltakerne har vurdert ølet.');
            targetIds = score.ratings.map(r => r.user_id);
            facts = { kind: 'beer', beer: score.beer.name, avgScore: score.avgScore, maxScore: 15,
                ratings: score.ratings.slice().sort((a,b) => a.user_id.localeCompare(b.user_id)).map(r => ({ userId: r.user_id, name: r.profiles?.full_name || 'Anonym', total: r.taste + r.mouthfeel + r.overall, comment: r.comment?.slice(0, 300) })) };
        } else {
            const awards = {
                tasteMaster: { title: 'Smaksdommeren', winner: stats.funStats.tasteMaster },
                mouthfeelMaster: { title: 'Munnfølelsesentusiast', winner: stats.funStats.mouthfeelMaster },
                mostConsistent: { title: 'Jevneste dommer', winner: stats.funStats.mostConsistent },
            };
            if (typeof body.award !== 'string' || !(body.award in awards)) throw new HttpError(400, 'Ukjent utmerkelse.');
            const award = awards[body.award as keyof typeof awards];
            if (!award.winner) throw new HttpError(409, 'Det er ikke nok vurderinger til denne utmerkelsen.');
            facts = { kind: 'award', ...award };
            targetIds = [award.winner.userId];
        }
        const item = JSON.stringify(['text', body.kind, body.kind === 'beer' ? body.beerId : body.award, facts]);
        const key = createHash('sha256').update(item).digest('hex');
        const cache = admin.from('tasting_audio');
        const { data: saved, error: cacheError } = await cache.select('commentary').eq('session_id', body.sessionId).eq('item', key).maybeSingle();
        if (cacheError) throw cacheError;
        if (saved?.commentary) return privateJson({ commentary: saved.commentary });
        const { data: profiles, error: profileError } = await admin.from('participant_roast_profiles').select('user_id,answers,boundaries').in('user_id', targetIds);
        if (profileError) throw profileError;
        const { data: followups, error: followupError } = await admin.from('roast_profile_followups').select('user_id,question,answer').in('user_id', targetIds).not('question', 'is', null);
        if (followupError) throw followupError;
        const contextProfiles = (profiles || []).map(p => ({ userId: p.user_id, answers: parseAnswers(p.answers), boundaries: p.boundaries,
            followups: (followups || []).filter(f => f.user_id === p.user_id && f.answer.trim()).map(f => ({ question: f.question, answer: f.answer })) }));
        const token = randomUUID();
        const { data: reserved, error: reserveError } = await admin.rpc('reserve_tasting_audio', {
            target: body.sessionId, cache_key: key, token,
        });
        if (reserveError) throw reserveError;
        if (!reserved) throw new HttpError(409, 'Kommentaren lages nå. Prøv igjen om litt.');
        try {
            const commentary = await generateCommentary({ facts, profiles: contextProfiles }, gatewayOidcToken(request));
            const { error: saveError } = await cache.update({ commentary, reservation: null, reserved_until: null })
                .eq('session_id', body.sessionId).eq('item', key).eq('reservation', token).select('item').single();
            if (saveError) throw saveError;
            return privateJson({ commentary });
        } catch (error) {
            await cache.delete().eq('session_id', body.sessionId).eq('item', key).eq('reservation', token);
            throw error;
        }
    } catch (error) { return apiError(error); }
}
