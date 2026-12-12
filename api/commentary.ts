import { createHash, randomUUID } from 'node:crypto';
import { adminClient, apiError, authenticate, gatewayOidcToken, HttpError, privateJson, readBody, uuid } from '../server/http.ts';
import { commentaryModel, generateCommentary } from '../server/ai.ts';
import { getSpeechConfig } from '../server/speech.ts';
import { beerCommentaryFacts, commentaryAwards, commentaryHistory, commentaryProfiles } from '../shared/commentary.ts';
import { calculateLeaderboardStats } from '../src/services/leaderboardService.ts';
import type { RatingWithRelations } from '../src/types/index.ts';

export async function POST(request: Request): Promise<Response> {
    try {
        const { client } = await authenticate(request);
        const { data: organizer, error: accessError } = await client.rpc('is_tasting_organizer');
        if (accessError) throw accessError;
        if (organizer !== true) throw new HttpError(403, 'Bare arrangøren kan starte nissen.');
        const body = await readBody(request);
        if (!uuid(body.sessionId) || !['beer', 'award'].includes(String(body.kind))) throw new HttpError(400, 'Ugyldig smaking eller kommentar.');
        const regenerationId = body.regenerationId;
        if (regenerationId !== undefined && (body.kind !== 'beer' || !uuid(regenerationId))) throw new HttpError(400, 'Ugyldig forespørsel om ny ølkommentar.');
        const { data: session, error: sessionError } = await client.from('sessions').select('host_id').eq('id', body.sessionId).maybeSingle();
        if (sessionError) throw sessionError;
        if (!session?.host_id) throw new HttpError(404, 'Fant ikke smakingen.');
        const admin = adminClient();
        const { data: participants, error: participantsError } = await admin.from('session_participants').select('user_id').eq('session_id', body.sessionId);
        if (participantsError) throw participantsError;
        const ids = [...new Set([session.host_id, ...(participants || []).map(p => p.user_id as string)])];
        const [{ data: ratings, error: ratingsError }, { data: bringers, error: bringersError }] = await Promise.all([
            admin.from('ratings').select('*,beers(*),profiles(full_name)').eq('session_id', body.sessionId).in('user_id', ids),
            client.from('session_beer_bringers').select('beer_id,user_id').eq('session_id', body.sessionId),
        ]);
        if (ratingsError) throw ratingsError;
        if (bringersError) throw bringersError;
        const bringerByBeer = new Map<string, string>(bringers.map(row => [row.beer_id, row.user_id]));
        const stats = calculateLeaderboardStats((ratings || []) as unknown as RatingWithRelations[], 'all');
        let facts: unknown;
        let targetIds: string[];
        if (body.kind === 'beer') {
            if (!uuid(body.beerId)) throw new HttpError(400, 'Velg et øl.');
            const score = stats.beerScores.find(s => s.beer.id === body.beerId);
            if (!score || ids.some(id => !score.ratings.some(r => r.user_id === id))) throw new HttpError(409, 'Vent til alle deltakerne har vurdert ølet.');
            targetIds = score.ratings.map(r => r.user_id);
            facts = {
                ...beerCommentaryFacts(score, bringerByBeer.get(body.beerId)),
                history: commentaryHistory(stats.beerScores, ids, targetIds, bringerByBeer, score),
            };
        } else {
            const awards = commentaryAwards(stats.funStats);
            if (typeof body.award !== 'string' || !Object.hasOwn(awards, body.award)) throw new HttpError(400, 'Ukjent utmerkelse.');
            const award = awards[body.award as keyof typeof awards];
            if (!award.winner) throw new HttpError(409, 'Det er ikke nok vurderinger til denne utmerkelsen.');
            targetIds = [award.winner.userId];
            facts = { kind: 'award', ...award, history: commentaryHistory(stats.beerScores, ids, targetIds, bringerByBeer) };
        }
        // Bump the version when a prompt change should replace previously generated scripts.
        const model = commentaryModel();
        const itemParts = ['text', 10, model, body.kind, body.kind === 'beer' ? body.beerId : body.award, facts];
        if (regenerationId !== undefined) itemParts.push(regenerationId);
        const item = JSON.stringify(itemParts);
        const key = createHash('sha256').update(item).digest('hex');
        const cache = admin.from('tasting_audio');
        const { data: saved, error: cacheError } = await cache.select('commentary').eq('session_id', body.sessionId).eq('item', key).maybeSingle();
        if (cacheError) throw cacheError;
        const commentaryId = getSpeechConfig() ? key : null;
        if (saved?.commentary) return privateJson({ commentary: saved.commentary, commentaryId });
        const { data: profiles, error: profileError } = await admin.from('participant_roast_profiles').select('user_id,answers,boundaries').in('user_id', targetIds);
        if (profileError) throw profileError;
        const { data: followups, error: followupError } = await admin.from('roast_profile_followups').select('user_id,question,answer').in('user_id', targetIds).not('question', 'is', null);
        if (followupError) throw followupError;
        const contextProfiles = commentaryProfiles(profiles || [], followups || []);
        const token = randomUUID();
        const { data: reserved, error: reserveError } = await admin.rpc('reserve_tasting_audio', {
            target: body.sessionId, cache_key: key, token,
        });
        if (reserveError) throw reserveError;
        if (!reserved) throw new HttpError(409, 'Kommentaren lages nå. Prøv igjen om litt.');
        try {
            const commentary = await generateCommentary({ facts, profiles: contextProfiles }, gatewayOidcToken(request), model);
            const { error: saveError } = await cache.update({ commentary, reservation: null, reserved_until: null })
                .eq('session_id', body.sessionId).eq('item', key).eq('reservation', token).select('item').single();
            if (saveError) throw saveError;
            return privateJson({ commentary, commentaryId });
        } catch (error) {
            await cache.delete().eq('session_id', body.sessionId).eq('item', key).eq('reservation', token);
            throw error;
        }
    } catch (error) { return apiError(error); }
}
