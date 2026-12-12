import { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { getDisplayName } from '../utils/displayName';
import { ArrowLeft, Trophy, TrendingUp, TrendingDown, Target, Star, Radio, MessageSquare, Volume2, Feather } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { motion, AnimatePresence } from 'framer-motion';
import { calculateLeaderboardStats } from '../services/leaderboardService';
import type { BeerScore, VoterStats, FunStats, RatingWithRelations, FilterCriteria } from '../types';
import SantaComment from '../components/SantaComment';
import type { CommentaryPlayback } from '../components/SantaComment';
import type { Commentary } from '../services/aiService';
import { useLiveCommentator } from '../hooks/useLiveCommentator';
import { useAuth } from '../context/AuthContext';

export default function Leaderboard() {
    const { id } = useParams<{ id: string }>();
    return <TastingLeaderboard key={id} id={id} />;
}

function TastingLeaderboard({ id }: { id?: string }) {
    const [sessionName, setSessionName] = useState('');
    const [loadedBeerScores, setBeerScores] = useState<BeerScore[] | null>(null);
    const [voterStats, setVoterStats] = useState<VoterStats[]>([]);
    const [funStats, setFunStats] = useState<FunStats>({});
    const [filterCriteria, setFilterCriteria] = useState<FilterCriteria>('all');
    const [loading, setLoading] = useState(true);
    const { organizer } = useAuth();
    const [isHost, setIsHost] = useState(false);
    const [participantIds, setParticipantIds] = useState<string[]>([]);
    const [expandedBeerId, setExpandedBeerId] = useState<string | null>(null);
    const beerScores = loadedBeerScores ?? [];

    const { liveMode, toggleLiveMode, fullyRatedBeerIds, comments, pending, errors, retryBeer, regenerateBeer, showAward, playback } = useLiveCommentator({
        sessionId: id || '', beerScores: loadedBeerScores, participantIds, enabled: isHost,
    });

    const fetchLeaderboardData = useCallback(async () => {
        if (!id) return;

        try {
            const { data: session } = await supabase
                .from('sessions')
                .select('name,host_id')
                .eq('id', id)
                .single();

            if (session) {
                setSessionName(session.name);
                setIsHost(organizer);
                const { data: participants } = await supabase.from('session_participants').select('user_id').eq('session_id', id);
                setParticipantIds([...new Set([session.host_id, ...(participants || []).map(p => p.user_id as string)])]);
            }

            const { data: ratings } = await supabase
                .from('ratings')
                .select(`
                    *,
                    beers (*),
                    profiles (full_name)
                `)
                .eq('session_id', id);

            if (!ratings) return;

            // Use service to calculate all stats
            const result = calculateLeaderboardStats(ratings as unknown as RatingWithRelations[], filterCriteria);

            setBeerScores(result.beerScores);
            setVoterStats(result.voterStats);
            setFunStats(result.funStats);

        } catch (error) {
            console.error('Error fetching leaderboard:', error);
        } finally {
            setLoading(false);
        }
    }, [id, filterCriteria, organizer]);




    useEffect(() => {
        // State updates occur after the asynchronous request completes.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        fetchLeaderboardData();

        const channel = supabase
            .channel(`leaderboard-${id}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'ratings',
                    filter: `session_id=eq.${id}`,
                },
                () => {
                    fetchLeaderboardData();
                }
            )
            .subscribe((status) => {
                if (status === 'CHANNEL_ERROR') {
                    console.error('Error subscribing to leaderboard updates');
                }
            });

        return () => {
            supabase.removeChannel(channel);
        };
    }, [id, filterCriteria, fetchLeaderboardData]);

    const getRankEmoji = (index: number) => {
        if (index === 0) return '🥇';
        if (index === 1) return '🥈';
        if (index === 2) return '🥉';
        return `${index + 1}.`;
    };

    const mostOptimistic = voterStats[0];
    const mostCritical = voterStats[voterStats.length - 1];

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="text-center">
                    <div className="w-16 h-16 border-4 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
                    <p className="text-slate-400">Laster inn resultater...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen pb-8">
            {import.meta.env.DEV && import.meta.env.VITE_LOCAL_LIVE_ROASTS !== '1' && (
                <p className="relative z-10 px-4 py-2 text-sm text-slate-300">Lokal prøve med eksempelkommentarer.</p>
            )}
            <header className="scoreboard-header relative z-40">
                <div className="scoreboard-header-inner max-w-[1100px] mx-auto px-3 sm:px-4">
                    <div className="scoreboard-header-row">
                        <div className="scoreboard-header-title">
                            <Link
                                to={`/session/${id}`}
                                aria-label="Tilbake til smakingen"
                                className="scoreboard-back-link text-slate-300 hover:text-white transition-colors flex-shrink-0"
                            >
                                <ArrowLeft className="w-5 h-5" />
                            </Link>
                            <span className="scoreboard-title-icon flex-shrink-0" aria-hidden="true">🏆</span>
                            <div className="min-w-0">
                                <h1 className="text-lg sm:text-2xl font-bold text-white leading-tight sm:truncate">{sessionName}</h1>
                                <div className="flex items-center gap-1.5">
                                    <div className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse"></div>
                                    <span className="text-xs text-slate-200">Direkte</span>
                                </div>
                            </div>
                        </div>

                        <div className="scoreboard-header-controls">
                            <button
                                onClick={toggleLiveMode}
                                disabled={!isHost}
                                aria-label="Nissekommentarer"
                                aria-pressed={liveMode}
                                className={`scoreboard-header-control flex items-center gap-1.5 text-sm font-semibold transition-all ${liveMode
                                    ? 'border-red-500/60 text-red-300 animate-pulse'
                                    : 'text-slate-100 hover:bg-white/15'
                                    }`}
                                title={!isHost ? "Bare arrangøren kan starte nissen" : "Kommenter øl som er ferdig vurdert siden resultatlisten ble åpnet"}
                            >
                                {liveMode ? <Radio className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                                <span>Nissen</span>
                            </button>



                            <select
                                value={filterCriteria}
                                onChange={(e) => setFilterCriteria(e.target.value as FilterCriteria)}
                                aria-label="Sorter resultatlisten etter"
                                className="scoreboard-header-control scoreboard-filter text-white text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                            >
                                <option value="all">Alle</option>
                                <option value="taste">Smak</option>
                                <option value="mouthfeel">Munnfølelse</option>
                                <option value="overall">Helhet</option>
                            </select>
                        </div>
                    </div>
                </div>
            </header>

            <div className="max-w-[1100px] mx-auto px-3 sm:px-4 mt-3">
                <div role="status">
                    {pending && <p className="mb-2 text-sm text-slate-300">Nissen lager en kommentar …</p>}
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-4 gap-3">
                    <div className="lg:col-span-3 space-y-2">
                        {beerScores.length === 0 ? (
                            <div className="glass rounded-xl p-8 text-center">
                                <Trophy className="w-12 h-12 text-slate-600 mx-auto mb-3" />
                                <h3 className="text-lg font-bold text-white mb-1">Ingen vurderinger ennå</h3>
                                <p className="text-slate-400 text-sm">Begynn å vurdere øl for å se resultatlisten!</p>
                            </div>
                        ) : (
                            beerScores.map((score, index) => (
                                <motion.div
                                    key={score.beer.id}
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: index * 0.02 }}
                                    onClick={() => setExpandedBeerId(expandedBeerId === score.beer.id ? null : score.beer.id)}
                                    className={`glass rounded-lg p-2.5 cursor-pointer transition-colors hover:bg-white/5 ${index === 0 ? 'border border-amber-500/50' : ''
                                        }`}
                                >
                                    {/* Header Row */}
                                    <div className="mb-2 flex items-center gap-1.5 sm:gap-2">
                                        <div className="w-6 shrink-0 text-center text-lg font-bold text-amber-500 sm:w-8 sm:text-xl">
                                            {getRankEmoji(index)}
                                        </div>
                                        {score.beer.image_url && (
                                            <img
                                                src={score.beer.image_url}
                                                alt=""
                                                loading="lazy"
                                                className="h-10 w-8 shrink-0 rounded bg-white/5 object-contain sm:h-12 sm:w-10"
                                                onError={event => { event.currentTarget.hidden = true; }}
                                            />
                                        )}
                                        <div className="flex-1 min-w-0">
                                            <h3 className="line-clamp-2 text-sm font-bold leading-tight text-white sm:truncate">{score.beer.name}</h3>
                                            <p className="text-slate-400 text-xs truncate leading-tight">{score.beer.brewery}</p>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                                            {/* Criteria scores inline */}
                                            <div className="flex items-center gap-1 text-xs sm:gap-2">
                                                <span className="text-slate-400">T:</span>
                                                <span className="text-white font-medium w-6">{score.avgTaste.toFixed(1)}</span>
                                                <span className="text-slate-400">M:</span>
                                                <span className="text-white font-medium w-6">{score.avgMouthfeel.toFixed(1)}</span>
                                                <span className="text-slate-400">O:</span>
                                                <span className="text-white font-medium w-6">{score.avgOverall.toFixed(1)}</span>
                                            </div>
                                            {/* Average score */}
                                            <div className="text-right">
                                                <div className="text-xl font-bold text-amber-500 leading-tight">
                                                    {score.avgScore.toFixed(1)}
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Voters - Compact inline layout */}
                                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/10">
                                        {score.ratings.map((rating) => {
                                            const totalStars = rating.taste + rating.mouthfeel + rating.overall;
                                            const maxStars = 15;

                                            return (
                                                <div
                                                    key={rating.id}
                                                    className="flex items-center gap-1.5 bg-slate-800/30 rounded px-2 py-1"
                                                    title={`${getDisplayName(rating.profiles?.full_name, undefined)}: ${totalStars}/${maxStars} stars`}
                                                >
                                                    <span className="text-white text-xs font-medium truncate max-w-[80px]">
                                                        {getDisplayName(rating.profiles?.full_name, undefined)}
                                                    </span>
                                                    <div className="flex items-center gap-0.5">
                                                        {Array.from({ length: 5 }, (_, i) => {
                                                            const starThreshold = i * 3; // Each visual star represents 3 actual stars (15/5)
                                                            const isFilled = totalStars > starThreshold;
                                                            const isPartial = totalStars > starThreshold && totalStars < starThreshold + 3;

                                                            return (
                                                                <Star
                                                                    key={i}
                                                                    className={`w-3 h-3 ${isFilled
                                                                        ? 'fill-amber-500 text-amber-500'
                                                                        : 'fill-slate-700 text-slate-700'
                                                                        } ${isPartial ? 'opacity-60' : ''}`}
                                                                />
                                                            );
                                                        })}
                                                    </div>
                                                    <span className="text-amber-500 font-medium text-xs">
                                                        {totalStars}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {isHost && <SantaComment
                                        comment={comments[score.beer.id]}
                                        playback={playback}
                                        error={errors[score.beer.id]}
                                        onRetry={() => void retryBeer(score.beer.id)}
                                        onRegenerate={fullyRatedBeerIds.has(score.beer.id) ? () => void regenerateBeer(score.beer.id) : undefined}
                                        retryDisabled={pending}
                                    />}

                                    {/* Expanded Comments View */}
                                    <AnimatePresence>
                                        {expandedBeerId === score.beer.id && (
                                            <motion.div
                                                initial={{ height: 0, opacity: 0 }}
                                                animate={{ height: 'auto', opacity: 1 }}
                                                exit={{ height: 0, opacity: 0 }}
                                                className="overflow-hidden"
                                            >
                                                <div className="pt-4 mt-4 border-t border-white/10 space-y-3">
                                                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
                                                        <MessageSquare className="w-4 h-4" />
                                                        Kommentarer ({score.ratings.filter(r => r.comment).length})
                                                    </h4>

                                                    {score.ratings.filter(r => r.comment && r.comment.trim().length > 0).length === 0 ? (
                                                        <p className="text-slate-500 text-sm italic">Ingen kommentarer ennå.</p>
                                                    ) : (
                                                        <div className="grid gap-2">
                                                            {score.ratings
                                                                .filter(r => r.comment && r.comment.trim().length > 0)
                                                                .map(rating => (
                                                                    <div key={rating.id} className="bg-black/20 rounded p-3 text-sm">
                                                                        <div className="flex items-center justify-between mb-1">
                                                                            <span className="font-bold text-amber-500 text-xs">
                                                                                {getDisplayName(rating.profiles?.full_name, undefined)}
                                                                            </span>
                                                                            <span className="text-slate-500 text-[10px]">
                                                                                {rating.taste + rating.mouthfeel + rating.overall}p
                                                                            </span>
                                                                        </div>
                                                                        <p className="text-slate-300 italic">"{rating.comment}"</p>
                                                                    </div>
                                                                ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>
                                </motion.div>
                            ))
                        )}
                    </div>

                    <div className="space-y-3">
                        {/* Fun Facts Column */}

                        {/* 1. Optimist & Pessimist */}
                        {mostOptimistic && <FunFactCard title="Mest optimistisk" icon={TrendingUp} color="text-green-500" name={mostOptimistic.name} value={`Snitt: ${mostOptimistic.avgRating.toFixed(1)}p`} />}
                        {mostCritical && voterStats.length > 1 && <FunFactCard title="Mest kritisk" icon={TrendingDown} color="text-red-500" name={mostCritical.name} value={`Snitt: ${mostCritical.avgRating.toFixed(1)}p`} />}

                        {/* 2. Fun Stats */}
                        {funStats.tasteMaster && <FunFactCard
                            title="Smaksdommeren"
                            icon={Star}
                            color="text-amber-400"
                            name={funStats.tasteMaster.name}
                            value={`Snitt smak: ${funStats.tasteMaster.score.toFixed(1)}`}
                            delay={0.1}
                            onClick={isHost ? () => void showAward("tasteMaster") : undefined}
                            commentary={comments.tasteMaster}
                            commentaryError={errors.tasteMaster}
                            playback={playback}
                            disabled={pending}
                        />}
                        {funStats.mouthfeelMaster && <FunFactCard
                            title="Munnfølelsesentusiast"
                            icon={Target}
                            color="text-blue-400"
                            name={funStats.mouthfeelMaster.name}
                            value={`Snitt munn.: ${funStats.mouthfeelMaster.score.toFixed(1)}`}
                            delay={0.2}
                            onClick={isHost ? () => void showAward("mouthfeelMaster") : undefined}
                            commentary={comments.mouthfeelMaster}
                            commentaryError={errors.mouthfeelMaster}
                            playback={playback}
                            disabled={pending}
                        />}

                        {funStats.hater && <FunFactCard title="Kveldens grinebiter" icon={TrendingDown} color="text-red-600" name={funStats.hater.name} value={`${funStats.hater.score}p til ${funStats.hater.beerName}`} delay={0.3} />}
                        {funStats.lover && <FunFactCard title="Halleluja-stemning" icon={TrendingUp} color="text-yellow-400" name={funStats.lover.name} value={`${funStats.lover.count} fullpottere!`} delay={0.4} />}

                        {funStats.maverick && <FunFactCard title="Berg-og-dal-bane" icon={TrendingUp} color="text-purple-400" name={funStats.maverick.name} value="Mest varierte karakterer" delay={0.5} />}
                        {funStats.hipster && <FunFactCard title="Hipsteren" icon={Target} color="text-pink-400" name={funStats.hipster.name} value="Mest uenig med røkla" delay={0.6} />}
                        {funStats.mostConsistent && <FunFactCard
                            title="Jevneste dommer"
                            icon={Feather}
                            color="text-rose-400"
                            name={funStats.mostConsistent.name}
                            value="Gir jevne karakterer"
                            delay={0.65}
                            onClick={isHost ? () => void showAward("mostConsistent") : undefined}
                            commentary={comments.mostConsistent}
                            commentaryError={errors.mostConsistent}
                            playback={playback}
                            disabled={pending}
                        />}
                        {funStats.chatterbox && <FunFactCard title="Skrivekløe" icon={Star} color="text-cyan-400" name={funStats.chatterbox.name} value={`${funStats.chatterbox.count} kommentarer`} delay={0.7} />}

                        {/* Summary List */}
                        <div className="glass rounded-lg p-3 mt-4">
                            <div className="flex items-center gap-2 mb-2">
                                <Target className="w-4 h-4 text-amber-500" />
                                <h3 className="font-bold text-white text-sm">Alle deltakere</h3>
                            </div>
                            <div className="space-y-1">
                                {voterStats.map((voter) => (
                                    <div key={voter.userId} className="flex items-center justify-between text-xs">
                                        <span className="text-slate-300 truncate">{voter.name}</span>
                                        <span className="text-amber-500 font-medium flex-shrink-0 ml-2">{voter.avgRating.toFixed(1)}p</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

        </div>
    );
}

interface FunFactCardProps {
    title: string;
    icon: React.ElementType;
    color: string;
    name: string;
    value: string;
    delay?: number;
    onClick?: () => void;
    commentary?: Commentary;
    commentaryError?: string;
    playback?: CommentaryPlayback;
    disabled?: boolean;
}

function FunFactCard({ title, icon: Icon, color, name, value, delay = 0, onClick, commentary, commentaryError, playback, disabled }: FunFactCardProps) {
    return (
        <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay }}
            className="glass rounded-lg p-3 border-l-2 border-current relative overflow-hidden"
            style={{ borderColor: 'currentColor' }}
        >
            <div className={`flex items-center gap-2 mb-1 ${color}`}>
                <Icon className="w-4 h-4" />
                <h3 className="font-bold text-xs uppercase tracking-wider">{title}</h3>
            </div>
            <div>
                <div className={`text-base font-bold text-white truncate`}>{name}</div>
                <div className="text-xs text-slate-400">{value}</div>
            </div>
            {onClick && !commentaryError && (
                <button type="button" onClick={onClick} disabled={disabled}
                    aria-label={`Start nissen for ${title}`}
                    className="mt-2 inline-flex items-center gap-1.5 rounded border border-white/20 px-2 py-1 text-xs text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-amber-400 disabled:opacity-50">
                    <Volume2 className="h-3 w-3" aria-hidden="true" />
                    Start nissen
                </button>
            )}
            {onClick && playback && <SantaComment comment={commentary} playback={playback} error={commentaryError} onRetry={onClick} retryDisabled={disabled} />}
        </motion.div>
    );
}
