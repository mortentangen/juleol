import santaImage from '../assets/santa.png';
import type { useCommentaryPlayback } from '../hooks/useCommentaryPlayback';
import type { Commentary } from '../services/aiService';
import { visibleCommentary } from '../../shared/commentaryText';

export type CommentaryPlayback = Pick<ReturnType<typeof useCommentaryPlayback>, 'statuses' | 'toggle'>;

const showCommentText = import.meta.env.VITE_SANTA_TEXT_ENABLED !== '0';

function RetryMessage({ message, onRetry, disabled }: { message: string; onRetry: () => void; disabled?: boolean }) {
    return (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <p role="alert" className="text-red-300">{message}</p>
            <button type="button" disabled={disabled} onClick={event => {
                event.stopPropagation();
                onRetry();
            }} className="rounded border border-white/20 px-2 py-1 text-slate-100 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-400 disabled:opacity-50">
                Prøv igjen
            </button>
        </div>
    );
}

interface Props {
    comment?: Commentary;
    playback: CommentaryPlayback;
    error?: string;
    onRetry: () => void;
    onRegenerate?: () => void;
    retryDisabled?: boolean;
}

export default function SantaComment({ comment, playback, error, onRetry, onRegenerate, retryDisabled }: Props) {
    const generationError = error && <RetryMessage message={error} onRetry={onRetry} disabled={retryDisabled} />;
    if (!comment && !onRegenerate) return generationError || null;

    const status = comment?.id ? playback.statuses[comment.id] : undefined;
    const playbackLabel = status === 'playing' ? 'Sett på pause' : status === 'paused' ? 'Fortsett avspilling' :
        status === 'loading' ? 'Gjør klar nissens tale' : status === 'error' ? 'Prøv lyden igjen' : 'Spill av nissens kommentar';
    const label = onRegenerate ? (comment ? 'Lag en ny nissekommentar for ølet' : 'Lag en nissekommentar for ølet') : playbackLabel;
    const portrait = <img src={santaImage} alt="Nissen" className="size-14 shrink-0 rounded-full object-contain" />;

    return (
        <div className="mt-2">
            <div className="flex items-start gap-2">
                {comment?.id || onRegenerate ? (
                    <button type="button" aria-label={label} title={label} disabled={onRegenerate ? retryDisabled : status === 'loading'} onClick={event => {
                        event.stopPropagation();
                        if (onRegenerate) onRegenerate();
                        else if (comment) playback.toggle(comment);
                    }} className={`block shrink-0 rounded-full ring-2 hover:ring-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 disabled:opacity-50 ${status === 'loading' || status === 'playing' ? 'ring-amber-300' : 'ring-amber-400/30'}`}>
                        {portrait}
                    </button>
                ) : portrait}
                {comment && showCommentText && (!comment.id || status === 'finished') && (
                    <p className="min-w-0 break-words text-sm text-slate-100" role="status">
                        {visibleCommentary(comment.text)}
                    </p>
                )}
            </div>
            {comment && onRegenerate && (status === 'ready' || status === 'paused') && (
                <button type="button" onClick={event => {
                    event.stopPropagation();
                    playback.toggle(comment);
                }} className="mt-2 rounded border border-white/20 px-2 py-1 text-xs text-slate-100 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-400">
                    {playbackLabel}
                </button>
            )}
            {comment && status === 'error' && <RetryMessage message="Kunne ikke spille av kommentaren." onRetry={() => playback.toggle(comment)} />}
            {generationError}
        </div>
    );
}
