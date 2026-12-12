import type { BeerScore, FunStats } from '../src/types/index.ts';
import { parseAnswers, type ProfileFollowup, type RoastProfile } from './roastProfile.ts';

export type CommentaryTarget = { kind: 'beer'; beerId: string } | { kind: 'award'; award: string };

export function beerCommentaryFacts(score: BeerScore, broughtByUserId?: string) {
    const bringer = score.ratings.find(rating => rating.user_id === broughtByUserId);
    return {
        kind: 'beer' as const,
        beer: score.beer.name,
        broughtBy: bringer ? { userId: bringer.user_id, name: bringer.profiles?.full_name || 'Anonym' } : null,
        avgScore: score.avgScore,
        maxScore: 15,
        ratings: score.ratings.slice().sort((a, b) => a.user_id.localeCompare(b.user_id)).map(rating => ({
            userId: rating.user_id,
            name: rating.profiles?.full_name || 'Anonym',
            taste: rating.taste,
            mouthfeel: rating.mouthfeel,
            overall: rating.overall,
            total: rating.taste + rating.mouthfeel + rating.overall,
            comment: rating.comment?.slice(0, 300),
        })),
    };
}

export function commentaryAwards(stats: FunStats) {
    return {
        tasteMaster: { title: 'Smaksdommeren', winner: stats.tasteMaster },
        mouthfeelMaster: { title: 'Munnfølelsesentusiast', winner: stats.mouthfeelMaster },
        mostConsistent: { title: 'Jevneste dommer', winner: stats.mostConsistent },
    };
}

export function commentaryProfiles(
    profiles: Pick<RoastProfile, 'user_id' | 'boundaries' | 'answers'>[],
    followups: Pick<ProfileFollowup, 'user_id' | 'question' | 'answer'>[],
) {
    return profiles.map(profile => ({
        userId: profile.user_id,
        answers: parseAnswers(profile.answers),
        boundaries: profile.boundaries,
        followups: followups.filter(followup => followup.user_id === profile.user_id && followup.answer.trim())
            .map(({ question, answer }) => ({ question, answer })),
    }));
}
