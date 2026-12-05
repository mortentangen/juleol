export const PROFILE_QUESTIONS = [
    { id: 'teasing', label: 'Hva blir du oftest ertet for av venner, familie eller kolleger?' },
    { id: 'talent', label: 'Hva mener du selv at du er urimelig god på?' },
    { id: 'passion', label: 'Hvilken interesse eller vane tar du litt mer alvorlig enn folk flest?' },
    { id: 'surprise', label: 'Hva ved deg ville overrasket de andre rundt bordet?' },
] as const;
export const MAX_ANSWER_LENGTH = 600;
export type ProfileAnswers = Record<typeof PROFILE_QUESTIONS[number]['id'], string>;
export interface RoastProfile {
    user_id: string;
    question_version: number;
    answers: ProfileAnswers;
    boundaries: string;
    updated_at?: string;
}
export interface ProfileFollowup { user_id: string; slot: number; question: string; answer: string }
export const emptyAnswers = (): ProfileAnswers => ({ teasing: '', talent: '', passion: '', surprise: '' });
export function parseAnswers(value: unknown): ProfileAnswers {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Ugyldige profilsvar.');
    const input = value as Record<string, unknown>;
    const result = emptyAnswers();
    for (const { id } of PROFILE_QUESTIONS) {
        if (typeof input[id] !== 'string' || input[id].length > MAX_ANSWER_LENGTH) throw new Error('Hvert svar kan ha høyst 600 tegn.');
        result[id] = input[id].trim();
    }
    return result;
}
