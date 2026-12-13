import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crown, Medal } from 'lucide-react';
import { clsx } from 'clsx';
import { api } from '../lib/api';
import { useAuth } from '../store/auth';
import { useT } from '../lib/i18n';
import { Avatar, EmptyState, ErrorBox, PageTitle, Spinner } from '../components/ui';

type Row = { rank: number; player_id: string; username: string; avatar_url: string | null; level: number; wins: number; games: number; score: number };

export default function Leaderboard() {
  const t = useT();
  const uid = useAuth(s => s.session?.user.id);
  const [period, setPeriod] = useState<'global' | 'weekly' | 'monthly'>('global');
  const [friends, setFriends] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => { setRows(null); setError(null); api.leaderboard(period, friends).then(setRows).catch(() => setError('network')); };
  useEffect(load, [period, friends]); // eslint-disable-line react-hooks/exhaustive-deps
  const podium = rows?.slice(0, 3) ?? [];
  const order = [podium[1], podium[0], podium[2]];
  return (
    <div>
      <PageTitle>{t('nav.leaderboard')}</PageTitle>
      <div className="mb-2 flex flex-wrap gap-1 rounded-xl bg-white/5 p-1" role="tablist">
        {(['global', 'weekly', 'monthly'] as const).map(p => (
          <button key={p} role="tab" aria-selected={period === p} onClick={() => setPeriod(p)} className={clsx('min-h-10 flex-1 rounded-lg text-sm font-semibold', period === p ? 'bg-emerald text-night' : 'text-white/70')}>{t(`lb.${p}`)}</button>
        ))}
        <button aria-pressed={friends} onClick={() => setFriends(f => !f)} className={clsx('min-h-10 flex-1 rounded-lg text-sm font-semibold', friends ? 'bg-gold text-night' : 'text-white/70')}>{t('lb.friends')}</button>
      </div>
      <p className="mb-4 text-xs text-muted">{t('lb.explain')}</p>
      {error ? <ErrorBox code={error} onRetry={load} /> : !rows ? <Spinner /> : rows.length === 0 ? <EmptyState text={t('lb.empty')} /> : (
        <>
          <div className="mb-6 grid grid-cols-3 items-end gap-2">
            {order.map((r, i) => r ? (
              <Link to={`/u/${r.player_id}`} key={r.player_id} className="flex flex-col items-center gap-1 text-center">
                {r.rank === 1 ? <Crown className="size-6 text-gold" /> : <Medal className={clsx('size-5', r.rank === 2 ? 'text-slate-300' : 'text-amber-600')} />}
                <Avatar url={r.avatar_url} name={r.username} size={r.rank === 1 ? 64 : 52} ring={clsx('ring-4', r.rank === 1 ? 'ring-gold' : r.rank === 2 ? 'ring-slate-300' : 'ring-amber-700')} />
                <span className="max-w-full truncate text-sm font-bold">{r.username}</span>
                <span className="text-xs text-gold tabular-nums">{r.score}</span>
                <div className={clsx('w-full rounded-t-xl bg-gradient-to-b', i === 1 ? 'h-24 from-gold/40' : i === 0 ? 'h-16 from-slate-300/30' : 'h-12 from-amber-700/30', 'to-transparent')}>
                  <span className="mt-2 block text-2xl font-black">{r.rank}</span>
                </div>
              </Link>
            ) : <div key={i} />)}
          </div>
          <div className="card divide-y divide-white/5 p-0">
            <div className="grid grid-cols-[2.5rem_1fr_3rem_3.5rem_4rem] gap-2 px-3 py-2 text-[11px] uppercase text-muted">
              <span>{t('stats.rank')}</span><span /><span>{t('stats.level')}</span><span>{t('stats.wins')}</span><span className="text-right">{t('stats.points')}</span>
            </div>
            {rows.map(r => (
              <Link key={r.player_id} to={`/u/${r.player_id}`} className={clsx('grid grid-cols-[2.5rem_1fr_3rem_3.5rem_4rem] items-center gap-2 px-3 py-2 text-sm hover:bg-white/5', r.player_id === uid && 'bg-emerald/10')}>
                <span className="font-black tabular-nums">{r.rank}</span>
                <span className="flex min-w-0 items-center gap-2"><Avatar url={r.avatar_url} name={r.username} size={28} /><span className="truncate">{r.username}</span></span>
                <span className="tabular-nums">{r.level}</span><span className="tabular-nums">{r.wins}</span><span className="text-right font-bold tabular-nums text-gold">{r.score}</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
