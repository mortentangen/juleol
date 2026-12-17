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
        ratings: score.ratings
            .slice()
            .sort((a, b) => a.user_id.localeCompare(b.user_id))
            .map(rating => ({
                userId: rating.user_id,
                name: rating.profiles?.full_name || 'Anonym',
                taste: rating.taste,
                mouthfeel: rating.mouthfeel,
                overall: rating.overall,
                total: total(rating),
                comment: rating.comment?.trim().slice(0, 300),
            })),
    };
}

const total = (rating: BeerScore['ratings'][number]) => rating.taste + rating.mouthfeel + rating.overall;
const round = (value: number) => Math.round(value * 100) / 100;
const lastRatingTime = (score: BeerScore) => Math.max(...score.ratings.map(rating => Date.parse(rating.created_at)));

export function commentaryHistory(
    scores: BeerScore[],
    participantIds: readonly string[],
    targetIds: readonly string[],
    bringers: ReadonlyMap<string, string>,
    currentBeer?: BeerScore,
) {
    const cutoff = currentBeer ? lastRatingTime(currentBeer) : null;
    const earlierBeers = scores
        .filter(score => score.beer.id !== currentBeer?.beer.id &&
            participantIds.every(id => score.ratings.some(rating => rating.user_id === id)) &&
            (cutoff === null || lastRatingTime(score) < cutoff))
        .sort((a, b) => a.beer.id.localeCompare(b.beer.id));

    return [...targetIds].sort().flatMap(userId => {
        const previousRatings = earlierBeers.flatMap(score => {
            const rating = score.ratings.find(rating => rating.user_id === userId);
            if (!rating) return [];
            const others = score.ratings.filter(other => other.user_id !== userId);
            const othersAvg = others.length ? others.reduce((sum, other) => sum + total(other), 0) / others.length : null;
            const points = total(rating);
            return [{
                beer: score.beer.name, rating, total: points, othersAvg,
                vsOthers: othersAvg === null ? null : points - othersAvg,
                bringer: bringers.get(score.beer.id),
            }];
        });
        if (!previousRatings.length) return [];

        const summarize = (ratings: typeof previousRatings) => {
            if (!ratings.length) return null;
            const comparisons = ratings.flatMap(row => row.vsOthers === null ? [] : [row.vsOthers]);
            return {
                count: ratings.length,
                avgTotal: round(ratings.reduce((sum, row) => sum + row.total, 0) / ratings.length),
                avgVsOthers: comparisons.length ? round(comparisons.reduce((sum, value) => sum + value, 0) / comparisons.length) : null,
            };
        };
        let biggestGap = null;
        for (const row of previousRatings) {
            if (row.vsOthers === null || row.othersAvg === null || row.vsOthers === 0) continue;
            if (!biggestGap || Math.abs(row.vsOthers) > Math.abs(biggestGap.vsOthers)) {
                biggestGap = { beer: row.beer, total: row.total, othersAvg: row.othersAvg, vsOthers: row.vsOthers };
            }
        }
        return [{
            userId,
            allBeers: summarize(previousRatings),
            avgTaste: round(previousRatings.reduce((sum, row) => sum + row.rating.taste, 0) / previousRatings.length),
            avgMouthfeel: round(previousRatings.reduce((sum, row) => sum + row.rating.mouthfeel, 0) / previousRatings.length),
            avgOverall: round(previousRatings.reduce((sum, row) => sum + row.rating.overall, 0) / previousRatings.length),
            ownBeers: summarize(previousRatings.filter(row => row.bringer === userId)),
            othersBeers: summarize(previousRatings.filter(row => row.bringer && row.bringer !== userId)),
            biggestGap: biggestGap && {
                ...biggestGap, othersAvg: round(biggestGap.othersAvg), vsOthers: round(biggestGap.vsOthers),
            },
        }];
    });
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
