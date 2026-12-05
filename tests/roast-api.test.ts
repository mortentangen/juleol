import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { POST as commentary } from '../api/commentary.ts';
import { POST as followup } from '../api/profile-followup.ts';
import { emptyAnswers } from '../shared/roastProfile.ts';

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
const host = '11111111-1111-4111-8111-111111111111', guest = '22222222-2222-4222-8222-222222222222';
const session = '33333333-3333-4333-8333-333333333333', beer = '44444444-4444-4444-8444-444444444444';
let user = host, complete = true, slot: number | null = 1, aiFails = false;
let released = false;
let hasOpenTasting = false;
const aiBodies: Record<string, unknown>[] = [];
const calls: string[] = [];
const followupDraft = { answers: { ...emptyAnswers(), teasing: '  Sykkelutstyr  ' }, followupAnswers: [] };
let previousQuestions: { slot: number; question: string }[] = [];
let questionUpdate: unknown;
let profileInsert: unknown;
const request = (data: unknown = {}, token = 'test-token') => new Request('https://app.test/api', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : {}, body: JSON.stringify(data) });
beforeEach(() => {
    process.env.SUPABASE_URL = 'https://database.test'; process.env.SUPABASE_PUBLISHABLE_KEY = 'public-test'; process.env.SUPABASE_SECRET_KEY = 'private-test'; process.env.OPENAI_API_KEY = 'test-only';
    user = host; complete = true; slot = 1; aiFails = false; released = false; aiBodies.length = 0; calls.length = 0;
    hasOpenTasting = false;
    previousQuestions = []; questionUpdate = undefined; profileInsert = undefined;
    let cachedAudio: string | undefined;
    globalThis.fetch = async (input, init) => {
        const url = new URL(String(input)); calls.push(url.pathname);
        if (url.hostname === 'api.openai.com') {
            aiBodies.push(JSON.parse(String(init?.body)));
            if (aiFails) return Response.json({ error: 'provider secret detail' }, { status: 500 });
            if (url.pathname.endsWith('/responses')) return Response.json({ output: [{ content: [{ type: 'output_text', text: JSON.stringify({ question: 'Kan du gi et konkret eksempel?' }) }] }] });
            return Response.json({ choices: [{ message: { audio: { data: Buffer.from('mp3 test audio').toString('base64') } } }] });
        }
        if (url.pathname === '/auth/v1/user') return Response.json({ id: user, aud: 'authenticated', user_metadata: {} });
        if (url.pathname.endsWith('/rpc/is_tasting_organizer')) return Response.json(user === host);
        if (url.pathname.endsWith('/rpc/reserve_tasting_audio')) return Response.json(true);
        if (url.pathname.endsWith('/tasting_audio')) {
            if (init?.method === 'PATCH') {
                cachedAudio = JSON.parse(String(init.body)).audio;
                return Response.json({ item: 'cached' });
            }
            return Response.json(cachedAudio ? { audio: cachedAudio } : null);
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
        if (url.pathname.endsWith('/ratings')) return Response.json([host, ...(complete ? [guest] : [])].map((id, i) => ({ id: `${i}`, user_id: id, session_id: session, beer_id: beer, taste: 3+i, mouthfeel: 3, overall: 3, beers: { id: beer, name: 'Testøl' }, profiles: { full_name: 'Samme Navn' } })));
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
            return Response.json(slot);
        }
        if (url.pathname.endsWith('/roast_profile_followups')) {
            if (init?.method === 'DELETE') { released = true; return new Response(null, { status: 204 }); }
            if (init?.method === 'PATCH') {
                questionUpdate = JSON.parse(String(init.body));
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
test('beer commentary waits for every participant and returns only audio', async () => {
    complete = false;
    assert.equal((await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }))).status, 409);
    complete = true;
    const response = await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }));
    assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(await response.text(), 'mp3 test audio');
    const messages = aiBodies[0].messages as { content: string }[];
    const context = JSON.parse(messages[1].content);
    const replay = await commentary(request({ sessionId: session, kind: 'beer', beerId: beer }));
    assert.equal(await replay.text(), 'mp3 test audio');
    assert.equal(aiBodies.length, 1);
    assert.equal(context.facts.avgScore, 9.5);
    assert.equal(context.profiles[0].userId, host);
    assert.equal(context.profiles[0].boundaries, 'HEMMELIG_GRENSE');
    assert.notEqual(context.facts.ratings[0].userId, context.facts.ratings[1].userId);
    assert.equal(aiBodies[0].store, false);
});
test('award winner and profile are resolved on server using identity, not client names', async () => {
    const response = await commentary(request({ sessionId: session, kind: 'award', award: 'tasteMaster', winnerName: 'Fake' }));
    assert.equal(response.status, 200);
    const context = JSON.parse((aiBodies[0].messages as { content: string }[])[1].content);
    assert.equal(context.facts.winner.userId, guest);
    assert.equal(context.facts.winner.name, 'Samme');
    assert.equal((await commentary(request({ sessionId: session, kind: 'award', award: 'fake' }))).status, 400);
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
    assert.deepEqual(JSON.parse(String(aiBodies[0].input)), {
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

test('guest with an open tasting gets an AI follow-up based on their answers', async () => {
    user = guest;
    hasOpenTasting = true;
    assert.equal((await followup(request(followupDraft))).status, 200);
    assert.equal(aiBodies.length, 1);
    assert.equal(JSON.parse(String(aiBodies[0].input)).answers.teasing, 'Sykkelutstyr');
    assert.deepEqual(questionUpdate, { question: 'Kan du gi et konkret eksempel?', reservation: null, reserved_until: null });
});

test('guest without membership in an open tasting cannot request an AI follow-up', async () => {
    user = guest;
    assert.equal((await followup(request(followupDraft))).status, 403);
    assert.equal(aiBodies.length, 0);
    assert.equal(profileInsert, undefined);
});
