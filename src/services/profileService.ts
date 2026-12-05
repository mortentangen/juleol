import { supabase } from '../lib/supabase';
import { emptyAnswers, parseAnswers, type ProfileAnswers, type ProfileFollowup, type RoastProfile } from '../../shared/roastProfile';
import { requestApi } from './openaiService';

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
        followup_answers: followups.map(f => ({ slot: f.slot, answer: f.answer.trim() })),
    });
    if (error) throw new Error('Kunne ikke lagre profilen. Svarene dine står fortsatt i skjemaet.');
}
export async function addFollowup(answers: ProfileAnswers, draftFollowups: ProfileFollowup[]): Promise<ProfileFollowup> {
    const draftAnswers = parseAnswers(answers);
    if (!Object.values(draftAnswers).some(Boolean)) throw new Error('Skriv minst ett svar først.');
    if (import.meta.env.DEV) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error('Logg inn på nytt.');
        const { followups } = await loadProfile(user.id);
        if (followups.length >= 2) throw new Error('Du har allerede to oppfølgingsspørsmål.');
        const followup = { user_id: user.id, slot: followups.length + 1, question: followups.length ? 'Hva skjedde sist denne interessen tok litt overhånd?' : 'Kan du fortelle om en konkret gang dette skjedde?', answer: '' };
        const { error } = await supabase.from('roast_profile_followups').insert(followup);
        if (error) throw error;
        return followup;
    }
    const response = await requestApi('/api/profile-followup', {
        answers: draftAnswers,
        followupAnswers: draftFollowups.map(({ slot, answer }) => ({ slot, answer: answer.trim() })),
    });
    return (await response.json()).followup;
}
