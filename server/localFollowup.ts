import { MAX_ANSWER_LENGTH, parseAnswers } from '../shared/roastProfile.ts';
import { generateFollowup } from './ai.ts';
import { apiError, HttpError, privateJson, readBody } from './http.ts';

export async function localFollowup(request: Request): Promise<Response> {
    try {
        const body = await readBody(request);
        let answers;
        try { answers = parseAnswers(body.answers); }
        catch (error) { throw new HttpError(400, (error as Error).message); }
        if (!Object.values(answers).some(Boolean)) throw new HttpError(400, 'Skriv minst ett svar først.');
        if (!Array.isArray(body.previous) || body.previous.length > 2) {
            throw new HttpError(400, 'Ugyldige oppfølgingssvar.');
        }
        const previous = body.previous.map(item => {
            if (typeof item?.question !== 'string' || !item.question || item.question.length > 200 ||
                typeof item.answer !== 'string' || item.answer.length > MAX_ANSWER_LENGTH) {
                throw new HttpError(400, 'Ugyldige oppfølgingssvar.');
            }
            return { question: item.question, answer: item.answer.trim() };
        });
        const question = await generateFollowup({ answers, previous }, null);
        if (previous.some(item => item.question === question)) throw new HttpError(502, 'Nissen gjentok et spørsmål. Prøv igjen.');
        return privateJson({ question });
    } catch (error) {
        return apiError(error);
    }
}
