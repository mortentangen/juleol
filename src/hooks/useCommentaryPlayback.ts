import { useCallback, useEffect, useRef, useState } from 'react';
import santaBells from '../assets/santa-bells.wav';
import { requestCommentaryAudio } from '../services/aiService';
import type { Commentary } from '../services/aiService';

type Clip = Commentary & { id: string };
export type PlaybackStatus = 'loading' | 'playing' | 'paused' | 'ready' | 'finished' | 'error';

async function playSantaBells(audio: HTMLAudioElement, signal: AbortSignal) {
    const listeners = new AbortController();
    const listenerSignal = AbortSignal.any([signal, listeners.signal]);
    try {
        await new Promise<void>((resolve, reject) => {
            audio.addEventListener('ended', () => resolve(), { signal: listenerSignal });
            audio.addEventListener('error', () => resolve(), { signal: listenerSignal });
            signal.addEventListener('abort', () => resolve(), { signal: listenerSignal });
            audio.src = santaBells;
            void audio.play().catch((error: unknown) => {
                if (error instanceof DOMException && error.name === 'NotAllowedError') reject(error);
                else resolve();
            });
        });
    } finally {
        listeners.abort();
    }
}

export function useCommentaryPlayback(sessionId: string) {
    const [queue, setQueue] = useState<Clip[]>([]);
    const [statuses, setStatuses] = useState<Record<string, PlaybackStatus>>({});
    const urls = useRef(new Map<string, string>());
    const active = useRef<{ id: string; audio: HTMLAudioElement; controller: AbortController } | null>(null);
    const setStatus = useCallback((id: string, status: PlaybackStatus) => {
        setStatuses(previous => ({ ...previous, [id]: status }));
    }, []);

    const releasePlayer = useCallback(() => {
        const player = active.current;
        if (!player) return;
        active.current = null;
        player.controller.abort();
        player.audio.pause();
        player.audio.removeAttribute('src');
        player.audio.load();
    }, []);

    useEffect(() => {
        const clipUrls = urls.current;
        return () => {
            releasePlayer();
            for (const url of clipUrls.values()) URL.revokeObjectURL(url);
            clipUrls.clear();
        };
    }, [releasePlayer]);

    const playbackFailed = useCallback((id: string, signal: AbortSignal) => {
        if (signal.aborted) return;
        releasePlayer();
        const url = urls.current.get(id);
        if (url) URL.revokeObjectURL(url);
        urls.current.delete(id);
        setStatus(id, 'error');
    }, [releasePlayer, setStatus]);

    const play = useCallback(async (clip: Clip) => {
        let player = active.current;
        if (player?.id === clip.id && !player.audio.paused && !player.audio.ended) return;
        if (player?.id !== clip.id) {
            if (player && !player.audio.ended) setStatus(player.id, 'ready');
            releasePlayer();
            const audio = new Audio();
            const controller = new AbortController();
            const { signal } = controller;
            const isSpeech = () => audio.src === urls.current.get(clip.id);
            audio.addEventListener('ended', () => {
                if (isSpeech() && audio.ended) setStatus(clip.id, 'finished');
            }, { signal });
            audio.addEventListener('pause', () => {
                if (isSpeech() && audio.paused && !audio.ended) setStatus(clip.id, 'paused');
            }, { signal });
            audio.addEventListener('error', () => {
                if (isSpeech()) playbackFailed(clip.id, signal);
            }, { signal });
            player = { id: clip.id, audio, controller };
            active.current = player;
        }
        const { audio, controller } = player;
        setStatus(clip.id, 'loading');
        try {
            let url = urls.current.get(clip.id);
            if (!url) {
                const blob = await requestCommentaryAudio(sessionId, clip.id, clip.text, controller.signal);
                if (controller.signal.aborted) return;
                url = URL.createObjectURL(blob);
                urls.current.set(clip.id, url);
            }
            if (audio.src !== url || audio.ended) {
                await playSantaBells(audio, controller.signal);
                if (controller.signal.aborted) return;
                audio.setAttribute('src', url);
            }
            await audio.play();
            if (!controller.signal.aborted) setStatus(clip.id, 'playing');
        } catch (error) {
            if (controller.signal.aborted) return;
            if (error instanceof DOMException && error.name === 'NotAllowedError') {
                setStatus(clip.id, 'ready');
            } else {
                playbackFailed(clip.id, controller.signal);
            }
        }
    }, [playbackFailed, releasePlayer, sessionId, setStatus]);

    const occupied = Object.values(statuses).some(status => status === 'loading' || status === 'playing' || status === 'paused');
    useEffect(() => {
        const [next] = queue;
        if (occupied || !next) return;
        const timer = window.setTimeout(() => {
            setQueue(previous => previous.filter(clip => clip.id !== next.id));
            void play(next);
        }, 0);
        return () => window.clearTimeout(timer);
    }, [occupied, play, queue]);

    return {
        statuses,
        enqueue: useCallback(({ id, text }: Commentary) => {
            if (id) setQueue(previous => previous.some(clip => clip.id === id) ? previous : [...previous, { id, text }]);
        }, []),
        discard: useCallback((id: string | null) => {
            if (!id) return;
            if (active.current?.id === id) releasePlayer();
            const url = urls.current.get(id);
            if (url) URL.revokeObjectURL(url);
            urls.current.delete(id);
            setQueue(previous => previous.filter(clip => clip.id !== id));
            setStatuses(previous => {
                const next = { ...previous };
                delete next[id];
                return next;
            });
        }, [releasePlayer]),
        toggle: ({ id, text }: Commentary) => {
            if (!id) return;
            setQueue(previous => previous.filter(clip => clip.id !== id));
            const player = active.current;
            if (player?.id === id && statuses[id] === 'playing') {
                player.audio.pause();
                setStatus(id, 'paused');
            } else {
                void play({ id, text });
            }
        },
    };
}
