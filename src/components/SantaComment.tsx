import santaImage from '../assets/santa.png';

export default function SantaComment({ text }: { text?: string }) {
    return (
        <div aria-live="polite" aria-atomic="true">
            {text && (
                <div className="mt-2 flex items-start gap-2 rounded-md border border-amber-400/25 bg-amber-400/10 p-2.5">
                    <img src={santaImage} alt="" className="h-8 w-8 shrink-0 rounded-full object-contain" />
                    <div className="min-w-0">
                        <p className="text-xs font-semibold text-amber-300">Nissens kommentar</p>
                        <p className="mt-0.5 break-words text-sm text-slate-100">{text}</p>
                    </div>
                </div>
            )}
        </div>
    );
}
