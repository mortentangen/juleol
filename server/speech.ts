import { HttpError } from './http.ts';

export const speechModel = 'elevenlabs/eleven-v4';
export const speechLanguage = 'no';
const maxAudioBytes = 1024 * 1024;

function isSpeechEnabled() {
    return process.env.SANTA_TTS_ENABLED === '1';
}

export function getSpeechConfig() {
    if (!isSpeechEnabled()) return null;
    const key = process.env.OPENROUTER_API_KEY?.trim();
    const voice = process.env.ELEVENLABS_VOICE_ID?.trim();
    return key && voice ? { key, voice } : null;
}

export function requireSpeechConfig() {
    if (!isSpeechEnabled()) throw new HttpError(403, 'Opplesing av nissekommentarer er slått av.');
    const config = getSpeechConfig();
    if (!config) throw new HttpError(503, 'Nissens stemme er ikke konfigurert på serveren ennå.');
    return config;
}

export async function synthesizeCommentary(commentary: string, { key, voice } = requireSpeechConfig()): Promise<ArrayBuffer> {
    try {
        const response = await fetch('https://openrouter.ai/api/v1/audio/speech', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
            body: JSON.stringify({
                model: speechModel,
                input: commentary,
                voice,
                response_format: 'mp3',
                provider: {
                    only: ['elevenlabs'],
                    allow_fallbacks: false,
                    options: { elevenlabs: { language_code: speechLanguage } },
                },
            }),
            signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) {
            await response.body?.cancel();
            console.warn('Nisse speech: OpenRouter HTTP error', { status: response.status });
            throw new Error('Speech request failed');
        }
        const audio = await response.arrayBuffer();
        const bytes = new Uint8Array(audio);
        const hasMp3Header = (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
            (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
        if (bytes.length < 4 || bytes.length > maxAudioBytes || !hasMp3Header) throw new Error('Invalid MP3 response');
        return audio;
    } catch {
        throw new HttpError(502, 'Nissen kunne ikke lese opp kommentaren. Prøv igjen.');
    }
}

export const privateMp3 = (audio: ArrayBuffer) => new Response(audio, {
    headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' },
});
