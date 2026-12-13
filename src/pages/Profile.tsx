import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Coins, UserPlus, ShieldBan, Flag } from 'lucide-react';
import { clsx } from 'clsx';
import { api, ApiError, type HistoryRow } from '../lib/api';
import { db } from '../lib/supabase';
import { useAuth } from '../store/auth';
import { useT, errorKey } from '../lib/i18n';
import { Avatar, Button, Card, EmptyState, ErrorBox, PageTitle, Spinner, toast } from '../components/ui';
import { dateFmt, duration, pct } from '../lib/format';
import { useSettings } from '../store/settings';
import { COLOR_HEX } from '../components/Board';
import { tierFromXp } from '../engine';
import { ReportModal } from '../components/Chat';

interface StatsLike { games_played: number; wins: number; losses: number; draws: number; current_streak: number; best_streak: number; xp: number; level: number; rating: number;
  duel_played: number; duel_wins: number; classic_played: number; classic_wins: number; total_duration_seconds?: number }

export function StatsGrid({ s }: { s: StatsLike }) {
  const t = useT();
  const items: [string, string | number][] = [
    [t('stats.played'), s.games_played], [t('stats.wins'), s.wins], [t('stats.losses'), s.losses], [t('stats.draws'), s.draws],
    [t('stats.winRate'), `${pct(s.wins, s.games_played)}%`], [t('stats.streak'), s.current_streak], [t('stats.bestStreak'), s.best_streak],
    [t('stats.rating'), s.rating],
  ];
  if (s.total_duration_seconds != null) items.push([t('stats.avgDuration'), duration(s.games_played ? Math.round(s.total_duration_seconds / s.games_played) : 0)]);
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {items.map(([k, v]) => <div key={k} className="rounded-xl bg-white/5 p-3 text-center"><div className="text-lg font-black tabular-nums">{v}</div><div className="text-[11px] text-muted">{k}</div></div>)}
    </div>
  );
}

/** Graphique simple et lisible : victoires / parties par mode + tendance des 20 dernières parties. */
export function ModeChart({ s, history }: { s: StatsLike; history: HistoryRow[] }) {
  const t = useT();
  const modes = [
    { label: t('mode.duel'), played: s.duel_played, wins: s.duel_wins },
    { label: t('mode.classic'), played: s.classic_played, wins: s.classic_wins },
  ];
  const recent = history.slice(0, 20).reverse();
  let cum = 0;
  const pts = recent.map((h, i) => { cum += h.rating_delta ?? 0; return { x: i, y: cum }; });
  const min = Math.min(0, ...pts.map(p => p.y)), max = Math.max(1, ...pts.map(p => p.y));
  const W = 300, H = 80;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${(p.x / Math.max(1, pts.length - 1)) * W},${H - ((p.y - min) / (max - min || 1)) * H}`).join(' ');
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <h3 className="mb-2 text-sm font-bold">{t('stats.byMode')}</h3>
        {modes.map(m => (
          <div key={m.label} className="mb-3">
            <div className="mb-1 flex justify-between text-xs"><span>{m.label}</span><span className="text-muted">{m.wins}/{m.played} · {pct(m.wins, m.played)}%</span></div>
            <div className="h-3 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald" style={{ width: `${pct(m.wins, m.played)}%` }} /></div>
          </div>
        ))}
      </div>
      <div>
        <h3 className="mb-2 text-sm font-bold">{t('stats.recent')} · {t('stats.rating')}</h3>
        {pts.length > 1 ? (
          <svg viewBox={`0 -4 ${W} ${H + 8}`} className="h-24 w-full" role="img" aria-label={`${t('stats.rating')} ${cum >= 0 ? '+' : ''}${cum}`}>
            <line x1="0" x2={W} y1={H - ((0 - min) / (max - min || 1)) * H} y2={H - ((0 - min) / (max - min || 1)) * H} stroke="#94A3B8" strokeDasharray="4 4" strokeWidth="1" opacity=".4" />
            <path d={path} fill="none" stroke="#F59E0B" strokeWidth="2.5" strokeLinejoin="round" />
          </svg>
        ) : <p className="text-xs text-muted">{t('history.empty')}</p>}
      </div>
    </div>
  );
}

export function HistoryList({ rows }: { rows: HistoryRow[] }) {
  const t = useT();
  const lang = useSettings(s => s.language);
  const uid = useAuth(s => s.session?.user.id);
  if (!rows.length) return <EmptyState text={t('history.empty')} />;
  return (
    <ul className="space-y-2">
      {rows.map(h => (
        <li key={h.game_id} className="rounded-xl bg-white/5 p-3 text-sm">
          <div className="flex items-center gap-2">
            <span className={clsx('rounded-lg px-2 py-0.5 text-xs font-bold', h.placement === 1 ? 'bg-emerald/20 text-emerald' : 'bg-red-500/15 text-red-300')}>
              {h.placement === 1 ? t('game.won') : t('game.place', { n: h.placement })}
            </span>
            <span className="text-xs text-muted">{t(h.mode === 'duel' ? 'mode.duel' : 'mode.classic')}{h.tournament ? ' · 🏆' : ''}</span>
            <span className="ml-auto text-xs text-muted">{dateFmt(h.ended_at, lang)}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="text-muted">{t('history.opponents')} :</span>
            {h.players.filter(p => p.id !== uid).map(p => (
              <Link key={p.id} to={`/u/${p.id}`} className="flex items-center gap-1 hover:underline">
                <span className="size-2 rounded-full" style={{ background: COLOR_HEX[p.color as keyof typeof COLOR_HEX]?.main }} />{p.username} ({p.placement})
              </Link>
            ))}
          </div>
          <div className="mt-1 flex gap-3 text-xs text-muted">
            <span>{t('history.duration')} : {duration(h.duration_seconds)}</span>
            <span className="text-gold">{t('history.points')} : +{h.points_gained}</span>
            <span>{h.rating_delta >= 0 ? '+' : ''}{h.rating_delta} {t('stats.rating')}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Profile() {
  const t = useT();
  const lang = useSettings(s => s.language);
  const me = useAuth(s => s.me)!;
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [tx, setTx] = useState<{ id: number; amount: number; reason: string; created_at: string; balance_after: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.history(undefined, 50).then(setHistory).catch(() => setError('network'));
    void db().from('wallet_transactions').select('id, amount, reason, created_at, balance_after').order('created_at', { ascending: false }).limit(20).then(({ data }) => setTx(data ?? []));
  }, []);
  const s = me.stats;
  return (
    <div className="space-y-4">
      <Card className="flex items-center gap-4">
        <Avatar url={me.profile.avatar_url} name={me.profile.username} size={72} ring="ring-4 ring-emerald/40" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-extrabold">{me.profile.display_name}</h1>
          <p className="text-sm text-muted">@{me.profile.username} · {t('stats.level')} {s.level} · {t(`tier.${tierFromXp(s.xp)}` as never)}</p>
          <p className="text-xs text-muted">{t('profile.joined', { d: dateFmt(me.profile.created_at, lang) })} · ID {me.profile.id.slice(0, 8)}</p>
        </div>
        <Link to="/settings" className="rounded-xl bg-white/5 px-3 py-2 text-sm">{t('profile.edit')}</Link>
      </Card>
      <StatsGrid s={s} />
      {history && <Card><ModeChart s={s} history={history} /></Card>}
      <Card>
        <h2 className="mb-1 flex items-center gap-2 font-bold"><Coins className="size-5 text-gold" />{t('profile.wallet')} : {me.balance}</h2>
        <p className="mb-3 text-xs text-muted">{t('profile.walletNote')}</p>
        <ul className="space-y-1 text-sm">
          {tx.map(x => <li key={x.id} className="flex justify-between"><span className="text-muted">{dateFmt(x.created_at, lang)} · {x.reason}</span><span className={x.amount > 0 ? 'text-emerald' : 'text-red-400'}>{x.amount > 0 ? '+' : ''}{x.amount}</span></li>)}
        </ul>
      </Card>
      <section id="history">
        <PageTitle>{t('profile.history')}</PageTitle>
        {error ? <ErrorBox code={error} /> : !history ? <Spinner /> : <HistoryList rows={history} />}
      </section>
    </div>
  );
}

export function PublicProfile() {
  const { id } = useParams();
  const t = useT();
  const uid = useAuth(s => s.session?.user.id);
  const [p, setP] = useState<Record<string, any> | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [report, setReport] = useState(false);
  const load = () => { void api.publicProfile(id!).then(setP); void api.history(id, 10).then(setHistory).catch(() => {}); };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return <Spinner />;
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast(ok, 'success'); load(); } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } };
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-4">
        <Avatar url={p.avatar_url} name={p.username} size={72} />
        <div className="min-w-0 flex-1"><h1 className="truncate text-xl font-extrabold">{p.display_name}</h1><p className="text-sm text-muted">@{p.username} · {t('stats.level')} {p.stats.level}</p></div>
        {id !== uid && (
          <div className="flex gap-2">
            {!p.is_friend && !p.blocked && <Button onClick={() => run(() => api.sendFriendRequest(id!), t('friends.add'))}><UserPlus className="size-4" />{t('friends.add')}</Button>}
            {p.blocked ? <Button variant="ghost" onClick={() => run(() => api.unblock(id!), t('friends.unblock'))}>{t('friends.unblock')}</Button>
              : <Button variant="ghost" onClick={() => run(() => api.block(id!), t('chat.block'))} aria-label={t('chat.block')}><ShieldBan className="size-4" /></Button>}
            <Button variant="ghost" onClick={() => setReport(true)} aria-label={t('chat.report')}><Flag className="size-4" /></Button>
          </div>
        )}
      </Card>
      <StatsGrid s={p.stats} />
      <Card><ModeChart s={p.stats} history={history} /></Card>
      <HistoryList rows={history} />
      <ReportModal open={report} onClose={() => setReport(false)} playerId={id!} name={p.username} />
    </div>
  );
}
