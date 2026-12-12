import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyAnswers } from '../shared/roastProfile.ts';
import { getLocalCommentaryContext, localSupabase, localUsers, signInLocal } from '../src/lib/localSupabase.ts';

test('local commentary uses saved ratings and profiles for the eligible target', async () => {
    const storage = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value),
        },
    });
    const sessionId = '655ee20c-fa56-4ded-a656-f0fb10112a9b';
    const [anna, bjorn] = localUsers;
    signInLocal(anna.id);
    const { data: beers, error } = await localSupabase.from('session_beers')
        .select('beer_id,sorting_order').eq('session_id', sessionId).order('sorting_order');
    assert.ifError(error);
    assert.ok(beers);
    const beerId = beers[9].beer_id;
    const target = { kind: 'beer', beerId } as const;
    const bringerTable = () => localSupabase.from('session_beer_bringers');
    const bringer = { session_id: sessionId, beer_id: beerId, user_id: bjorn.id };
    assert.ifError((await bringerTable().upsert(bringer, { onConflict: 'session_id,beer_id' })).error);
    await assert.rejects(getLocalCommentaryContext(sessionId, { kind: 'beer', beerId: beers[0].beer_id }), /Vent til alle/);
    const previousBeerId = beers[0].beer_id;
    assert.ifError((await localSupabase.from('ratings').upsert(localUsers.map(user => ({
        session_id: sessionId, beer_id: previousBeerId, user_id: user.id,
        created_at: '2025-01-01T00:00:00Z', taste: 4, mouthfeel: 3, overall: 2,
    })), { onConflict: 'session_id,beer_id,user_id' })).error);

    assert.ifError((await localSupabase.rpc('save_roast_profile', {
        base_answers: { ...emptyAnswers(), passion: 'Rangerer karamellsaus i regneark' },
        forbidden: 'Jobben',
        followup_answers: [],
    })).error);
    assert.ifError((await localSupabase.from('roast_profile_followups').insert({
        user_id: anna.id, slot: 1, question: 'Hvor mange typer?', answer: 'Tolv typer',
    })).error);
    assert.ifError((await localSupabase.from('ratings').update({
        taste: 5, mouthfeel: 4, overall: 3, comment: 'Smaker karamell',
    }).eq('session_id', sessionId).eq('beer_id', beerId).eq('user_id', anna.id)).error);

    const first = await getLocalCommentaryContext(sessionId, target);
    assert.deepEqual(first.profiles, [{
        userId: anna.id,
        answers: { ...emptyAnswers(), passion: 'Rangerer karamellsaus i regneark' },
        boundaries: 'Jobben',
        followups: [{ question: 'Hvor mange typer?', answer: 'Tolv typer' }],
    }]);
    assert.equal(first.facts.kind, 'beer');
    assert.deepEqual(first.facts.broughtBy, { userId: bjorn.id, name: 'Bjørn' });
    assert.deepEqual(first.facts.history.find(entry => entry.userId === anna.id)?.allBeers, {
        count: 1, avgTotal: 9, avgVsOthers: 0,
    });
    assert.deepEqual(first.facts.ratings[0], {
        userId: anna.id, name: 'Anna', taste: 5, mouthfeel: 4, overall: 3, total: 12, comment: 'Smaker karamell',
    });

    signInLocal(bjorn.id);
    await assert.rejects(getLocalCommentaryContext(sessionId, target), /Bare arrangøren/);
    assert.deepEqual((await bringerTable().select().eq('session_id', sessionId)).data, []);
    assert.ok((await bringerTable().upsert({ ...bringer, user_id: anna.id }, { onConflict: 'session_id,beer_id' })).error);
    assert.ifError((await localSupabase.rpc('save_roast_profile', {
        base_answers: { ...emptyAnswers(), talent: 'Baker pepperkaker' },
        forbidden: '',
        followup_answers: [],
    })).error);
    signInLocal(anna.id);
    assert.ifError((await bringerTable().delete().eq('session_id', sessionId).eq('beer_id', beerId)).error);
    const updated = await getLocalCommentaryContext(sessionId, target);
    assert.equal(updated.facts.broughtBy, null);
    assert.equal(updated.profiles.find(profile => profile.userId === bjorn.id)?.answers.talent, 'Baker pepperkaker');

    const award = await getLocalCommentaryContext(sessionId, { kind: 'award', award: 'tasteMaster' });
    assert.equal(award.facts.kind, 'award');
    const winnerId = award.facts.winner.userId;
    assert.deepEqual(award.profiles.map(profile => profile.userId),
        updated.profiles.filter(profile => profile.userId === winnerId).map(profile => profile.userId));
});
