import { useState, useEffect, useRef } from 'react';
import { generateBeerCommentaryAudio, generateFunFactCommentaryAudio } from '../services/openaiService';
import type { BeerScore } from '../types';

interface Props { sessionId: string; beerScores: BeerScore[]; participantIds: string[]; enabled: boolean }
export function useLiveCommentator({ sessionId, beerScores, participantIds, enabled }: Props) {
    const [liveMode, setLiveMode] = useState(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const [error, setError] = useState('');
    const [playingAward, setPlayingAward] = useState<string | null>(null);
    const audioRef = useRef<HTMLAudioElement>(null);
    const handled = useRef(new Set<string>());
    const processing = useRef(false);
    const objectUrl = useRef<string | null>(null);
    const generation = useRef(0);
    const settlePlayback = useRef<(() => void) | null>(null);
    const finish = () => {
        processing.current = false;
        setIsPlaying(false); setPlayingAward(null);
        if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = null;
    };
    useEffect(() => {
        // Each mounted session has its own queue; discard late audio after navigation.
        const lifecycle = generation;
        const audio = audioRef.current;
        return () => {
            lifecycle.current++;
            audio?.pause();
            settlePlayback.current?.();
            if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
        };
    }, []);
    const play = async (makeAudio: () => Promise<ArrayBuffer>) => {
        const current = generation.current;
        processing.current = true; setIsPlaying(true); setError('');
        try {
            const bytes = await makeAudio();
            if (current !== generation.current) return;
            const audio = audioRef.current;
            if (!audio) throw new Error('Lydspilleren er utilgjengelig.');
            objectUrl.current = URL.createObjectURL(new Blob([bytes], { type: import.meta.env.DEV ? 'audio/wav' : 'audio/mpeg' }));
            audio.src = objectUrl.current;
            await new Promise<void>((resolve, reject) => {
                settlePlayback.current = resolve;
                audio.onended = () => { finish(); resolve(); };
                audio.onerror = () => reject(new Error('Kunne ikke spille av lyden. Prøv igjen.'));
                void audio.play().catch(reject);
            });
        } catch (err) {
            if (current !== generation.current) return;
            setError(err instanceof Error ? err.message : 'Kunne ikke spille nissens kommentar.');
            setLiveMode(false); finish(); throw err;
        }
    };
    useEffect(() => {
        if (!enabled || !liveMode || isPlaying || processing.current || !participantIds.length) return;
        const next = beerScores.find(score => participantIds.every(id => score.ratings.some(r => r.user_id === id)) && !handled.current.has(`${sessionId}:${score.beer.id}`));
        if (!next) return;
        const key = `${sessionId}:${next.beer.id}`;
        handled.current.add(key);
        // Playback starts in response to live mode or new completed assessments.
        void play(() => generateBeerCommentaryAudio(sessionId, next.beer.id)).catch(() => handled.current.delete(key));
    // play only closes over refs and setters; the queue is driven by these inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessionId, beerScores, participantIds, enabled, liveMode, isPlaying]);
    const playAward = async (award: string) => {
        if (!enabled || processing.current) return;
        setPlayingAward(award);
        await play(() => generateFunFactCommentaryAudio(sessionId, award)).catch(() => undefined);
    };
    return { liveMode, isPlaying, audioRef, error, playingAward, playAward,
        toggleLiveMode: () => { setError(''); setLiveMode(value => !value); } };
}
