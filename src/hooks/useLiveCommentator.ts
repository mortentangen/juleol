import { useCallback, useEffect, useRef, useState } from 'react';
import { requestCommentary } from '../services/aiService';
import type { Commentary } from '../services/aiService';
import type { BeerScore } from '../types';
import { useCommentaryPlayback } from './useCommentaryPlayback';

interface Props { sessionId: string; beerScores: BeerScore[]; participantIds: string[]; enabled: boolean }
type CommentaryTarget = Parameters<typeof requestCommentary>[1];

export function useLiveCommentator({ sessionId, beerScores, participantIds, enabled }: Props) {
    const [liveMode, setLiveMode] = useState(false);
    const [comments, setComments] = useState<Record<string, Commentary>>({});
    const [pending, setPending] = useState(false);
    const [errors, setErrors] = useState<Record<string, string | undefined>>({});
    const processing = useRef(false);
    const playback = useCommentaryPlayback(sessionId);
    const { discard, enqueue } = playback;

    const loadComment = useCallback(async (target: CommentaryTarget, previousComment?: Commentary) => {
        if (!enabled || processing.current) return;
        processing.current = true;
        setPending(true);
        const key = target.kind === 'beer' ? target.beerId : target.award;
        try {
            const regenerationId = previousComment ? crypto.randomUUID() : undefined;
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
        if (!enabled || !liveMode || pending || !participantIds.length) return;
        const next = beerScores.find(score => !comments[score.beer.id] && !errors[score.beer.id] &&
            participantIds.every(id => score.ratings.some(r => r.user_id === id)));
        if (!next) return;
        const queued = window.setTimeout(() => void loadComment({ kind: 'beer', beerId: next.beer.id }), 0);
        return () => window.clearTimeout(queued);
    }, [beerScores, comments, enabled, errors, liveMode, loadComment, participantIds, pending]);

    return {
        liveMode,
        comments,
        playback,
        pending,
        errors,
        retryBeer: (beerId: string) => loadComment({ kind: 'beer', beerId }, comments[beerId]),
        showAward: (award: string) => loadComment({ kind: 'award', award }),
        toggleLiveMode: () => setLiveMode(value => !value),
    };
}
