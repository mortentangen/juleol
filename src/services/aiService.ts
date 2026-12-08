import type { CommentaryTarget } from '../../shared/commentary';
import { getLocalCommentaryContext } from '../lib/localSupabase';
import { supabase } from '../lib/supabase';
export async function requestApi(path: string, body: Record<string, unknown>): Promise<Response> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Logg inn på nytt.');
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(75000) });
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'Nissen svarer ikke nå. Prøv igjen.');
    }
    return response;
}

export async function requestCommentary(sessionId: string, target: CommentaryTarget): Promise<string> {
    if (import.meta.env.DEV && import.meta.env.VITE_LOCAL_LIVE_ROASTS !== '1') {
        return target.kind === 'beer'
            ? 'Nissen har sett på poengene. Dette ølet får plass ved julebordet.'
            : 'Nissen deler ut kveldens utmerkelse. Her har noen tatt smakingen på alvor.';
    }
    const response = import.meta.env.DEV
        ? await requestApi('/api/local-commentary', await getLocalCommentaryContext(sessionId, target))
        : await requestApi('/api/commentary', { sessionId, ...target });
    const { commentary } = await response.json();
    if (typeof commentary !== 'string' || !commentary.trim()) throw new Error('Nissen sendte en ugyldig kommentar.');
    return commentary;
}
