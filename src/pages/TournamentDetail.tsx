import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Trophy, Coins, Calendar, PlayCircle } from 'lucide-react';
import { clsx } from 'clsx';
import { db } from '../lib/supabase';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../store/auth';
import { useT, errorKey } from '../lib/i18n';
import { Avatar, Button, Card, ErrorBox, PageTitle, Spinner, toast } from '../components/ui';
import { dateFmt } from '../lib/format';
import { useSettings } from '../store/settings';
import type { Tournament } from './Tournaments';

interface Match { id: string; round: number; slot: number; player_ids: string[]; winner_id: string | null; status: string; game_id: string | null }
interface Participant { player_id: string; status: string; final_rank: number | null; seed: number | null; profiles: { username: string; avatar_url: string | null } }

export default function TournamentDetail() {
  const { id } = useParams();
  const t = useT();
  const lang = useSettings(s => s.language);
  const uid = useAuth(s => s.session?.user.id);
  const [tour, setTour] = useState<Tournament | null>(null);
  const [parts, setParts] = useState<Participant[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      db().from('tournaments').select('*, tournament_participants(count)').eq('id', id!).single(),
      db().from('tournament_participants').select('player_id, status, final_rank, seed, profiles(username, avatar_url)').eq('tournament_id', id!),
      db().from('tournament_matches').select('*').eq('tournament_id', id!).order('round').order('slot'),
    ]);
    if (a.error) { setError('network'); return; }
    setTour(a.data as Tournament); setParts((b.data ?? []) as unknown as Participant[]); setMatches((c.data ?? []) as Match[]);
  }, [id]);
  useEffect(() => {
    void load();
    const ch = db().channel(`tour:${id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_matches', filter: `tournament_id=eq.${id}` }, () => void load()).subscribe();
    return () => { void db().removeChannel(ch); };
  }, [id, load]);
  if (error) return <ErrorBox code={error} onRetry={load} />;
  if (!tour) return <Spinner />;
  const name = (pid: string) => parts.find(p => p.player_id === pid)?.profiles.username ?? '—';
  const mine = parts.find(p => p.player_id === uid && p.status !== 'withdrawn');
  const myMatch = matches.find(m => m.status === 'playing' && m.game_id && m.player_ids.includes(uid ?? ''));
  const rounds = [...new Set(matches.map(m => m.round))];
  const maxRound = Math.max(0, ...rounds);
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); await load(); } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setBusy(false); } };

  return (
    <div className="space-y-4">
      <PageTitle>{tour.name}</PageTitle>
      <Card className="grid gap-3 sm:grid-cols-4">
        <div className="text-sm"><Calendar className="mb-1 size-4 text-muted" />{dateFmt(tour.starts_at, lang)}</div>
        <div className="text-sm">{t(tour.mode === 'duel' ? 'mode.duel' : 'mode.classic')}<br /><span className="text-muted">{parts.filter(p => p.status !== 'withdrawn').length}/{tour.capacity} {t('tour.participants')}</span></div>
        <div className="text-sm"><Coins className="mb-1 size-4 text-gold" />{t('tour.rewards')} : {tour.prize_points.map((p, i) => `${i + 1}. ${p}`).join(' · ')}</div>
        <div className="flex items-center">
          {tour.status === 'registration' && (mine
            ? <Button variant="ghost" className="w-full" loading={busy} onClick={() => act(() => api.withdrawTournament(tour.id))}>{t('tour.withdraw')}</Button>
            : <Button variant="gold" className="w-full" loading={busy} onClick={() => act(() => api.registerTournament(tour.id))}>{t('tour.register')}</Button>)}
          {myMatch && <Link to={`/game/${myMatch.game_id}`} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald font-bold text-night"><PlayCircle className="size-4" />{t('lobby.resume')}</Link>}
        </div>
      </Card>
      {tour.description && <p className="text-sm text-muted">{tour.description}</p>}
      <details className="card p-4 text-sm"><summary className="cursor-pointer font-bold">{t('tour.rules')}</summary><p className="mt-2 text-muted">{t('tour.rulesText')}</p></details>

      {matches.length > 0 && (
        <section aria-label={t('tour.bracket')}>
          <h2 className="mb-2 font-bold">{t('tour.bracket')}</h2>
          <div className="flex gap-4 overflow-x-auto pb-3">
            {rounds.map(r => (
              <div key={r} className="flex min-w-52 flex-col justify-around gap-3">
                <div className="text-xs font-bold uppercase tracking-widest text-muted">{r === maxRound ? t('tour.final') : r === maxRound - 1 ? t('tour.semi') : t('tour.round', { n: r })}</div>
                {matches.filter(m => m.round === r).map(m => (
                  <div key={m.id} className={clsx('rounded-xl border p-2 text-sm', m.status === 'playing' ? 'border-emerald/60' : 'border-white/10', 'bg-night-2')}>
                    {(m.player_ids.length ? m.player_ids : [null, null]).map((pid, i) => (
                      <div key={pid ?? i} className={clsx('flex items-center gap-2 rounded-lg px-2 py-1', pid && pid === m.winner_id && 'bg-gold/15 font-bold text-gold')}>
                        {pid === m.winner_id && pid && <Trophy className="size-3.5" />}<span className="truncate">{pid ? name(pid) : '…'}</span>
                      </div>
                    ))}
                    {m.status === 'bye' && <div className="px-2 text-[11px] text-muted">exempt</div>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      )}

      {tour.status === 'finished' && (
        <Card>
          <ol className="space-y-2">
            {parts.filter(p => p.final_rank).sort((a, b) => a.final_rank! - b.final_rank!).map(p => (
              <li key={p.player_id} className="flex items-center gap-3"><span className="w-6 font-black">{p.final_rank}</span>
                <Avatar url={p.profiles.avatar_url} name={p.profiles.username} size={30} /><span className="flex-1">{p.profiles.username}</span>
                {p.final_rank! <= tour.prize_points.length && <span className="text-gold">+{tour.prize_points[p.final_rank! - 1]}</span>}</li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
