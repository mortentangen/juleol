import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { POST as commentary } from '../api/commentary.ts';
import { POST as commentaryAudio } from '../api/commentary-audio.ts';
import { POST as followup } from '../api/profile-followup.ts';
import { emptyAnswers } from '../shared/roastProfile.ts';
import { visibleCommentary } from '../shared/commentaryText.ts';

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
const host = '11111111-1111-4111-8111-111111111111', guest = '22222222-2222-4222-8222-222222222222';
const session = '33333333-3333-4333-8333-333333333333', beer = '44444444-4444-4444-8444-444444444444';
let user = host, complete = true, slot: number | null = 1, aiFails = false;
let released = false;
let commentaryReleased = false;
let waitForSpeech: (() => Promise<void>) | undefined;
let hasOpenTasting = false;
let hostScores = { taste: 4, mouthfeel: 2, overall: 3 };
let beerBringer: string | null = null;
let historyRatings: Record<string, unknown>[] = [];
let historyBringers: { beer_id: string; user_id: string }[] = [];
let commentaryReplies: { content: string; finish_reason: string }[] = [];
const aiBodies: Record<string, unknown>[] = [];
const aiRequests: { url: string; authorization: string | null }[] = [];
const calls: string[] = [];
const sampleCommentary = '[clears throat] Nissen har sett på poengene. [mischievously] Dette ølet får plass ved julebordet. '
    .repeat(6).trim();
const sampleAudio = Uint8Array.of(0x49, 0x44, 0x33, 0x04, 0x00);
const testVoice = 'test-voice';
const followupDraft = { answers: { ...emptyAnswers(), teasing: '  Sykkelutstyr  ' }, followupAnswers: [] };
let previousQuestions: { slot: number; question: string }[] = [];
let questionUpdate: unknown;
let replacementSlot: unknown;
let profileInsert: unknown;
const request = (data: unknown = {}, token = 'test-token', headers: Record<string, string> = {}) => new Request('https://app.test/api', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers } : headers, body: JSON.stringify(data) });
beforeEach(() => {
    process.env.SUPABASE_URL = 'https://database.test'; process.env.SUPABASE_PUBLISHABLE_KEY = 'public-test'; process.env.SUPABASE_SECRET_KEY = 'private-test';
    for (const name of ['AI_PROVIDER', 'AI_FOLLOWUP_PROVIDER', 'AI_GATEWAY_PROFILE_MODEL', 'OPENROUTER_PROFILE_MODEL', 'OPENROUTER_COMMENTARY_MODEL', 'VERCEL', 'VERCEL_OIDC_TOKEN', 'OPENROUTER_API_KEY', 'ELEVENLABS_VOICE_ID']) {
        delete process.env[name];
    }
    process.env.AI_GATEWAY_API_KEY = 'gateway-test';
    process.env.SANTA_TTS_ENABLED = '1';
    process.env.OPENROUTER_API_KEY = 'router-test';
    process.env.ELEVENLABS_VOICE_ID = testVoice;
    user = host; complete = true; slot = 1; aiFails = false; released = false; aiBodies.length = 0; aiRequests.length = 0; calls.length = 0;
    hasOpenTasting = false;
    hostScores = { taste: 4, mouthfeel: 2, overall: 3 };
    beerBringer = null;
    historyRatings = [];
    historyBringers = [];
    commentaryReplies = [];
    commentaryReleased = false;
    waitForSpeech = undefined;
    previousQuestions = []; questionUpdate = undefined; profileInsert = undefined;
    replacementSlot = undefined;
    const cache = new Map<string, { commentary?: string; audio?: string }>();
    const reservations = new Map<string, string>();
    globalThis.fetch = async (input, init) => {
        const url = new URL(String(input)); calls.push(url.pathname);
        if (['ai-gateway.vercel.sh', 'openrouter.ai'].includes(url.hostname)) {
            aiRequests.push({ url: url.href, authorization: new Headers(init?.headers).get('Authorization') });
            const body = JSON.parse(String(init?.body));
            aiBodies.push(body);
            if (aiFails) return Response.json({ error: 'provider secret detail' }, { status: 500 });
            if (url.pathname.endsWith('/audio/speech')) {
                await waitForSpeech?.();
                return new Response(sampleAudio, { headers: { 'Content-Type': 'audio/mpeg' } });
            }
            const reply = !body.response_format && commentaryReplies.shift();
            if (reply) return Response.json({ choices: [{ message: { content: reply.content }, finish_reason: reply.finish_reason }] });
            const content = body.response_format ? JSON.stringify({ question: 'Kan du gi et konkret eksempel?' }) : sampleCommentary;
            return Response.json({ choices: [{ message: { content } }] });
        }
        if (url.pathname === '/auth/v1/user') return Response.json({ id: user, aud: 'authenticated', user_metadata: {} });
        if (url.pathname.endsWith('/rpc/is_tasting_organizer')) return Response.json(user === host);
        if (url.pathname.endsWith('/rpc/reserve_tasting_audio')) {
            const { target, cache_key, token } = JSON.parse(String(init?.body));
            const key = `eq.${target}/eq.${cache_key}`;
            if (reservations.has(key) || cache.has(key)) return Response.json(false);
            reservations.set(key, token);
            return Response.json(true);
        }
        if (url.pathname.endsWith('/tasting_audio')) {
            const key = `${url.searchParams.get('session_id')}/${url.searchParams.get('item')}`;
            if (init?.method === 'PATCH') {
                assert.equal(url.searchParams.get('reservation'), `eq.${reservations.get(key)}`);
                const { commentary, audio } = JSON.parse(String(init.body));
                cache.set(key, { commentary, audio });
                reservations.delete(key);
                return Response.json({ item: 'cached' });
            }
            if (init?.method === 'DELETE') {
                assert.equal(url.searchParams.get('reservation'), `eq.${reservations.get(key)}`);
                reservations.delete(key);
                commentaryReleased = true;
                return new Response(null, { status: 204 });
            }
            return Response.json(cache.get(key) ?? null);
        }
        if (url.pathname.endsWith('/sessions')) {
            if (url.searchParams.has('session_participants.user_id')) {
                assert.equal(url.searchParams.get('session_participants.user_id'), `eq.${user}`);
                assert.equal(url.searchParams.get('is_active'), 'eq.true');
                assert.match(url.searchParams.get('select') || '', /session_participants!inner/);
                return Response.json(hasOpenTasting ? { id: session } : null);
            }
            return Response.json({ host_id: host });
        }
        if (url.pathname.endsWith('/session_participants')) return Response.json([{ user_id: host }, { user_id: guest }]);
        if (url.pathname.endsWith('/session_beer_bringers')) {
            assert.equal(url.searchParams.get('session_id'), `eq.${session}`);
            assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-token');
            return Response.json([...historyBringers, ...(beerBringer ? [{ beer_id: beer, user_id: beerBringer }] : [])]);
        }
        if (url.pathname.endsWith('/ratings')) {
            const current = [host, ...(complete ? [guest] : [])].map((id, i) => ({
                id: `${i}`, user_id: id, session_id: session, beer_id: beer, created_at: '2026-12-12T19:00:00Z',
                ...(id === host ? hostScores : { taste: 5, mouthfeel: 2, overall: 3 }),
                beers: { id: beer, name: 'Testøl' }, profiles: { full_name: 'Samme Navn' },
            }));
            return Response.json([...current, ...historyRatings]);
        }
        if (url.pathname.endsWith('/participant_roast_profiles')) {
            if (init?.method === 'POST') {
                assert.equal(url.searchParams.get('on_conflict'), 'user_id');
                assert.match(new Headers(init.headers).get('Prefer') || '', /resolution=ignore-duplicates/);
                profileInsert = JSON.parse(String(init.body));
                return new Response(null, { status: 201 });
            }
            const p = { user_id: host, answers: { ...emptyAnswers(), teasing: 'Sykkel' }, boundaries: 'HEMMELIG_GRENSE' };
            return Response.json([p]);
        }
        if (url.pathname.endsWith('/rpc/reserve_roast_followup')) {
            assert.deepEqual(profileInsert, { user_id: user });
            replacementSlot = JSON.parse(String(init?.body)).replace_slot;
            return Response.json(slot);
        }
        if (url.pathname.endsWith('/roast_profile_followups')) {
            if (init?.method === 'DELETE') { released = true; return new Response(null, { status: 204 }); }
            if (init?.method === 'PATCH') {
                const patch = JSON.parse(String(init.body));
                if (!('question' in patch)) {
                    released = true;
                    assert.deepEqual(patch, { reservation: null, reserved_until: null });
                    return new Response(null, { status: 204 });
                }
                questionUpdate = patch;
                return Response.json({ user_id: host, slot, question: 'Kan du gi et konkret eksempel?', answer: '' });
            }
            return Response.json(previousQuestions);
        }
        throw new Error(`Unexpected URL ${url}`);
    };
});
afterEach(() => { globalThis.fetch = originalFetch; process.env = { ...originalEnv }; });

test('commentary authenticates and rejects non-hosts before loading private data', async () => {
    assert.equal((await commentary(request({}, ''))).status, 401);
    user = guest;
    assert.equal((await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }))).status, 403);
    assert.equal(calls.some(p => p.includes('participant_roast_profiles')), false);
    assert.equal(aiBodies.length, 0);
});
test('beer commentary waits for every participant and caches the Sonnet text', async () => {
    complete = false;
    assert.equal((await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }))).status, 409);
    complete = true;
    const response = await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }));
    assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const result = await response.json();
    assert.equal(result.commentary, sampleCommentary);
    const messages = aiBodies[0].messages as { content: string }[];
    const context = JSON.parse(messages[1].content);
    const versionedKey = JSON.stringify(['text', 10, { provider: 'vercel', model: 'anthropic/claude-sonnet-5.5' }, 'beer', beer, context.facts]);
    assert.equal(result.commentaryId, createHash('sha256').update(versionedKey).digest('hex'));
    const replay = await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }));
    assert.deepEqual(await replay.json(), result);
    assert.equal(aiBodies.length, 1);
    assert.deepEqual(aiRequests, [{ url: 'https://ai-gateway.vercel.sh/v1/chat/completions', authorization: 'Bearer gateway-test' }]);
    assert.equal(aiBodies[0].model, 'anthropic/claude-sonnet-5.5');
    assert.match(messages[0].content, /taste \(Smak\).*mouthfeel \(Munnfølelse\).*overall \(Helhet\)/);
    assert.match(messages[0].content, /0 til 5.*total.*0 til 15/);
    assert.match(messages[0].content, /Legg på engelske audio tags slik Eleven v4 støtter/);
    assert.match(messages[0].content, /\[sarcastic\], \[short pause\] og \[chuckles\]/);
    assert.match(messages[0].content, /Roast én deltaker per kommentar/);
    assert.match(messages[0].content, /Ta først utgangspunkt i smakingen.*tidligere ølvurderinger/);
    assert.match(messages[0].content, /foretrekk tidligere svar på oppfølgingsspørsmål \(followups\) fremfor svarene i grunnprofilen \(answers\)/);
    assert.match(messages[0].content, /Bruk grunnprofilen sparsomt/);
    assert.match(messages[0].content, /Overdriv gjerne i poenget, så lenge premisset stemmer/);
    assert.deepEqual(context.facts.history, []);
    assert.equal(context.facts.avgScore, 9.5);
    assert.deepEqual(context.facts.ratings, [
        { userId: host, name: 'Samme Navn', taste: 4, mouthfeel: 2, overall: 3, total: 9 },
        { userId: guest, name: 'Samme Navn', taste: 5, mouthfeel: 2, overall: 3, total: 10 },
    ]);
    assert.equal(context.profiles[0].userId, host);
    assert.equal(context.profiles[0].boundaries, 'HEMMELIG_GRENSE');
    assert.equal(aiBodies[0].store, false);
});
test('beer commentary refreshes when category scores change with the same total', async () => {
    const target = { sessionId: session, kind: 'beer', beerId: beer };
    assert.equal((await commentary(request(target))).status, 200);
    assert.equal(aiBodies.length, 1);

    hostScores = { taste: 4, mouthfeel: 0, overall: 5 };
    assert.equal((await commentary(request(target))).status, 200);
    assert.equal(aiBodies.length, 2);
    const messages = aiBodies[1].messages as { content: string }[];
    const context = JSON.parse(messages[1].content);
    assert.deepEqual(context.facts.ratings[0], {
        userId: host, name: 'Samme Navn', taste: 4, mouthfeel: 0, overall: 5, total: 9,
    });
});
test('beer commentary uses the stored bringer and refreshes when it changes', async () => {
    const target = { sessionId: session, kind: 'beer', beerId: beer, broughtBy: host };
    const original = await (await commentary(request(target))).json();
    const factsAt = (index: number) => JSON.parse((aiBodies[index].messages as { content: string }[])[1].content).facts;
    assert.equal(factsAt(0).broughtBy, null);

    beerBringer = guest;
    const updated = await (await commentary(request(target))).json();
    assert.notEqual(updated.commentaryId, original.commentaryId);
    assert.deepEqual(factsAt(1).broughtBy, { userId: guest, name: 'Samme Navn' });
});
test('regenerating a beer comment creates a new script and audio cache entry', async () => {
    const target = { sessionId: session, kind: 'beer', beerId: beer };
    const first = await (await commentary(request(target))).json();
    const regeneratedTarget = { ...target, regenerationId: 'dfdf76d1-2fce-4822-b7ef-b1688b22d4e9' };
    const newText = '[dry] Nissen gir dette ølet plass på barnebordet.';
    commentaryReplies = [{ content: newText, finish_reason: 'stop' }];

    const regenerated = await (await commentary(request(regeneratedTarget))).json();
    assert.equal(regenerated.commentary, newText);
    assert.notEqual(regenerated.commentaryId, first.commentaryId);
    assert.deepEqual(await (await commentary(request(regeneratedTarget))).json(), regenerated);
    assert.deepEqual(await (await commentary(request(target))).json(), first);
    assert.equal(aiBodies.length, 2);

    assert.equal((await commentaryAudio(request({ sessionId: session, commentaryId: first.commentaryId }))).status, 200);
    assert.equal((await commentaryAudio(request({ sessionId: session, commentaryId: regenerated.commentaryId }))).status, 200);
    assert.deepEqual(aiBodies.slice(2).map(body => body.input), [first.commentary, newText]);
});
test('beer roasts use only completed earlier beers and compare own and other beers with known bringers', async () => {
    const historicalBeer = (id: string, name: string, hour: string, totals: number[]) => totals.map((points, index) => ({
        user_id: [host, guest][index], beer_id: id, session_id: session, beers: { id, name },
        created_at: `2026-12-12T${hour}:00:00Z`, taste: points - 5, mouthfeel: 3, overall: 2,
        comment: 'Denne gamle friteksten skal ikke sendes.',
    }));
    historyRatings = [
        ...historicalBeer('own', 'Eget øl', '16', [10, 5]),
        ...historicalBeer('other', 'Andres øl', '17', [5, 9]),
        ...historicalBeer('unknown', 'Ukjent bidrag', '18', [9, 8]),
        ...historicalBeer('unfinished', 'Uferdig', '18', [6]),
        ...historicalBeer('later', 'Senere', '20', [7, 8]),
    ];
    historyBringers = [{ beer_id: 'own', user_id: host }, { beer_id: 'other', user_id: guest }];
    const target = { sessionId: session, kind: 'beer', beerId: beer };
    const first = await (await commentary(request(target))).json();
    const context = JSON.parse((aiBodies[0].messages as { content: string }[])[1].content);
    assert.deepEqual(context.facts.history[0], {
        userId: host,
        allBeers: { count: 3, avgTotal: 8, avgVsOthers: 0.67 },
        avgTaste: 3, avgMouthfeel: 3, avgOverall: 2,
        ownBeers: { count: 1, avgTotal: 10, avgVsOthers: 5 },
        othersBeers: { count: 1, avgTotal: 5, avgVsOthers: -4 },
        biggestGap: { beer: 'Eget øl', total: 10, othersAvg: 5, vsOthers: 5 },
    });
    assert.doesNotMatch(JSON.stringify(context), /Uferdig|Senere|gamle friteksten/);

    historyRatings[0].taste = 4;
    const updated = await (await commentary(request(target))).json();
    assert.notEqual(updated.commentaryId, first.commentaryId);
    assert.equal(aiBodies.length, 2);
});
test('award winner and profile are resolved on server using identity, not client names', async () => {
    process.env.AI_PROVIDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'router-test';
    const response = await commentary(request({ sessionId: session, kind: 'award', award: 'tasteMaster', winnerName: 'Fake' }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).commentary, sampleCommentary);
    assert.deepEqual(aiRequests, [{ url: 'https://openrouter.ai/api/v1/chat/completions', authorization: 'Bearer router-test' }]);
    const messages = aiBodies[0].messages as { content: string }[];
    const context = JSON.parse(messages[1].content);
    assert.match(messages[0].content, /utmerkelse på resultatlisten.*roast den som vant/);
    assert.equal(context.facts.winner.userId, guest);
    assert.equal(context.facts.winner.name, 'Samme');
    assert.deepEqual(context.facts.history.map((entry: { userId: string }) => entry.userId), [guest]);
    assert.equal((await commentary(request({ sessionId: session, kind: 'award', award: 'fake' }))).status, 400);
});
test('commentary releases its reservation after a provider failure and can be retried', async () => {
    aiFails = true;
    const data = { sessionId: session, kind: 'beer', beerId: beer };
    const response = await commentary(request(data));
    assert.equal(response.status, 502);
    assert.ok(!(await response.text()).includes('provider secret'));
    assert.equal(commentaryReleased, true);
    aiFails = false;
    assert.equal((await (await commentary(request(data))).json()).commentary, sampleCommentary);
});

test('commentary rejects a token-limited reply and waits for an explicit retry', async () => {
    const data = { sessionId: session, kind: 'beer', beerId: beer };
    commentaryReplies = [{ content: '[sarcastic, dry] Nissen har sett på poengene.', finish_reason: 'length' }];
    const response = await commentary(request(data));
    assert.equal(response.status, 502);
    assert.equal(aiBodies.length, 1);
    assert.equal(commentaryReleased, true);
    const retry = await commentary(request(data));
    assert.equal(retry.status, 200);
    const result = await retry.json();
    assert.equal(result.commentary, sampleCommentary);
    assert.equal(aiBodies.length, 2);
    for (const body of aiBodies) {
        assert.equal('max_completion_tokens' in body || 'max_tokens' in body, false);
    }
    assert.deepEqual(await (await commentary(request(data))).json(), result);
    assert.equal(aiBodies.length, 2);
});

test('commentary rejects an unclosed audio tag without another model call', async () => {
    commentaryReplies = [{ content: '[sarcastic, dry] Nissen har sett på poengene. [chuck', finish_reason: 'stop' }];
    const response = await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }));
    assert.equal(response.status, 502);
    assert.equal(aiBodies.length, 1);
    assert.equal(commentaryReleased, true);
});

test('hiding audio tags preserves word spacing and punctuation in saved commentary', async () => {
    commentaryReplies = [{
        content: '[sarcastic] Vidar[short pause] gir en whiskybutt fem av fem i munnfølelse[chuckles]. «[whispers]Juleøl[short pause][laughs] igjen.»',
        finish_reason: 'stop',
    }];
    const response = await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }));
    const saved = await response.json();
    assert.equal(visibleCommentary(saved.commentary), 'Vidar gir en whiskybutt fem av fem i munnfølelse. «Juleøl igjen.»');
});

test('speech sends the saved comment with audio tags and Norwegian language to ElevenLabs and caches its MP3 per voice', async () => {
    process.env.OPENROUTER_API_KEY = 'router-test';
    process.env.ELEVENLABS_VOICE_ID = testVoice;
    const { commentaryId } = await (await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }))).json();
    const target = { sessionId: session, commentaryId, commentary: 'Client-supplied text' };
    for (let attempt = 0; attempt < 2; attempt++) {
        const response = await commentaryAudio(request(target));
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('Content-Type'), 'audio/mpeg');
        assert.equal(response.headers.get('Cache-Control'), 'no-store');
        assert.deepEqual(new Uint8Array(await response.arrayBuffer()), sampleAudio);
    }
    assert.equal(aiRequests.length, 2);
    assert.deepEqual(aiRequests[1], { url: 'https://openrouter.ai/api/v1/audio/speech', authorization: 'Bearer router-test' });
    assert.deepEqual(aiBodies[1], {
        model: 'elevenlabs/eleven-v4', voice: testVoice, input: sampleCommentary, response_format: 'mp3',
        provider: { only: ['elevenlabs'], allow_fallbacks: false, options: { elevenlabs: { language_code: 'no' } } },
    });
    process.env.ELEVENLABS_VOICE_ID = 'different-test-voice';
    assert.equal((await commentaryAudio(request(target))).status, 200);
    assert.equal(aiBodies[2].voice, 'different-test-voice');
    delete process.env.ELEVENLABS_VOICE_ID;
    assert.equal((await commentaryAudio(request(target))).status, 503);
    assert.equal(aiRequests.length, 3);
});

test('disabling speech returns text and blocks playback of previously cached audio', async () => {
    const target = { sessionId: session, kind: 'beer', beerId: beer };
    const { commentaryId } = await (await commentary(request(target))).json();
    const audioTarget = { sessionId: session, commentaryId };
    assert.equal((await commentaryAudio(request(audioTarget))).status, 200);

    for (const setting of ['0', undefined]) {
        if (setting === undefined) delete process.env.SANTA_TTS_ENABLED;
        else process.env.SANTA_TTS_ENABLED = setting;
        assert.deepEqual(await (await commentary(request(target))).json(), {
            commentary: sampleCommentary,
            commentaryId: null,
        });
        assert.equal((await commentaryAudio(request(audioTarget))).status, 403);
    }
    assert.equal(aiRequests.length, 2);
});

test('speech requires an organizer and a saved comment in the requested tasting', async () => {
    const { commentaryId } = await (await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }))).json();
    const target = { sessionId: session, commentaryId };
    assert.equal((await commentaryAudio(request(target, ''))).status, 401);
    user = guest;
    assert.equal((await commentaryAudio(request(target))).status, 403);
    user = host;
    assert.equal((await commentaryAudio(request({ ...target, commentaryId: 'invalid' }))).status, 400);
    assert.equal((await commentaryAudio(request({ ...target, sessionId: beer }))).status, 404);
    assert.equal(aiRequests.length, 1);
});

test('speech releases failed reservations and concurrent requests share one generation', async () => {
    process.env.OPENROUTER_API_KEY = 'router-test';
    process.env.ELEVENLABS_VOICE_ID = testVoice;
    const { commentaryId } = await (await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }))).json();
    const target = { sessionId: session, commentaryId };
    aiFails = true;
    const failure = await commentaryAudio(request(target));
    assert.equal(failure.status, 502);
    assert.doesNotMatch(await failure.text(), /provider secret/);
    assert.equal(commentaryReleased, true);

    aiFails = false;
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    waitForSpeech = () => {
        started.resolve();
        return finish.promise;
    };
    const first = commentaryAudio(request(target));
    try {
        assert.equal(await Promise.race([started.promise, first]), undefined);
        assert.equal((await commentaryAudio(request(target))).status, 409);
    } finally {
        finish.resolve();
    }
    assert.equal((await first).status, 200);
    assert.equal((await commentaryAudio(request(target))).status, 200);
    assert.equal(aiRequests.filter(entry => entry.url.endsWith('/audio/speech')).length, 2);
});
test('follow-up uses draft answers, saves only the question, and respects the server slot cap', async () => {
    slot = 2;
    previousQuestions = [{ slot: 1, question: 'Hva skjedde sist?' }];
    const draft = {
        ...followupDraft,
        boundaries: 'HEMMELIG_GRENSE',
        followupAnswers: [{ slot: 1, answer: '  Jeg kjøpte tre hjelmer.  ' }],
    };
    const response = await followup(request(draft));
    assert.equal(response.status, 200);
    assert.deepEqual(aiRequests, [{ url: 'https://ai-gateway.vercel.sh/v1/chat/completions', authorization: 'Bearer gateway-test' }]);
    assert.equal(aiBodies[0].model, 'anthropic/claude-sonnet-5.5');
    assert.equal((aiBodies[0].response_format as { type: string }).type, 'json_schema');
    assert.equal('max_completion_tokens' in aiBodies[0] || 'max_tokens' in aiBodies[0], false);
    const messages = aiBodies[0].messages as { content: string }[];
    assert.deepEqual(JSON.parse(messages[1].content), {
        answers: { ...emptyAnswers(), teasing: 'Sykkelutstyr' },
        previous: [{ question: 'Hva skjedde sist?', answer: 'Jeg kjøpte tre hjelmer.' }],
    });
    assert.equal(aiBodies[0].store, false);
    assert.deepEqual(questionUpdate, { question: 'Kan du gi et konkret eksempel?', reservation: null, reserved_until: null });
    assert.ok(!calls.some(path => path.endsWith('/save_roast_profile')));
    slot = null;
    assert.equal((await followup(request(draft))).status, 409);
    assert.equal(aiBodies.length, 1);
});
test('provider failure releases the follow-up slot and never exposes provider details', async () => {
    aiFails = true;
    const response = await followup(request(followupDraft));
    assert.equal(response.status, 502); assert.equal(released, true);
    assert.ok(!(await response.text()).includes('provider secret'));
});

test('regeneration replaces the selected question at the two-slot cap and clears only its answer', async () => {
    slot = 2;
    previousQuestions = [{ slot: 1, question: 'Hva skjedde sist?' }, { slot: 2, question: 'Hva sa vennene dine?' }];
    const response = await followup(request({
        ...followupDraft, replaceSlot: 2, expectedQuestion: previousQuestions[1].question,
        followupAnswers: [{ slot: 1, answer: 'Jeg kjøpte tre hjelmer.' }, { slot: 2, answer: 'Gammelt svar.' }],
    }));
    assert.equal(response.status, 200);
    assert.equal(replacementSlot, 2);
    assert.equal((await response.json()).followup.slot, 2);
    assert.deepEqual(questionUpdate, { question: 'Kan du gi et konkret eksempel?', answer: '', reservation: null, reserved_until: null });
    const messages = aiBodies[0].messages as { content: string }[];
    assert.deepEqual(JSON.parse(messages[1].content).previous, [
        { question: previousQuestions[0].question, answer: 'Jeg kjøpte tre hjelmer.' },
        { question: previousQuestions[1].question, answer: '' },
    ]);
});

test('stale regeneration requests and provider failures release the reservation without replacing the question', async () => {
    previousQuestions = [{ slot: 1, question: 'Hva skjedde sist?' }];
    const draft = { ...followupDraft, replaceSlot: 1 };
    assert.equal((await followup(request({ ...draft, expectedQuestion: 'Et eldre spørsmål?' }))).status, 409);
    assert.equal(released, true);
    assert.equal(aiBodies.length, 0);
    released = false;
    aiFails = true;
    assert.equal((await followup(request(draft))).status, 502);
    assert.equal(released, true);
    assert.equal(questionUpdate, undefined);
});

test('guest with an open tasting gets an AI follow-up based on their answers', async () => {
    user = guest;
    hasOpenTasting = true;
    assert.equal((await followup(request(followupDraft))).status, 200);
    assert.equal(aiBodies.length, 1);
    const messages = aiBodies[0].messages as { content: string }[];
    assert.equal(JSON.parse(messages[1].content).answers.teasing, 'Sykkelutstyr');
    assert.deepEqual(questionUpdate, { question: 'Kan du gi et konkret eksempel?', reservation: null, reserved_until: null });
});

test('Vercel Gateway accepts the deployment request OIDC token when no API key is configured', async () => {
    delete process.env.AI_GATEWAY_API_KEY;
    process.env.VERCEL = '1';
    assert.equal((await followup(request(followupDraft, 'test-token', { 'x-vercel-oidc-token': 'oidc-test' }))).status, 200);
    assert.deepEqual(aiRequests, [{ url: 'https://ai-gateway.vercel.sh/v1/chat/completions', authorization: 'Bearer oidc-test' }]);
});

test('OpenRouter follow-ups use their own key, model override and routing options', async () => {
    process.env.AI_PROVIDER = 'openrouter';
    process.env.OPENROUTER_API_KEY = 'router-test';
    process.env.OPENROUTER_PROFILE_MODEL = 'openai/gpt-4.1-nano';
    assert.equal((await followup(request(followupDraft))).status, 200);
    assert.deepEqual(aiRequests, [{ url: 'https://openrouter.ai/api/v1/chat/completions', authorization: 'Bearer router-test' }]);
    assert.equal(aiBodies[0].model, 'openai/gpt-4.1-nano');
    assert.deepEqual(aiBodies[0].provider, { data_collection: 'deny', require_parameters: true });
});

test('follow-up provider override routes Sonnet to OpenRouter while comments use Vercel', async () => {
    process.env.AI_PROVIDER = 'vercel';
    process.env.AI_FOLLOWUP_PROVIDER = 'openrouter';
    process.env.OPENROUTER_PROFILE_MODEL = 'anthropic/claude-sonnet-5.5';
    process.env.AI_GATEWAY_PROFILE_MODEL = 'anthropic/claude-sonnet-5.5';
    assert.equal((await followup(request(followupDraft))).status, 200);
    assert.equal((await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }))).status, 200);
    assert.deepEqual(aiRequests, [
        { url: 'https://openrouter.ai/api/v1/chat/completions', authorization: 'Bearer router-test' },
        { url: 'https://ai-gateway.vercel.sh/v1/chat/completions', authorization: 'Bearer gateway-test' },
    ]);
    assert.deepEqual(aiBodies.map(body => body.model), ['anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5.5']);
    assert.equal((aiBodies[0].response_format as { type: string }).type, 'json_schema');
});

test('an OpenRouter commentary model change bypasses old scripts while follow-ups keep their model', async () => {
    process.env.AI_PROVIDER = 'openrouter';
    process.env.OPENROUTER_PROFILE_MODEL = 'anthropic/claude-sonnet-5.5';
    const target = { sessionId: session, kind: 'beer', beerId: beer };
    const previous = await (await commentary(request(target))).json();

    process.env.OPENROUTER_COMMENTARY_MODEL = 'anthropic/claude-opus-5.5';
    const current = await (await commentary(request(target))).json();
    assert.equal(typeof current.commentaryId, 'string');
    assert.notEqual(current.commentaryId, previous.commentaryId);
    assert.deepEqual(await (await commentary(request(target))).json(), current);
    assert.equal((await followup(request(followupDraft))).status, 200);
    assert.deepEqual(aiBodies.map(body => body.model), [
        'anthropic/claude-sonnet-5.5', 'anthropic/claude-opus-5.5', 'anthropic/claude-sonnet-5.5',
    ]);
});

test('bad provider configuration releases the follow-up slot without sending the prompt', async () => {
    process.env.AI_PROVIDER = 'typo';
    assert.equal((await followup(request(followupDraft))).status, 503);
    assert.equal(released, true);
    assert.deepEqual(aiRequests, []);
});

test('guest without membership in an open tasting cannot request an AI follow-up', async () => {
    user = guest;
    assert.equal((await followup(request(followupDraft))).status, 403);
    assert.equal(aiBodies.length, 0);
    assert.equal(profileInsert, undefined);
});
