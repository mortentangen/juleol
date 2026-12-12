import { useEffect, useState, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Calendar, Users, Plus, Trophy, ListOrdered } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import type { Session, Beer } from '../types';
import BeerCard from '../components/BeerCard';
import AddBeerModal from '../components/AddBeerModal';
import RateBeerModal from '../components/RateBeerModal';
import ConfirmDialog from '../components/ConfirmDialog';
import ReorderModal from '../components/ReorderModal';
import { motion } from 'framer-motion';

type BeerBringerDetails = {
    sessionId: string;
    participants: { user_id: string; profiles: { full_name: string | null } | null }[];
    byBeer: Record<string, string>;
};

export default function SessionDetails() {
    const { id } = useParams<{ id: string }>();
    const { user, organizer } = useAuth();
    const navigate = useNavigate();
    const [session, setSession] = useState<Session | null>(null);
    const [beers, setBeers] = useState<Beer[]>([]);
    const [loading, setLoading] = useState(true);
    const [isAddBeerModalOpen, setIsAddBeerModalOpen] = useState(false);
    const isHost = !!user && session?.host_id === user.id;
    const [beerBringerDetails, setBeerBringerDetails] = useState<BeerBringerDetails | null>(null);
    const [savingBringerBeer, setSavingBringerBeer] = useState<string | null>(null);
    const [bringerError, setBringerError] = useState('');

    // Rating Modal State
    const [isRateModalOpen, setIsRateModalOpen] = useState(false);
    const [selectedBeer, setSelectedBeer] = useState<Beer | null>(null);
    const [ratingUpdateTrigger, setRatingUpdateTrigger] = useState(0);

    // Delete Confirmation State
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [beerToDelete, setBeerToDelete] = useState<string | null>(null);
    const [selectedContributorId, setSelectedContributorId] = useState<string | null>(null);
    const [isReorderModalOpen, setIsReorderModalOpen] = useState(false);

    const fetchSessionData = useCallback(async () => {
        if (!id) return;
        try {
            // Fetch session details
            const { data: sessionData, error: sessionError } = await supabase
                .from('sessions')
                .select('*')
                .eq('id', id)
                .single();

            if (sessionError) throw sessionError;
            const code = organizer ? await supabase.rpc('tasting_code', { target: id }) : null;
            setSession({ ...sessionData, join_code: sessionData.is_active ? code?.data : null });
            if (!sessionData.is_active) {
                setIsAddBeerModalOpen(false);
                setIsRateModalOpen(false);
                setIsReorderModalOpen(false);
            }

            // Fetch beers in this session
            const { data: beersData, error: beersError } = await supabase
                .from('session_beers')
                .select(`
          beer_id,
          added_by,
          beers (*),
          profiles:added_by (
            full_name,
            avatar_url
          )
        `)
                .eq('session_id', id)
                .order('sorting_order', { ascending: true });

            if (beersError) throw beersError;

            // Transform data to match Beer interface
            // @ts-expect-error - Supabase types are a bit tricky with joins
            const formattedBeers = beersData.map((item) => ({
                ...item.beers,
                addedBy: item.profiles,
                addedByUserId: item.added_by
            })) as (Beer & { addedByUserId: string })[];
            setBeers(formattedBeers);

            if (sessionData.host_id === user?.id) {
                const [participants, bringers] = await Promise.all([
                    supabase.from('session_participants').select('user_id, profiles (full_name)').eq('session_id', id),
                    supabase.from('session_beer_bringers').select('beer_id, user_id').eq('session_id', id),
                ]);
                if (participants.error || bringers.error) {
                    setBeerBringerDetails(null);
                    setBringerError('Kunne ikke hente hvem som tok med ølene.');
                } else {
                    setBeerBringerDetails({
                        sessionId: id,
                        participants: participants.data as unknown as BeerBringerDetails['participants'],
                        byBeer: Object.fromEntries(bringers.data.map(row => [row.beer_id, row.user_id])),
                    });
                    setBringerError('');
                }
            }
        } catch (error) {
            console.error('Error fetching session data:', error);
        } finally {
            setLoading(false);
        }
    }, [id, user, organizer]);

    useEffect(() => {
        // State updates occur after the asynchronous request completes.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        fetchSessionData();
        window.addEventListener('focus', fetchSessionData);
        return () => window.removeEventListener('focus', fetchSessionData);
    }, [fetchSessionData]);

    const handleRateClick = (beer: Beer) => {
        setSelectedBeer(beer);
        setIsRateModalOpen(true);
    };

    const saveBeerBringer = async (beerId: string, userId: string) => {
        if (!id || !isHost || savingBringerBeer) return;
        setSavingBringerBeer(beerId);
        setBringerError('');
        try {
            const table = supabase.from('session_beer_bringers');
            const { error } = userId
                ? await table.upsert({ session_id: id, beer_id: beerId, user_id: userId }, { onConflict: 'session_id,beer_id' })
                : await table.delete().eq('session_id', id).eq('beer_id', beerId);
            if (error) throw error;
            setBeerBringerDetails(current => current?.sessionId === id
                ? { ...current, byBeer: { ...current.byBeer, [beerId]: userId } }
                : current);
        } catch {
            setBringerError('Kunne ikke lagre «Tatt med av». Prøv igjen.');
        } finally {
            setSavingBringerBeer(null);
        }
    };

    const handleDeleteBeer = (beerId: string) => {
        setBeerToDelete(beerId);
        setIsDeleteDialogOpen(true);
    };

    const confirmDeleteBeer = async () => {
        if (!beerToDelete) return;

        try {
            // Delete from session_beers
            const { error } = await supabase
                .from('session_beers')
                .delete()
                .eq('session_id', id)
                .eq('beer_id', beerToDelete);

            if (error) throw error;

            // Refresh the beer list
            fetchSessionData();
        } catch (error) {
            console.error('Error deleting beer:', error);
            alert('Kunne ikke slette øl. Vennligst prøv igjen.');
        } finally {
            setBeerToDelete(null);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-amber-500"></div>
            </div>
        );
    }

    if (!session) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center text-white">
                <h2 className="text-2xl font-bold mb-4">Ølsmaking ikke funnet</h2>
                <Link to="/" className="text-amber-500 hover:text-amber-400 flex items-center">
                    <ArrowLeft className="w-5 h-5 mr-2" />
                    Tilbake til oversikten
                </Link>
            </div>
        );
    }

    return (
        <div className="min-h-screen">
            <header className="glass sticky top-0 z-40 border-b border-white/5">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
                    <Link to="/" className="text-slate-300 hover:text-white flex items-center mb-4 transition-colors w-fit">
                        <ArrowLeft className="w-5 h-5 mr-2" />
                        Tilbake til oversikten
                    </Link>
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <h1 className="text-2xl font-bold text-white mb-1 tracking-tight">{session.name}</h1>
                            <div className="flex items-center space-x-4 text-xs text-slate-400">
                                <div className="flex items-center">
                                    <Calendar className="w-4 h-4 mr-1.5 text-amber-500/70" />
                                    {new Date(session.date).toLocaleDateString()}
                                </div>
                                <div className="flex items-center">
                                    <Users className="w-4 h-4 mr-1.5 text-amber-500/70" />
                                    {session.join_code && <>Kode: <span className="font-mono ml-1.5 text-amber-500 bg-amber-500/10 px-1.5 py-0.5 rounded">{session.join_code}</span></>}{!session.is_active && "Avsluttet"}
                                </div>
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-2 sm:gap-3">
                            {organizer && session.is_active && <button onClick={async () => {
                                if (!window.confirm('Avslutte smakingen og låse vurderingene?')) return;
                                const { error } = await supabase.rpc('close_tasting', { target: id });
                                if (error) window.alert('Kunne ikke avslutte smakingen.');
                                else await fetchSessionData();
                            }}>Avslutt smaking</button>}
                            <motion.button
                                whileHover={{ scale: 1.05 }}
                                whileTap={{ scale: 0.95 }}
                                onClick={() => navigate(`/session/${id}/leaderboard`)}
                                className="flex items-center px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-medium transition-colors border border-white/10 shadow-lg"
                            >
                                <Trophy className="w-5 h-5 mr-2 text-yellow-500" />
                                Resultatliste
                            </motion.button>

                            <motion.button
                                whileHover={{ scale: 1.05 }}
                                whileTap={{ scale: 0.95 }}
                                disabled={!session.is_active}
                                onClick={() => setIsReorderModalOpen(true)}
                                className="flex items-center px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-medium transition-colors border border-white/10 shadow-lg"
                            >
                                <ListOrdered className="w-5 h-5 mr-2 text-amber-500" />
                                Rekkefølge
                            </motion.button>
                            <motion.button
                                whileHover={{ scale: 1.05 }}
                                whileTap={{ scale: 0.95 }}
                                disabled={!session.is_active}
                                onClick={() => setIsAddBeerModalOpen(true)}
                                className="flex items-center px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white rounded-lg font-medium shadow-lg shadow-amber-500/20 transition-all"
                            >
                                <Plus className="w-5 h-5 mr-2" />
                                Legg til øl
                            </motion.button>
                        </div>
                    </div>

                    <Link to={`/profile?session=${id}`} className="block mt-4 p-3 rounded-lg border border-amber-500/30 text-amber-300 hover:bg-slate-800">Min nisseprofil → <span className="text-sm text-slate-300">Gi nissen litt materiale. Alle spørsmål er valgfrie.</span></Link>
                    {/* Contributor Filters */}
                    <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                        <button
                            onClick={() => setSelectedContributorId(null)}
                            className={`flex-shrink-0 px-3 py-1.5 rounded-full border text-xs font-medium transition-all ${selectedContributorId === null
                                ? 'bg-amber-500 border-amber-500 text-slate-900 shadow-lg shadow-amber-500/20'
                                : 'bg-slate-900/50 border-white/10 text-slate-400 hover:text-white'
                                }`}
                        >
                            Alle øl
                        </button>

                        <button
                            onClick={() => setSelectedContributorId(user?.id || null)}
                            className={`flex-shrink-0 px-3 py-1.5 rounded-full border text-xs font-medium transition-all ${selectedContributorId === user?.id
                                ? 'bg-amber-500 border-amber-500 text-slate-900 shadow-lg shadow-amber-500/20'
                                : 'bg-slate-900/50 border-white/10 text-slate-400 hover:text-white'
                                }`}
                        >
                            Mine øl
                        </button>

                        <div className="w-px h-4 bg-white/10 mx-1 flex-shrink-0" />

                        {(() => {
                            const contributors = Array.from(new Map(
                                beers
                                    .filter((b): b is typeof b & { addedByUserId: string } =>
                                        !!b.addedByUserId && b.addedByUserId !== user?.id
                                    )
                                    .map(b => [b.addedByUserId, b.addedBy?.full_name || 'Anonym'])
                            ).entries());

                            return contributors.map(([id, name]) => (
                                <button
                                    key={id}
                                    onClick={() => setSelectedContributorId(id === selectedContributorId ? null : id)}
                                    className={`flex-shrink-0 px-3 py-1.5 rounded-full border text-xs font-medium transition-all ${selectedContributorId === id
                                        ? 'bg-amber-500 border-amber-500 text-slate-900 shadow-lg shadow-amber-500/20'
                                        : 'bg-slate-900/50 border-white/10 text-slate-400 hover:text-white'
                                        }`}
                                >
                                    {name.split(' ')[0]}
                                </button>
                            ));
                        })()}
                    </div>
                </div>
            </header>

            <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
                {isHost && bringerError && <p className="mb-4 text-sm text-red-300" role="alert">{bringerError}</p>}
                {(() => {
                    const filteredBeers = beers.filter(beer => {
                        if (selectedContributorId) {
                            return beer.addedByUserId === selectedContributorId;
                        }
                        return true;
                    });

                    if (beers.length === 0) {
                        return (
                            <motion.div
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="text-center py-16 glass rounded-2xl border-dashed border-2 border-slate-700"
                            >
                                <div className="bg-slate-800/50 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6">
                                    <Plus className="w-10 h-10 text-slate-500" />
                                </div>
                                <h3 className="text-xl font-bold text-white mb-2">Ingen øl lagt til ennå</h3>
                                <p className="text-slate-300 mb-8">Legg til noen øl for å starte smakingen!</p>
                                <button
                                    disabled={!session.is_active}
                                onClick={() => setIsAddBeerModalOpen(true)}
                                    className="inline-flex items-center px-6 py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl transition-colors font-medium border border-white/10"
                                >
                                    <Plus className="w-5 h-5 mr-2" />
                                    Legg til øl
                                </button>
                            </motion.div>
                        );
                    }

                    if (filteredBeers.length === 0) {
                        return (
                            <div className="text-center py-16">
                                <p className="text-slate-400 italic">Ingen øl matcher søket ditt.</p>
                            </div>
                        );
                    }

                    return (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                            {filteredBeers.map((beer, index) => (
                                <BeerCard
                                    key={beer.id}
                                    beer={beer}
                                    index={index}
                                    refreshTrigger={ratingUpdateTrigger}
                                    onRate={session.is_active ? () => handleRateClick(beer) : undefined}
                                    onDelete={session.is_active && isHost ? () => handleDeleteBeer(beer.id) : undefined}
                                >
                                    {isHost && beerBringerDetails?.sessionId === session.id && (
                                        <label className="mb-2 block text-xs text-slate-300" onClick={event => event.stopPropagation()}>
                                            Tatt med av
                                            <select
                                                aria-label={`Tatt med av – ${beer.name}`}
                                                className="mt-1 block w-full rounded-md border border-white/10 bg-slate-800 px-2 py-1.5 text-sm text-slate-100 disabled:opacity-60"
                                                value={beerBringerDetails.byBeer[beer.id] ?? ''}
                                                disabled={savingBringerBeer !== null}
                                                onChange={event => void saveBeerBringer(beer.id, event.target.value)}
                                            >
                                                <option value="">Ikke angitt</option>
                                                {beerBringerDetails.participants.map(participant => (
                                                    <option key={participant.user_id} value={participant.user_id}>
                                                        {participant.profiles?.full_name || 'Anonym'}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                    )}
                                </BeerCard>
                            ))}
                        </div>
                    );
                })()}
            </main>

            <AddBeerModal
                isOpen={isAddBeerModalOpen}
                onClose={() => setIsAddBeerModalOpen(false)}
                sessionId={session.id}
                onBeerAdded={fetchSessionData}
            />

            {selectedBeer && isRateModalOpen && (
                <RateBeerModal
                    isOpen={isRateModalOpen}
                    onClose={() => setIsRateModalOpen(false)}
                    beer={selectedBeer}
                    sessionId={session.id}
                    onRatingSubmitted={() => {
                        setRatingUpdateTrigger(prev => prev + 1);
                    }}
                />
            )}

            <ConfirmDialog
                isOpen={isDeleteDialogOpen}
                onClose={() => setIsDeleteDialogOpen(false)}
                onConfirm={confirmDeleteBeer}
                title="Slett øl"
                message="Er du sikker på at du vil fjerne denne fra ølsmakingen? Denne handlingen kan ikke angres."
                confirmText="Slett"
                cancelText="Avbryt"
                variant="danger"
            />

            {isReorderModalOpen && <ReorderModal
                isOpen={isReorderModalOpen}
                onClose={() => setIsReorderModalOpen(false)}
                sessionId={session.id}
                beers={beers}
                isHost={isHost}
                onReordered={fetchSessionData}
            />}
        </div>
    );
}
