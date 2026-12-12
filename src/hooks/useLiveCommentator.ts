import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { requestCommentary } from '../services/aiService';
import type { Commentary } from '../services/aiService';
import type { BeerScore } from '../types';
import { useCommentaryPlayback } from './useCommentaryPlayback';

interface Props { sessionId: string; beerScores: BeerScore[] | null; participantIds: string[]; enabled: boolean }
type CommentaryTarget = Parameters<typeof requestCommentary>[1];

export function useLiveCommentator({ sessionId, beerScores, participantIds, enabled }: Props) {
    const [liveMode, setLiveMode] = useState(false);
    const [comments, setComments] = useState<Record<string, Commentary>>({});
    const [pending, setPending] = useState(false);
    const [errors, setErrors] = useState<Record<string, string | undefined>>({});
    const processing = useRef(false);
    const ratedOnPageLoad = useRef<ReadonlySet<string> | null>(null);
    const playback = useCommentaryPlayback(sessionId);
    const { discard, enqueue } = playback;
    const fullyRatedBeerIds = useMemo(() => new Set(beerScores && participantIds.length ? beerScores
        .filter(score => participantIds.every(id => score.ratings.some(rating => rating.user_id === id)))
        .map(score => score.beer.id) : []), [beerScores, participantIds]);

    const loadComment = useCallback(async (target: CommentaryTarget, previousComment?: Commentary, regenerate = Boolean(previousComment)) => {
        if (!enabled || processing.current) return;
        processing.current = true;
        setPending(true);
        const key = target.kind === 'beer' ? target.beerId : target.award;
        try {
            const regenerationId = regenerate ? crypto.randomUUID() : undefined;
            const comment = await requestCommentary(sessionId, target, regenerationId);
            if (previousComment) discard(previousComment.id);
            setComments(previous => ({ ...previous, [key]: comment }));
            setErrors(previous => previous[key] ? { ...previous, [key]: undefined } : previous);
            enqueue(comment);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Kunne ikke hente nissens kommentar.';
            setErrors(previous => ({ ...previous, [key]: message }));
            if (target.kind === 'beer') setLiveMode(false);
        } finally {
            processing.current = false;
            setPending(false);
        }
    }, [discard, enabled, enqueue, sessionId]);

    useEffect(() => {
        if (!beerScores || !participantIds.length) return;
        const alreadyRated = ratedOnPageLoad.current ??= fullyRatedBeerIds;
        if (!enabled || !liveMode || pending) return;
        const next = [...fullyRatedBeerIds].find(id => !alreadyRated.has(id) && !comments[id] && !errors[id]);
        if (!next) return;
        const queued = window.setTimeout(() => void loadComment({ kind: 'beer', beerId: next }), 0);
        return () => window.clearTimeout(queued);
    }, [beerScores, comments, enabled, errors, fullyRatedBeerIds, liveMode, loadComment, participantIds.length, pending]);

    return {
        liveMode,
        fullyRatedBeerIds,
        comments,
        playback,
        pending,
        errors,
        retryBeer: (beerId: string) => loadComment({ kind: 'beer', beerId }, comments[beerId]),
        regenerateBeer: (beerId: string) => loadComment({ kind: 'beer', beerId }, comments[beerId], true),
        showAward: (award: string) => loadComment({ kind: 'award', award }),
        toggleLiveMode: () => setLiveMode(value => !value),
    };
}
