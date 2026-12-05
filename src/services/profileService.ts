import { supabase } from '../lib/supabase';
import { emptyAnswers, parseAnswers, type ProfileAnswers, type ProfileFollowup, type RoastProfile } from '../../shared/roastProfile';
import { requestApi } from './aiService';

export async function loadProfile(userId: string) {
    const [profile, followups] = await Promise.all([
        supabase.from('participant_roast_profiles').select('*').eq('user_id', userId).maybeSingle(),
        supabase.from('roast_profile_followups').select('user_id,slot,question,answer').eq('user_id', userId).order('slot'),
    ]);
    if (profile.error || followups.error) throw new Error('Kunne ikke hente profilen. Prøv igjen.');
    return {
        profile: (profile.data || { user_id: userId, question_version: 1, answers: emptyAnswers(), boundaries: '' }) as RoastProfile,
        followups: (followups.data || []) as ProfileFollowup[],
    };
}
export async function saveProfile(profile: RoastProfile, followups: ProfileFollowup[]) {
    const { error } = await supabase.rpc('save_roast_profile', {
        base_answers: parseAnswers(profile.answers), forbidden: profile.boundaries.trim(),
        followup_answers: followups.map(({ slot, question, answer }) => ({ slot, question, answer: answer.trim() })),
    });
    if (error?.code === '40001') throw new Error('Et oppfølgingsspørsmål er endret eller lages på nytt. Svarene dine står fortsatt i skjemaet.');
    if (error) throw new Error('Kunne ikke lagre profilen. Svarene dine står fortsatt i skjemaet.');
}
export async function requestFollowup(answers: ProfileAnswers, draftFollowups: ProfileFollowup[], replace?: ProfileFollowup): Promise<ProfileFollowup> {
    const draftAnswers = parseAnswers(answers);
    if (!Object.values(draftAnswers).some(Boolean)) throw new Error('Skriv minst ett svar først.');
    if (import.meta.env.DEV) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error('Logg inn på nytt.');
        const { followups } = await loadProfile(user.id);
        if (replace) {
            const question = [
                'Har du et eksempel som overrasket de andre rundt bordet?',
                'Hva er det mest typiske eksempelet du kommer på?',
                'Når fikk noen sist se denne siden av deg?',
            ].find(candidate => !followups.some(item => item.question === candidate));
            if (!question) throw new Error('Nissen kunne ikke lage et nytt spørsmål.');
            const { data, error } = await supabase.from('roast_profile_followups')
                .update({ question, answer: '' }).eq('user_id', user.id).eq('slot', replace.slot)
                .eq('question', replace.question).select('user_id,slot,question,answer').single();
            if (error || !data) throw new Error('Spørsmålet kunne ikke erstattes. Oppdater siden og prøv igjen.');
            return data as ProfileFollowup;
        }
        if (followups.length >= 2) throw new Error('Du har allerede to oppfølgingsspørsmål.');
        const followup = { user_id: user.id, slot: followups.length + 1, question: followups.length ? 'Hva skjedde sist denne interessen tok litt overhånd?' : 'Kan du fortelle om en konkret gang dette skjedde?', answer: '' };
        const { error } = await supabase.from('roast_profile_followups').insert(followup);
        if (error) throw error;
        return followup;
    }
    const response = await requestApi('/api/profile-followup', {
        answers: draftAnswers,
        followupAnswers: draftFollowups.map(({ slot, answer }) => ({ slot, answer: answer.trim() })),
        ...(replace ? { replaceSlot: replace.slot, expectedQuestion: replace.question } : {}),
    });
    return (await response.json()).followup;
}
