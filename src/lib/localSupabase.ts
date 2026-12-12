import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import { beerCommentaryFacts, commentaryAwards, commentaryHistory, commentaryProfiles, type CommentaryTarget } from '../../shared/commentary.ts';
import type { ProfileFollowup, RoastProfile } from '../../shared/roastProfile.ts';
import { calculateLeaderboardStats } from '../services/leaderboardService.ts';
import type { RatingWithRelations } from '../types/index.ts';

// This adapter is used only by the Vite development server. Nothing is sent to Supabase.
const USER_KEY = 'juleol.local.user';
const DATA_KEY = 'juleol.local.data';
const names = ['Anna', 'Bjørn', 'Camilla', 'David'];
export const localUsers: User[] = names.map((name, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 1}`,
    email: `test${index + 1}@juleol.local`,
    app_metadata: {},
    user_metadata: { full_name: name },
    aud: 'authenticated',
    created_at: '2025-01-01T00:00:00.000Z',
}));

type Row = Record<string, unknown>;
type Database = Record<string, Row[]>;
const emptyDatabase = (): Database => ({
    profiles: localUsers.map(user => ({ id: user.id, full_name: user.user_metadata.full_name, avatar_url: null })),
    sessions: [], session_participants: [], beers: [], session_beers: [], ratings: [], participant_roast_profiles: [], roast_profile_followups: [],
});
const readDatabase = (): Database => {
    let db: Database;
    try { db = JSON.parse(localStorage.getItem(DATA_KEY) || 'null') || emptyDatabase(); }
    catch { db = emptyDatabase(); }
    db.participant_roast_profiles ??= [];
    db.roast_profile_followups ??= [];
    db.session_beer_bringers ??= [];
    const seedKey = 'juleol.local.scoreboard-demo-created';
    if (!localStorage.getItem(seedKey)) {
        const sessionId = '655ee20c-fa56-4ded-a656-f0fb10112a9b';
        const now = new Date().toISOString();
        db.sessions.push({ id: sessionId, name: 'Testsmaking – tilfeldig scoreboard', host_id: localUsers[0].id, join_code: 'DEMO26', date: now.slice(0, 10), created_at: now, is_active: true });
        localUsers.forEach(user => db.session_participants.push({ session_id: sessionId, user_id: user.id, joined_at: now }));
        const beers = Array.from({ length: 20 }, (_, i) => ({ id: crypto.randomUUID(), name: `Testjuleøl ${String(i + 1).padStart(2, '0')}`, brewery: 'Testbryggeri', style: 'Juleøl', created_at: now }));
        db.beers.push(...beers);
        beers.forEach((beer, i) => db.session_beers.push({ session_id: sessionId, beer_id: beer.id, sorting_order: i, added_by: localUsers[0].id, created_at: now }));
        localUsers.forEach((user, i) => {
            for (let j = 0; j < 10; j++) {
                db.ratings.push({ id: crypto.randomUUID(), session_id: sessionId, user_id: user.id, beer_id: beers[(j + i * 3) % 20].id, taste: Math.floor(Math.random() * 6), mouthfeel: Math.floor(Math.random() * 6), overall: Math.floor(Math.random() * 6), comment: '', created_at: now });
            }
        });
        localStorage.setItem(DATA_KEY, JSON.stringify(db));
        localStorage.setItem(seedKey, '1');
    }
    return db;
};
const currentUser = () => localUsers.find(user => user.id === localStorage.getItem(USER_KEY)) ?? null;
const currentSession = (): Session | null => {
    const user = currentUser();
    return user ? { user, access_token: 'local', refresh_token: 'local', token_type: 'bearer', expires_in: 3600 } : null;
};
const authListeners = new Set<(event: 'SIGNED_IN' | 'SIGNED_OUT', session: Session | null) => void>();
const changeListeners = new Set<() => void>();

export function signInLocal(userId: string) {
    if (!localUsers.some(user => user.id === userId)) throw new Error('Ukjent testbruker');
    localStorage.setItem(USER_KEY, userId);
    authListeners.forEach(listener => listener('SIGNED_IN', currentSession()));
}

class LocalQuery implements PromiseLike<{ data: unknown; error: Error | null }> {
    private table: string;
    private filters: ((row: Row, db: Database) => boolean)[] = [];
    private operation: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
    private values: Row[] = [];
    private conflict: string[] = [];
    private selection = '';
    private singleMode: 'single' | 'maybe' | null = null;
    private sortColumn = '';
    private ascending = true;
    private maxRows: number | null = null;

    constructor(table: string) { this.table = table; }
    select(selection = '*') { this.selection = selection; return this; }
    insert(values: Row | Row[]) { this.operation = 'insert'; this.values = Array.isArray(values) ? values : [values]; return this; }
    upsert(values: Row | Row[], options?: { onConflict?: string }) {
        this.operation = 'upsert'; this.values = Array.isArray(values) ? values : [values];
        this.conflict = options?.onConflict?.split(',') ?? ['id']; return this;
    }
    update(values: Row) { this.operation = 'update'; this.values = [values]; return this; }
    delete() { this.operation = 'delete'; return this; }
    eq(column: string, value: unknown) {
        this.filters.push((row, db) => column === 'session_participants.user_id'
            ? db.session_participants.some(participant => participant.session_id === row.id && participant.user_id === value)
            : row[column] === value);
        return this;
    }
    ilike(column: string, value: string) {
        const pattern = new RegExp(`^${value.split('%').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');
        this.filters.push(row => pattern.test(String(row[column] ?? ''))); return this;
    }
    order(column: string, options?: { ascending?: boolean }) { this.sortColumn = column; this.ascending = options?.ascending ?? true; return this; }
    limit(count: number) { this.maxRows = count; return this; }
    single() { this.singleMode = 'single'; return this; }
    maybeSingle() { this.singleMode = 'maybe'; return this; }
    then<TResult1 = { data: unknown; error: Error | null }, TResult2 = never>(
        onfulfilled?: ((value: { data: unknown; error: Error | null }) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ): PromiseLike<TResult1 | TResult2> { return Promise.resolve().then(() => this.execute()).then(onfulfilled, onrejected); }

    private execute(): { data: unknown; error: Error | null } {
        const db = readDatabase();
        const isPrivate = ['participant_roast_profiles', 'roast_profile_followups'].includes(this.table);
        const owner = currentUser()?.id;
        if (isPrivate && (!owner || this.values.some(value => value.user_id && value.user_id !== owner))) return { data: null, error: new Error('Ingen tilgang') };
        const table = db[this.table];
        if (!table) return { data: null, error: new Error(`Ukjent tabell: ${this.table}`) };
        const visible = (row: Row) => {
            if (this.table === 'session_beer_bringers') {
                return db.sessions.some(session => session.id === row.session_id && session.host_id === owner);
            }
            if (owner === localUsers[0].id || !['sessions', 'session_participants', 'ratings', 'session_beers'].includes(this.table)) return true;
            const target = this.table === 'sessions' ? row.id : row.session_id;
            return db.session_participants.some(p => p.user_id === owner && p.session_id === target);
        };
        const matches = (row: Row) => visible(row) && (!isPrivate || row.user_id === owner) && this.filters.every(filter => filter(row, db));
        if (this.table === 'session_beer_bringers' && this.values.length) {
            const affected = this.operation === 'update'
                ? table.filter(matches).map(row => ({ ...row, ...this.values[0] }))
                : this.values;
            if (affected.some(row => !visible(row) ||
                !db.session_beers.some(beer => beer.session_id === row.session_id && beer.beer_id === row.beer_id) ||
                !db.session_participants.some(member => member.session_id === row.session_id && member.user_id === row.user_id))) {
                return { data: null, error: new Error('Ølet eller deltakeren er ikke tilgjengelig i smakingen.') };
            }
        }
        if (this.operation !== 'select' && ['ratings', 'session_beers'].includes(this.table)) {
            const affected = ['insert', 'upsert'].includes(this.operation) ? this.values : table.filter(matches);
            if (affected.some(row => !visible(row) || !db.sessions.find(s => s.id === row.session_id)?.is_active)) {
                return { data: null, error: new Error('Smakingen er avsluttet eller utilgjengelig.') };
            }
        }
        let rows: Row[];
        if (this.operation === 'insert' || this.operation === 'upsert') {
            rows = this.values.map(value => {
                const existing = this.operation === 'upsert' ? table.find(row => this.conflict.every(key => row[key] === value[key])) : undefined;
                if (existing) { Object.assign(existing, value); return existing; }
                const row: Row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...value };
                if (this.table === 'sessions') {
                    row.is_active = true;
                    db.session_participants.push({ session_id: row.id, user_id: row.host_id });
                }
                if (this.table === 'session_beers') row.sorting_order ??= 0;
                table.push(row); return row;
            });
        } else if (this.operation === 'update') {
            rows = table.filter(matches);
            rows.forEach(row => Object.assign(row, this.values[0]));
        } else if (this.operation === 'delete') {
            rows = table.filter(matches);
            db[this.table] = table.filter(row => !matches(row));
            if (this.table === 'session_beers') {
                db.session_beer_bringers = db.session_beer_bringers.filter(bringer =>
                    !rows.some(beer => beer.session_id === bringer.session_id && beer.beer_id === bringer.beer_id));
            }
        } else {
            rows = table.filter(matches);
        }
        if (this.operation !== 'select') {
            localStorage.setItem(DATA_KEY, JSON.stringify(db));
            changeListeners.forEach(listener => listener());
        }
        if (this.sortColumn) {
            const column = this.sortColumn;
            rows.sort((a, b) => String(a[column] ?? '').localeCompare(String(b[column] ?? ''), undefined, { numeric: true }) * (this.ascending ? 1 : -1));
        }
        if (this.maxRows !== null) rows = rows.slice(0, this.maxRows);
        rows = rows.map(row => ({
            ...row,
            ...(this.table === 'session_beers' && this.selection.includes('beers (') ? { beers: db.beers.find(beer => beer.id === row.beer_id) ?? null } : {}),
            ...(this.table === 'session_beers' && this.selection.includes('profiles:added_by') ? { profiles: db.profiles.find(profile => profile.id === row.added_by) ?? null } : {}),
            ...(this.table === 'ratings' && this.selection.includes('beers (') ? { beers: db.beers.find(beer => beer.id === row.beer_id) ?? null } : {}),
            ...(this.table === 'ratings' && this.selection.includes('profiles (') ? { profiles: db.profiles.find(profile => profile.id === row.user_id) ?? null } : {}),
            ...(this.table === 'session_participants' && this.selection.includes('profiles (') ? { profiles: db.profiles.find(profile => profile.id === row.user_id) ?? null } : {}),
        }));
        if (this.singleMode) {
            if (rows.length > 1 || (rows.length === 0 && this.singleMode === 'single')) return { data: null, error: new Error('Fant ikke nøyaktig én rad') };
            return { data: rows[0] ?? null, error: null };
        }
        return { data: rows, error: null };
    }
}

const localClient = {
    auth: {
        getSession: async () => ({ data: { session: currentSession() }, error: null }),
        getUser: async () => ({ data: { user: currentUser() }, error: null }),
        onAuthStateChange: (listener: (event: 'SIGNED_IN' | 'SIGNED_OUT', session: Session | null) => void) => {
            authListeners.add(listener);
            return { data: { subscription: { unsubscribe: () => authListeners.delete(listener) } } };
        },
        signOut: async () => {
            localStorage.removeItem(USER_KEY);
            authListeners.forEach(listener => listener('SIGNED_OUT', null));
            return { error: null };
        },
    },
    rpc: async (name: string, args: { code_input?: string; title?: string; tasting_date?: string; target?: string; base_answers: unknown; forbidden: string; followup_answers: { slot: number; question?: string; answer: string }[] }) => {
        const owner = currentUser()?.id;
        const organizer = owner === localUsers[0].id;
        if (name === 'is_tasting_organizer') return { data: organizer, error: null };
        const sessions = readDatabase().sessions;
        if (name === 'join_tasting' && owner) {
            const tasting = sessions.find(s => s.is_active && s.join_code === args.code_input);
            if (!tasting) return { data: false, error: null };
            const db = readDatabase();
            if (!db.session_participants.some(p => p.session_id === tasting.id && p.user_id === owner)) {
                await localClient.from('session_participants').insert({ session_id: tasting.id, user_id: owner });
            }
            return { data: true, error: null };
        }
        if (organizer && name === 'create_tasting') return await localClient.from('sessions').insert({
            name: args.title, date: args.tasting_date, host_id: owner, join_code: crypto.randomUUID().slice(0,6).toUpperCase()
        });
        if (organizer && name === 'tasting_code') return { data: sessions.find(s => s.id === args.target)?.join_code, error: null };
        if (organizer && name === 'close_tasting') return await localClient.from('sessions').update({ is_active: false }).eq('id', args.target);
        if (name !== 'save_roast_profile' || !owner) return { data: null, error: new Error('Ingen tilgang') };
        const db = readDatabase();
        const row = { user_id: owner, question_version: 1, answers: args.base_answers, boundaries: args.forbidden, updated_at: new Date().toISOString() };
        const index = db.participant_roast_profiles.findIndex(p => p.user_id === owner);
        if (index < 0) db.participant_roast_profiles.push(row); else db.participant_roast_profiles[index] = row;
        for (const answer of args.followup_answers) {
            const followup = db.roast_profile_followups.find(f => f.user_id === owner && f.slot === answer.slot);
            if (answer.question !== undefined && followup?.question !== answer.question) {
                return { data: null, error: Object.assign(new Error('Oppfølgingsspørsmålet er endret.'), { code: '40001' }) };
            }
            if (followup) followup.answer = answer.answer;
        }
        localStorage.setItem(DATA_KEY, JSON.stringify(db));
        return { data: null, error: null };
    },
    from: (table: string) => new LocalQuery(table),
    channel: () => {
        let callback: (() => void) | undefined;
        const channel = {
            on: (_event: string, _filter: unknown, listener: () => void) => { callback = listener; return channel; },
            subscribe: () => { if (callback) changeListeners.add(callback); return channel; },
            unsubscribe: () => { if (callback) changeListeners.delete(callback); },
        };
        return channel;
    },
    removeChannel: (channel: { unsubscribe: () => void }) => channel.unsubscribe(),
};

export const localSupabase = localClient as unknown as SupabaseClient;

export function saveLocalFollowup(userId: string, question: string, replace?: ProfileFollowup): ProfileFollowup {
    if (currentUser()?.id !== userId) throw new Error('Logg inn på nytt.');
    const db = readDatabase();
    const rows = db.roast_profile_followups;
    const followups = rows.filter(row => row.user_id === userId);
    if (followups.some(row => row.question === question)) throw new Error('Nissen gjentok et spørsmål. Prøv igjen.');

    const slot = replace?.slot ?? [1, 2].find(slot => !followups.some(row => row.slot === slot));
    if (!slot) throw new Error('Du har allerede to oppfølgingsspørsmål.');
    const followup = { user_id: userId, slot, question, answer: '' };
    if (replace) {
        const index = rows.findIndex(row => row.user_id === userId && row.slot === slot && row.question === replace.question);
        if (index === -1) throw new Error('Spørsmålet kunne ikke erstattes. Oppdater siden og prøv igjen.');
        rows[index] = { ...rows[index], ...followup };
    } else {
        rows.push(followup);
    }
    localStorage.setItem(DATA_KEY, JSON.stringify(db));
    changeListeners.forEach(listener => listener());
    return followup;
}

export async function getLocalCommentaryContext(sessionId: string, target: CommentaryTarget) {
    if (currentUser()?.id !== localUsers[0].id) throw new Error('Bare arrangøren kan starte nissen.');
    const db = readDatabase();
    const session = db.sessions.find(row => row.id === sessionId);
    if (!session) throw new Error('Fant ikke smakingen.');
    const memberIds = [...new Set([session.host_id, ...db.session_participants
        .filter(row => row.session_id === sessionId).map(row => row.user_id)])].filter((id): id is string => typeof id === 'string');
    const { data, error } = await localClient.from('ratings').select('*, beers (*), profiles (full_name)').eq('session_id', sessionId);
    if (error) throw error;
    const ratings = (data as RatingWithRelations[]).filter(rating => memberIds.includes(rating.user_id));
    const stats = calculateLeaderboardStats(ratings, 'all');
    const { data: bringers, error: bringersError } = await localClient.from('session_beer_bringers')
        .select('beer_id,user_id').eq('session_id', sessionId);
    if (bringersError) throw bringersError;
    const bringerByBeer = new Map((bringers as { beer_id: string; user_id: string }[]).map(row => [row.beer_id, row.user_id]));
    const context = <Facts extends object>(facts: Facts, userIds: string[]) => ({
        facts,
        profiles: commentaryProfiles(
            (db.participant_roast_profiles as unknown as RoastProfile[]).filter(profile => userIds.includes(profile.user_id)),
            (db.roast_profile_followups as unknown as ProfileFollowup[]).filter(followup => userIds.includes(followup.user_id) && followup.question),
        ),
    });
    if (target.kind === 'beer') {
        const score = stats.beerScores.find(score => score.beer.id === target.beerId);
        if (!score || !memberIds.every(id => score.ratings.some(rating => rating.user_id === id))) {
            throw new Error('Vent til alle deltakerne har vurdert ølet.');
        }
        const targetIds = score.ratings.map(rating => rating.user_id);
        return context({
            ...beerCommentaryFacts(score, bringerByBeer.get(target.beerId)),
            history: commentaryHistory(stats.beerScores, memberIds, targetIds, bringerByBeer, score),
        }, targetIds);
    }
    const awards = commentaryAwards(stats.funStats);
    if (!Object.hasOwn(awards, target.award)) throw new Error('Ukjent utmerkelse.');
    const award = awards[target.award as keyof typeof awards];
    if (!award.winner) throw new Error('Det er ikke nok vurderinger til denne utmerkelsen.');
    const targetIds = [award.winner.userId];
    return context({
        kind: 'award' as const, ...award, winner: award.winner,
        history: commentaryHistory(stats.beerScores, memberIds, targetIds, bringerByBeer),
    }, targetIds);
}
