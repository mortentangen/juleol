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
// Local development never sends test identities or profiles to an external API.
function demoAudio(): ArrayBuffer {
    const samples = 8000;
    const bytes = new ArrayBuffer(44 + samples * 2);
    const view = new DataView(bytes);
    const write = (offset: number, text: string) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
    write(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); write(8, 'WAVE'); write(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 8000, true); view.setUint32(28, 16000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, samples * 2, true);
    for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, Math.sin(i * 2 * Math.PI * 440 / 8000) * 2500 * (1 - i / samples), true);
    return bytes;
}
export async function generateBeerCommentaryAudio(sessionId: string, beerId: string): Promise<ArrayBuffer> {
    if (import.meta.env.DEV) return demoAudio();
    return (await requestApi('/api/commentary', { kind: 'beer', sessionId, beerId })).arrayBuffer();
}
export async function generateFunFactCommentaryAudio(sessionId: string, award: string): Promise<ArrayBuffer> {
    if (import.meta.env.DEV) return demoAudio();
    return (await requestApi('/api/commentary', { kind: 'award', sessionId, award })).arrayBuffer();
}
