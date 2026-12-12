import santaImage from '../assets/santa.png';
import type { useCommentaryPlayback } from '../hooks/useCommentaryPlayback';
import type { Commentary } from '../services/aiService';

export type CommentaryPlayback = Pick<ReturnType<typeof useCommentaryPlayback>, 'statuses' | 'toggle'>;

export default function SantaComment({ comment, playback }: { comment?: Commentary; playback: CommentaryPlayback }) {
    const status = comment?.id ? playback.statuses[comment.id] : undefined;
    const label = status === 'playing' ? 'Sett på pause' : status === 'paused' ? 'Fortsett avspilling' :
        status === 'loading' ? 'Laster lyd …' : status === 'error' ? 'Prøv lyden igjen' : 'Spill av kommentaren';
    return (
        <div className={comment ? 'mt-2 flex items-start gap-2 rounded-md border border-amber-400/25 bg-amber-400/10 p-2.5' : undefined}>
            {comment && <img src={santaImage} alt="" className="h-8 w-8 shrink-0 rounded-full object-contain" />}
            <div className="min-w-0">
                <div aria-live="polite" aria-atomic="true">
                    {comment && <>
                        <p className="text-xs font-semibold text-amber-300">Nissens kommentar</p>
                        <p className="mt-0.5 break-words text-sm text-slate-100">{comment.text.replace(/\[[a-z][a-z -]*\]\s*/gi, '').trim()}</p>
                    </>}
                </div>
                {comment?.id && (
                    <button type="button" disabled={status === 'loading'} onClick={event => {
                        event.stopPropagation();
                        playback.toggle(comment);
                    }} className="mt-1 min-h-11 rounded border border-amber-400/30 px-2 text-sm text-amber-200 hover:bg-amber-400/15 focus-visible:outline-2 focus-visible:outline-amber-400 disabled:opacity-50">
                        {label}
                    </button>
                )}
                {status === 'error' && <p role="status" className="mt-1 text-xs text-red-300">Kunne ikke spille av kommentaren.</p>}
            </div>
        </div>
    );
}
