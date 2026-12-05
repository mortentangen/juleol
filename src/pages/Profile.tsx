import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { loadProfile, requestFollowup, saveProfile } from '../services/profileService';
import { emptyAnswers, MAX_ANSWER_LENGTH, PROFILE_QUESTIONS, type ProfileFollowup, type RoastProfile } from '../../shared/roastProfile';

export default function Profile() {
    const { user, organizer } = useAuth();
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const sessionId = params.get('session');
    const back = sessionId && /^[a-f0-9-]{36}$/i.test(sessionId) ? `/session/${sessionId}` : '/';
    const [profile, setProfile] = useState<RoastProfile | null>(null);
    const [followups, setFollowups] = useState<ProfileFollowup[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [reload, setReload] = useState(0);
    const formRef = useRef<HTMLFormElement>(null);
    const followupToFocus = useRef<number | null>(null);
    useEffect(() => {
        if (!busy && followupToFocus.current !== null) {
            const field = formRef.current?.querySelector<HTMLTextAreaElement>(`#followup-${followupToFocus.current}`);
            field?.focus();
            followupToFocus.current = null;
        }
    }, [busy, followups]);
    useEffect(() => {
        let active = true;
        if (!user) return;
        loadProfile(user.id).then(data => {
            if (active) { setProfile(data.profile); setFollowups(data.followups); setError(''); }
        }).catch(() => { if (active) setError('Kunne ikke hente profilen. Prøv igjen.'); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [user, reload]);
    const persist = async (clear = false) => {
        if (!profile) return;
        setBusy(true); setError(''); setNotice('');
        const next = clear ? { ...profile, answers: emptyAnswers(), boundaries: '' } : profile;
        const nextFollowups = clear ? followups.map(f => ({ ...f, answer: '' })) : followups;
        try {
            await saveProfile(next, nextFollowups);
            if (!clear) {
                navigate(back, { replace: true });
                return;
            }
            setProfile(next); setFollowups(nextFollowups);
            setNotice('Alle svar og grenser er tømt. Nissen bruker ingen personlige svar i nye kommentarer.');
        } catch (err) { setError(err instanceof Error ? err.message : 'Kunne ikke lagre profilen.'); }
        finally { setBusy(false); }
    };
    const followup = async (replace?: ProfileFollowup) => {
        if (!profile) return;
        if (replace?.answer.trim() && !window.confirm('Lage et nytt spørsmål? Svaret på det gamle spørsmålet fjernes når det nye er klart.')) return;
        setBusy(true); setError(''); setNotice('');
        try {
            const added = await requestFollowup(profile.answers, followups, replace);
            followupToFocus.current = added.slot;
            setFollowups(previous => [...previous.filter(f => f.slot !== added.slot), added].sort((a, b) => a.slot - b.slot));
            if (replace) setNotice('Oppfølgingsspørsmålet er erstattet.');
        } catch (err) { setError(err instanceof Error ? err.message : 'Kunne ikke lage et spørsmål. Svarene dine står fortsatt i skjemaet.'); }
        finally { setBusy(false); }
    };
    const hasBaseAnswers = !!profile && Object.values(profile.answers).some(answer => answer.trim());
    const changed = () => setNotice('');
    return <main className="relative z-10 max-w-2xl mx-auto px-4 py-8 text-slate-100">
        <Link to={back} className="inline-flex items-center min-h-11 text-amber-300 hover:underline">← Tilbake {back === '/' ? 'til oversikten' : 'til smakingen'}</Link>
        <h1 className="text-3xl font-bold mt-4 mb-3">Min nisseprofil</h1>
        <p className="text-slate-300 mb-2">Gi nissen litt materiale til personlige, vennlige stikk. Alle spørsmål er valgfrie — korte svar holder.</p>
        <p className="text-slate-300 mb-6">Når du lagrer, kan svarene brukes i humor og leses opp foran gruppen i smakingene du deltar i. Profilen følger deg mellom smakinger. Bare du kan åpne svarene dine; de andre møter dem gjennom nissen.</p>
        {loading ? <p role="status">Laster profilen …</p> : !profile ? <div role="alert"><p>{error}</p><button onClick={() => { setLoading(true); setReload(n => n + 1); }} className="mt-3 min-h-11 px-4 rounded-lg bg-slate-700">Prøv igjen</button></div> :
            <form ref={formRef} onSubmit={event => { event.preventDefault(); void persist(); }} className="space-y-6">
                <fieldset disabled={busy} className="space-y-[22px] disabled:opacity-70">
                    {PROFILE_QUESTIONS.map(({ id, label }) => <div key={id}>
                        <label htmlFor={id} className="block font-medium mb-2">{label}</label>
                        <textarea id={id} rows={3} maxLength={MAX_ANSWER_LENGTH} value={profile.answers[id]} onChange={event => { changed(); setProfile({ ...profile, answers: { ...profile.answers, [id]: event.target.value } }); }} className="w-full rounded-xl bg-slate-800 border border-slate-500 px-3 py-3 focus:outline-none focus:ring-2 focus:ring-amber-400" />
                    </div>)}
                    <div className="rounded-xl border border-amber-500/40 p-4 bg-slate-900">
                        <label htmlFor="boundaries" className="block font-medium mb-2">Er det noe nissen skal holde seg unna?</label>
                        <textarea id="boundaries" rows={2} maxLength={MAX_ANSWER_LENGTH} value={profile.boundaries} onChange={event => { changed(); setProfile({ ...profile, boundaries: event.target.value }); }} aria-describedby="boundaries-help" className="w-full rounded-lg bg-slate-800 border border-slate-500 px-3 py-3 focus:outline-none focus:ring-2 focus:ring-amber-400" />
                        <p id="boundaries-help" className="text-sm text-slate-300 mt-2">Dette er grenser nissen skal respektere, aldri materiale til en vits.</p>
                    </div>
                    {followups.map(item => <div key={item.slot}>
                        <label htmlFor={`followup-${item.slot}`} className="block font-medium mb-2">{item.question}</label>
                        <textarea id={`followup-${item.slot}`} rows={3} maxLength={MAX_ANSWER_LENGTH} value={item.answer} onChange={event => { changed(); setFollowups(followups.map(f => f.slot === item.slot ? { ...f, answer: event.target.value } : f)); }} className="w-full rounded-xl bg-slate-800 border border-slate-500 px-3 py-3 focus:outline-none focus:ring-2 focus:ring-amber-400" />
                        <button type="button" onClick={() => void followup(item)} disabled={!hasBaseAnswers}
                            aria-label={`Lag nytt oppfølgingsspørsmål ${item.slot}`} aria-describedby="followup-help"
                            className="mt-1 min-h-11 rounded-lg border border-slate-500 px-3 text-sm text-slate-100 hover:bg-slate-700 disabled:opacity-50">
                            Lag nytt spørsmål
                        </button>
                    </div>)}
                    <div>
                        <button type="button" onClick={() => void followup()} disabled={followups.length >= 2 || !hasBaseAnswers} aria-describedby="followup-help" className="min-h-11 px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed">Få et oppfølgingsspørsmål ({followups.length}/2)</button>
                        <p id="followup-help" className="text-sm text-slate-300 mt-2">Nissen lager et spørsmål fra svarene dine.{!organizer && !import.meta.env.DEV && ' Bli med i en åpen smaking for å få oppfølgingsspørsmål.'} Nye spørsmål lagres med én gang. Når du erstatter et spørsmål, fjernes svaret på det gamle.{import.meta.env.DEV && ' I lokal utvikling brukes eksempelspørsmål.'}</p>
                    </div>
                </fieldset>
                <p role="status" aria-live="polite" className="text-emerald-300">{busy ? 'Jobber …' : notice}</p>
                {error && <p role="alert" className="text-red-300">{error}</p>}
                <div className="flex flex-wrap gap-3">
                    <button type="submit" disabled={busy} className="min-h-11 px-5 py-3 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl font-bold disabled:opacity-50">Lagre profil</button>
                    <Link to={back} className="min-h-11 px-4 py-3 rounded-xl bg-slate-700 hover:bg-slate-600">Hopp over / tilbake</Link>
                    <button type="button" disabled={busy} onClick={() => { if (window.confirm('Tømme alle lagrede svar og personlige grenser? Tidligere nissekommentarer endres ikke.')) void persist(true); }} className="min-h-11 px-3 py-3 text-slate-300 hover:text-white underline disabled:opacity-50">Tøm profilen</button>
                </div>
                <p className="text-sm text-slate-400">Endringer gjelder nye kommentarer etter lagring. Tidligere kommentarer endres ikke.</p>
            </form>}
    </main>;
}
