import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';

let postgres: EmbeddedPostgres;
let pool: Pool;
let directory: string;
const anna = randomUUID(), host = randomUUID(), other = randomUUID();
const answers = { teasing: 'Sykkel', talent: '', passion: '', surprise: '' };
async function asUser(id: string, sql: string, values: unknown[] = []) {
    const client = await pool.connect();
    try {
        await client.query('begin');
        await client.query('set local role authenticated');
        await client.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
        return await client.query(sql, values);
    } finally { await client.query('rollback'); client.release(); }
}
before(async () => {
    directory = await mkdtemp(join(tmpdir(), 'juleol-roast-db-'));
    postgres = new EmbeddedPostgres({ databaseDir: directory, user: 'postgres', password: 'test-only', port: 55449, persistent: false });
    await postgres.initialise(); await postgres.start();
    pool = new Pool({ connectionString: 'postgres://postgres:test-only@localhost:55449/postgres' });
    await pool.query(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;`);
    await pool.query("create function auth.role() returns text language sql as $$ select current_user::text $$");
    for (const file of ['schema.sql', 'migration_session_participants.sql', 'migration_participants_add_beers.sql']) {
        await pool.query(await readFile(new URL('../' + file, import.meta.url), 'utf8'));
    }
    await pool.query('grant select,insert,update,delete on all tables in schema public to authenticated');
    await pool.query("insert into auth.users(id,email,email_confirmed_at) values ($1,null,null),($2,'morten.tangen@gmail.com',now()),($3,null,null)", [anna,host,other]);
    const files = await readdir(new URL('../supabase/migrations/', import.meta.url));
    for (const file of files.filter(f => f.endsWith('.sql')).sort()) await pool.query(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
    await pool.query('insert into participant_roast_profiles(user_id,answers,boundaries) values ($1,$2,$3)', [anna, answers, 'Familie']);
});
after(async () => { await pool?.end(); await postgres?.stop(); if (directory) await rm(directory, { recursive: true, force: true }); });

test('real PostgreSQL: only owner can read/write profile; host and anonymous have no access', async () => {
    assert.equal((await asUser(anna, 'select * from participant_roast_profiles')).rowCount, 1);
    assert.equal((await asUser(host, 'select * from participant_roast_profiles')).rowCount, 0);
    assert.equal((await asUser(other, 'update participant_roast_profiles set boundaries=\'leak\'')).rowCount, 0);
    await assert.rejects(asUser(other, 'insert into participant_roast_profiles(user_id) values ($1)', [anna]), /row-level security/);
    await assert.rejects(asUser(anna, 'update participant_roast_profiles set user_id=$1', [other]), /row-level security/);
    await assert.rejects(pool.query('set role anon; select * from participant_roast_profiles').finally(() => pool.query('reset role')), /permission denied/);
    assert.equal((await asUser(anna, "update participant_roast_profiles set answers='{\"teasing\":\"\",\"talent\":\"\",\"passion\":\"\",\"surprise\":\"\"}' returning *")).rowCount, 1);
    await assert.rejects(asUser(anna, "update participant_roast_profiles set answers='{}'"), /check constraint/);
});
test('real PostgreSQL: follow-up slots are atomic, server-only, recoverable and capped at two', async () => {
    const ensureProfile = 'insert into participant_roast_profiles(user_id) values ($1) on conflict (user_id) do nothing returning answers, boundaries';
    const newProfile = await asUser(host, ensureProfile, [host]);
    assert.deepEqual(newProfile.rows[0], { answers: { ...answers, teasing: '' }, boundaries: '' });
    assert.equal((await asUser(anna, ensureProfile, [anna])).rowCount, 0);
    assert.deepEqual((await asUser(anna, 'select answers, boundaries from participant_roast_profiles')).rows[0], { answers, boundaries: 'Familie' });
    await assert.rejects(asUser(anna, 'select reserve_roast_followup($1,$2)', [anna, randomUUID()]), /permission denied/);
    const calls = await Promise.all(Array.from({ length: 5 }, () => pool.query('select reserve_roast_followup($1,$2) as slot', [anna, randomUUID()])));
    assert.equal(calls.filter(r => r.rows[0].slot === 1).length, 1);
    assert.equal((await asUser(anna, 'select * from roast_profile_followups')).rowCount, 0);
    await pool.query("update roast_profile_followups set reserved_until=now()-interval '1 second' where user_id=$1", [anna]);
    assert.equal((await pool.query('select reserve_roast_followup($1,$2) as slot', [anna, randomUUID()])).rows[0].slot, 1);
    await pool.query("update roast_profile_followups set question='Eksempel?',reservation=null,reserved_until=null where user_id=$1", [anna]);
    assert.equal((await asUser(host, 'select * from roast_profile_followups')).rowCount, 0);
    assert.equal((await asUser(anna, "update roast_profile_followups set answer='En konkret historie' returning answer")).rowCount, 1);
    await assert.rejects(asUser(anna, "update roast_profile_followups set question='Endret?'"), /permission denied/);
    await assert.rejects(asUser(anna, 'delete from roast_profile_followups'), /permission denied/);
    assert.equal((await pool.query('select reserve_roast_followup($1,$2) as slot', [anna, randomUUID()])).rows[0].slot, 2);
    await pool.query("update roast_profile_followups set question='Mer?',reservation=null,reserved_until=null where user_id=$1 and slot=2", [anna]);
    assert.equal((await pool.query('select reserve_roast_followup($1,$2) as slot', [anna, randomUUID()])).rows[0].slot, null);
});

test('real PostgreSQL: saving and clearing the full profile is atomic', async () => {
    const next = { ...answers, passion: 'Sjakk' };
    const followups = [{ slot: 1, answer: 'Ny historie' }, { slot: 2, answer: '' }];
    assert.equal((await asUser(anna, 'select save_roast_profile($1,$2,$3)', [next, 'Arbeid', JSON.stringify(followups)])).rowCount, 1);
    // A failing follow-up update rolls back the base answers as well.
    await assert.rejects(asUser(anna, 'select save_roast_profile($1,$2,$3)', [next, 'Arbeid', JSON.stringify([{ slot: 1, answer: 'x'.repeat(601) }])]), /check constraint/);
    const client = await pool.connect();
    try {
        await client.query('begin');
        await client.query('set local role authenticated');
        await client.query("select set_config('request.jwt.claim.sub',$1,true)", [anna]);
        const blank = { teasing: '', talent: '', passion: '', surprise: '' };
        await client.query('select save_roast_profile($1,$2,$3)', [blank, '', JSON.stringify([{ slot: 1, answer: '' }, { slot: 2, answer: '' }])]);
        assert.deepEqual((await client.query('select answers,boundaries from participant_roast_profiles')).rows[0], { answers: blank, boundaries: '' });
        assert.equal((await client.query("select * from roast_profile_followups where answer <> ''")).rowCount, 0);
        assert.equal((await client.query('select * from roast_profile_followups')).rowCount, 2);
    } finally { await client.query('rollback'); client.release(); }
});

test('organizer creates and closes, membership requires an open tasting and its code', async () => {
    const client = await pool.connect();
    try {
        await client.query('begin');
        await client.query('set local role authenticated');
        const login = (id: string) => client.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
        await login(host);
        const { rows: [tasting] } = await client.query("select create_tasting('Smaking', current_date) as id");
        const { rows: [invite] } = await client.query('select tasting_code($1) as code',[tasting.id]);
        await login(anna);
        assert.equal((await client.query('select * from sessions')).rowCount,0);
        assert.equal((await client.query('select tasting_code($1) as code',[tasting.id])).rows[0].code,null);
        assert.equal((await client.query("select join_tasting('BAD') as ok")).rows[0].ok,false);
        assert.equal((await client.query('select join_tasting($1) as ok',[invite.code])).rows[0].ok,true);
        assert.equal((await client.query('select * from sessions')).rowCount,1);
        const { rows: [beer] } = await client.query("insert into beers(name) values ('Testøl') returning id");
        await client.query('insert into ratings(session_id,beer_id,user_id) values($1,$2,$3)',[tasting.id,beer.id,anna]);
        await login(host);
        await client.query('select close_tasting($1)',[tasting.id]);
        await login(other);
        assert.equal((await client.query('select join_tasting($1) as ok',[invite.code])).rows[0].ok,false);
        await login(anna);
        await assert.rejects(client.query('update ratings set taste=1 where session_id=$1',[tasting.id]), /avsluttet/);
    } finally { await client.query('rollback'); client.release(); }
    await assert.rejects(asUser(other,"select create_tasting('Smaking',current_date)"), /insufficient_privilege|permission denied/);
});

test('only the tasting host can read and change who brought a beer', async () => {
    const client = await pool.connect();
    try {
        await client.query('begin');
        const { rows: [tasting] } = await client.query("insert into sessions(name,date,host_id,is_active) values('Smaking',current_date,$1,true) returning id", [host]);
        const { rows: [beer] } = await client.query("insert into beers(name) values('Testøl') returning id");
        const target = [tasting.id, beer.id];
        await client.query('insert into session_beers(session_id,beer_id) values($1,$2)', target);
        await client.query('insert into session_participants(session_id,user_id) values($1,$2)', [tasting.id, anna]);
        await client.query('set local role authenticated');
        const login = (id: string) => client.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
        const setBringer = 'insert into session_beer_bringers(session_id,beer_id,user_id) values($1,$2,$3) on conflict (session_id,beer_id) do update set user_id=excluded.user_id';
        await login(host);
        await client.query(setBringer, [...target, anna]);
        assert.equal((await client.query('select user_id from session_beer_bringers')).rows[0].user_id, anna);
        await client.query('savepoint invalid_bringers');
        await assert.rejects(client.query(setBringer, [...target, other]), /foreign key/);
        await client.query('rollback to invalid_bringers');
        await login(anna);
        assert.equal((await client.query('select user_id from session_beer_bringers')).rowCount, 0);
        assert.equal((await client.query('delete from session_beer_bringers')).rowCount, 0);
        await assert.rejects(client.query(setBringer, [...target, anna]), /row-level security/);
    } finally { await client.query('rollback'); client.release(); }
});

test('text commentary preserves cache reservations, existing audio and server-only access', async () => {
    const client = await pool.connect();
    try {
        await client.query('begin');
        const { rows: [tasting] } = await client.query(
            "insert into sessions(name,host_id) values ('Kommentarer', $1) returning id", [host],
        );
        await client.query('set local role service_role');
        const reserve = async (key: string) => (await client.query(
            'select reserve_tasting_audio($1,$2,$3) as reserved', [tasting.id, key, randomUUID()],
        )).rows[0].reserved;
        await client.query("insert into tasting_audio(session_id,item,audio) values ($1,'old-audio','bXAz')", [tasting.id]);
        assert.equal(await reserve('old-audio'), false);
        assert.equal(await reserve('text'), true);
        assert.equal(await reserve('text'), false);
        await client.query("update tasting_audio set reserved_until = now() - interval '1 second' where session_id = $1 and item = 'text'", [tasting.id]);
        assert.equal(await reserve('text'), true);
        const commentary = 'Testkommentar '.repeat(50).trim();
        await client.query("update tasting_audio set commentary = $2, reservation = null where session_id = $1 and item = 'text'", [tasting.id, commentary]);
        await client.query("update tasting_audio set reserved_until = now() - interval '1 second' where session_id = $1 and item = 'text'", [tasting.id]);
        assert.equal(await reserve('text'), false);
        assert.deepEqual((await client.query('select audio,commentary from tasting_audio where session_id = $1 order by item', [tasting.id])).rows, [
            { audio: 'bXAz', commentary: null },
            { audio: null, commentary },
        ]);
        await client.query('set local role authenticated');
        await assert.rejects(client.query('select commentary from tasting_audio'), /permission denied/);
    } finally {
        await client.query('rollback');
        client.release();
    }
});

test('follow-up regeneration serializes requests and rejects answers to stale questions', async () => {
    const client = await pool.connect();
    const oldQuestion = 'Opprinnelig spørsmål?';
    const oldAnswer = 'Opprinnelig svar.';
    const token = randomUUID();
    try {
        await client.query('begin');
        await client.query('update roast_profile_followups set question=$1, answer=$2 where user_id=$3 and slot=1', [oldQuestion, oldAnswer, anna]);
        await client.query('set local role service_role');
        const reserve = async (slot: number) => (await client.query(
            'select reserve_roast_followup($1,$2,$3) as slot', [anna, token, slot],
        )).rows[0].slot;
        assert.equal(await reserve(1), 1);
        assert.equal(await reserve(2), null);
        assert.equal((await client.query('select reserve_roast_followup($1,$2) as slot', [anna, randomUUID()])).rows[0].slot, null);
        assert.deepEqual((await client.query('select question,answer from roast_profile_followups where user_id=$1 and slot=1', [anna])).rows[0],
            { question: oldQuestion, answer: oldAnswer });
        await client.query('update roast_profile_followups set reservation=null,reserved_until=null where user_id=$1 and reservation=$2', [anna, token]);
        assert.equal(await reserve(1), 1);
        await client.query("update roast_profile_followups set question='Nytt spørsmål?',answer='',reservation=null,reserved_until=null where user_id=$1 and reservation=$2", [anna, token]);
        await client.query('set local role authenticated');
        await client.query("select set_config('request.jwt.claim.sub',$1,true)", [anna]);
        assert.deepEqual((await client.query('select question,answer from roast_profile_followups where slot=1')).rows[0],
            { question: 'Nytt spørsmål?', answer: '' });
        await assert.rejects(client.query('select save_roast_profile($1,$2,$3)', [
            answers, '', JSON.stringify([{ slot: 1, question: oldQuestion, answer: oldAnswer }]),
        ]), /Follow-up question has changed/);
    } finally {
        await client.query('rollback');
        client.release();
    }
});
