import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trophy, Calendar, Users, Coins } from 'lucide-react';
import { clsx } from 'clsx';
import { db } from '../lib/supabase';
import { useT } from '../lib/i18n';
import { EmptyState, ErrorBox, PageTitle, Spinner } from '../components/ui';
import { dateFmt } from '../lib/format';
import { useSettings } from '../store/settings';

export interface Tournament {
  id: string; name: string; description: string | null; mode: 'duel' | 'classic'; capacity: number; starts_at: string; registration_closes_at: string;
  status: string; prize_points: number[]; min_level: number; current_round: number; tournament_participants: { count: number }[];
}

export default function Tournaments() {
  const t = useT();
  const lang = useSettings(s => s.language);
  const [tab, setTab] = useState<'registration' | 'running' | 'finished'>('registration');
  const [list, setList] = useState<Tournament[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setList(null);
    const statuses = tab === 'finished' ? ['finished', 'cancelled'] : [tab];
    const { data, error: e } = await db().from('tournaments').select('*, tournament_participants(count)').in('status', statuses)
      .order('starts_at', { ascending: tab !== 'finished' }).limit(50);
    if (e) setError('network'); else setList(data as Tournament[]);
  };
  useEffect(() => { void load(); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <PageTitle>{t('nav.tournaments')}</PageTitle>
      <div role="tablist" className="mb-4 flex gap-1 rounded-xl bg-white/5 p-1">
        {(['registration', 'running', 'finished'] as const).map(k => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={clsx('min-h-10 flex-1 rounded-lg text-sm font-semibold', tab === k ? 'bg-emerald text-night' : 'text-white/70')}>
            {t(k === 'registration' ? 'tour.available' : k === 'running' ? 'tour.running' : 'tour.finished')}
          </button>
        ))}
      </div>
      {error ? <ErrorBox code={error} onRetry={load} /> : !list ? <Spinner /> : list.length === 0 ? <EmptyState icon={<Trophy className="size-8" />} text={t('tour.none')} /> : (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.map(x => {
            const n = x.tournament_participants?.[0]?.count ?? 0;
            return (
              <Link key={x.id} to={`/tournaments/${x.id}`} className="card block p-4 transition hover:ring-1 hover:ring-gold/40">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-extrabold">{x.name}</h2>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px]">{t(x.mode === 'duel' ? 'mode.duel' : 'mode.classic')}</span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-muted">
                  <span className="flex items-center gap-1"><Calendar className="size-3.5" />{dateFmt(x.starts_at, lang)}</span>
                  <span className="flex items-center gap-1"><Users className="size-3.5" />{n}/{x.capacity}</span>
                  <span className="flex items-center gap-1 text-gold"><Coins className="size-3.5" />{x.prize_points[0] ?? 0}</span>
                </div>
                {x.status === 'registration' && <p className="mt-2 text-xs text-emerald">{t('tour.spots', { n: Math.max(0, x.capacity - n) })}</p>}
                {x.status === 'cancelled' && <p className="mt-2 text-xs text-red-400">✕</p>}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
