import santaImage from '../assets/santa.png';
import type { useCommentaryPlayback } from '../hooks/useCommentaryPlayback';
import type { Commentary } from '../services/aiService';

export type CommentaryPlayback = Pick<ReturnType<typeof useCommentaryPlayback>, 'statuses' | 'toggle'>;

const showCommentText = import.meta.env.VITE_SANTA_TEXT_ENABLED !== '0';

export default function SantaComment({ comment, playback }: { comment?: Commentary; playback: CommentaryPlayback }) {
    if (!comment) return null;

    const status = comment.id ? playback.statuses[comment.id] : undefined;
    const label = status === 'playing' ? 'Sett på pause' : status === 'paused' ? 'Fortsett avspilling' :
        status === 'loading' ? 'Gjør klar nissens tale' : status === 'error' ? 'Prøv lyden igjen' : 'Spill av nissens kommentar';
    const portrait = <img src={santaImage} alt="Nissen" className="size-14 shrink-0 rounded-full object-contain" />;

    return (
        <div className="mt-2">
            <div className="flex items-start gap-2">
                {comment.id ? (
                    <button type="button" aria-label={label} title={label} disabled={status === 'loading'} onClick={event => {
                        event.stopPropagation();
                        playback.toggle(comment);
                    }} className={`block shrink-0 rounded-full ring-2 hover:ring-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 ${status === 'loading' || status === 'playing' ? 'ring-amber-300' : 'ring-amber-400/30'}`}>
                        {portrait}
                    </button>
                ) : portrait}
                {showCommentText && (
                    <p className="min-w-0 break-words text-sm text-slate-100" role="status">
                        {comment.text.replace(/\[[a-z][a-z, -]*\]\s*/gi, '').trim()}
                    </p>
                )}
            </div>
            {status === 'error' && <p role="status" className="mt-1 text-xs text-red-300">Kunne ikke spille av kommentaren.</p>}
        </div>
    );
}
