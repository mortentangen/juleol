import type { CommentaryTarget } from '../../shared/commentary';
import { getLocalCommentaryContext } from '../lib/localSupabase';
import { supabase } from '../lib/supabase';
export async function requestApi(path: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Logg inn på nytt.');
    const timeout = AbortSignal.timeout(75000);
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'Nissen svarer ikke nå. Prøv igjen.');
    }
    return response;
}

export interface Commentary {
    text: string;
    id: string | null;
}

export async function requestCommentary(sessionId: string, target: CommentaryTarget, regenerationId?: string): Promise<Commentary> {
    if (import.meta.env.DEV && import.meta.env.VITE_LOCAL_LIVE_ROASTS !== '1') {
        const text = target.kind === 'beer'
            ? 'Nissen har sett på poengene. Dette ølet får plass ved julebordet.'
            : 'Nissen deler ut kveldens utmerkelse. Her har noen tatt smakingen på alvor.';
        return { text, id: null };
    }
    const response = import.meta.env.DEV
        ? await requestApi('/api/local-commentary', await getLocalCommentaryContext(sessionId, target))
        : await requestApi('/api/commentary', { sessionId, ...target, regenerationId });
    const { commentary, commentaryId, speechEnabled } = await response.json();
    if (typeof commentary !== 'string' || !commentary.trim()) throw new Error('Nissen sendte en ugyldig kommentar.');
    const id = typeof commentaryId === 'string' ? commentaryId : import.meta.env.DEV && speechEnabled === true ? `local:${regenerationId ?? commentary}` : null;
    return { text: commentary, id };
}

export async function requestCommentaryAudio(sessionId: string, id: string, text: string, signal: AbortSignal) {
    const response = import.meta.env.DEV
        ? await requestApi('/api/local-commentary-audio', { commentary: text }, signal)
        : await requestApi('/api/commentary-audio', { sessionId, commentaryId: id }, signal);
    return response.blob();
}
