import { createHash, randomUUID } from 'node:crypto';
import { adminClient, apiError, authenticate, HttpError, readBody, uuid } from '../server/http.ts';
import { privateMp3, requireSpeechConfig, speechLanguage, speechModel, synthesizeCommentary } from '../server/speech.ts';

export async function POST(request: Request): Promise<Response> {
    try {
        const { client } = await authenticate(request);
        const { data: organizer, error: accessError } = await client.rpc('is_tasting_organizer');
        if (accessError) throw accessError;
        if (organizer !== true) throw new HttpError(403, 'Bare arrangøren kan starte nissen.');

        const { sessionId, commentaryId } = await readBody(request);
        if (!uuid(sessionId) || typeof commentaryId !== 'string' || !/^[a-f0-9]{64}$/.test(commentaryId)) {
            throw new HttpError(400, 'Ugyldig smaking eller kommentar.');
        }
        const { data: session, error: sessionError } = await client.from('sessions').select('host_id').eq('id', sessionId).maybeSingle();
        if (sessionError) throw sessionError;
        if (!session?.host_id) throw new HttpError(404, 'Fant ikke smakingen.');

        const admin = adminClient();
        const cache = admin.from('tasting_audio');
        const { data: saved, error: readError } = await cache.select('commentary').eq('session_id', sessionId).eq('item', commentaryId).maybeSingle();
        if (readError) throw readError;
        if (typeof saved?.commentary !== 'string') throw new HttpError(404, 'Fant ikke nissens kommentar.');

        const speech = requireSpeechConfig();
        const key = createHash('sha256').update(JSON.stringify(['speech', speechModel, speechLanguage, speech.voice, commentaryId, saved.commentary])).digest('hex');
        const readAudio = async () => {
            const { data, error } = await cache.select('audio').eq('session_id', sessionId).eq('item', key).maybeSingle();
            if (error) throw error;
            return data?.audio ? privateMp3(Uint8Array.from(Buffer.from(data.audio, 'base64')).buffer) : null;
        };
        const cached = await readAudio();
        if (cached) return cached;

        const token = randomUUID();
        const { data: reserved, error: reserveError } = await admin.rpc('reserve_tasting_audio', {
            target: sessionId, cache_key: key, token,
        });
        if (reserveError) throw reserveError;
        if (!reserved) {
            const completed = await readAudio();
            if (completed) return completed;
            throw new HttpError(409, 'Lydklippet lages nå. Prøv igjen om litt.');
        }

        try {
            const audio = await synthesizeCommentary(saved.commentary, speech);
            const { error: saveError } = await cache.update({
                audio: Buffer.from(audio).toString('base64'), reservation: null, reserved_until: null,
            }).eq('session_id', sessionId).eq('item', key).eq('reservation', token).select('item').single();
            if (saveError) throw saveError;
            return privateMp3(audio);
        } catch (error) {
            await cache.delete().eq('session_id', sessionId).eq('item', key).eq('reservation', token);
            throw error;
        }
    } catch (error) { return apiError(error); }
}
