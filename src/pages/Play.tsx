import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Swords, Users, Loader2, X, Lock, GraduationCap } from 'lucide-react';
import { clsx } from 'clsx';
import { useT, errorKey } from '../lib/i18n';
import { api, ApiError } from '../lib/api';
import { db } from '../lib/supabase';
import { Button, Card, PageTitle, toast } from '../components/ui';
import { mmss } from '../lib/format';
import type { GameMode } from '../engine';
import { usePresenceStore } from '../hooks/usePresence';

export default function Play() {
  const t = useT();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const privateMode = params.get('private') === '1';
  const [mode, setMode] = useState<GameMode>('duel');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState<{ since: number; waiting: number; needed: number } | null>(null);
  const [expired, setExpired] = useState(false);
  const [now, setNow] = useState(Date.now());
  const poll = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  useEffect(() => () => { clearInterval(poll.current); }, []);
  useEffect(() => { if (!searching) return; const id = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(id); }, [searching]);

  async function search() {
    setBusy(true); setExpired(false);
    try {
      const r = await api.matchmake(mode);
      if (r.status === 'matched' && r.gameId) return nav(`/game/${r.gameId}`);
      setSearching({ since: Date.now(), waiting: r.waiting ?? 1, needed: r.needed ?? 2 });
      usePresenceStore.getState().setMine('online');
      // Écoute temps réel de ma ligne de file + sondage de secours toutes les 4 s.
      const uid = (await db().auth.getUser()).data.user?.id;
      const ch = db().channel(`mm:${uid}`).on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'matchmaking_queue', filter: `player_id=eq.${uid}` },
        (p) => { const row = p.new as { game_id: string | null; status: string }; if (row.game_id) { void db().removeChannel(ch); nav(`/game/${row.game_id}`); } }).subscribe();
      clearInterval(poll.current);
      poll.current = setInterval(async () => {
        const { data } = await db().from('matchmaking_queue').select('status, game_id, expires_at').eq('player_id', uid!).order('created_at', { ascending: false }).limit(1).single();
        if (data?.game_id) { clearInterval(poll.current); void db().removeChannel(ch); nav(`/game/${data.game_id}`); }
        else if (data?.status === 'expired' || (data && new Date(data.expires_at) < new Date())) { clearInterval(poll.current); void db().removeChannel(ch); setSearching(null); setExpired(true); }
        else { const w = await api.matchmake(mode).catch(() => null); if (w?.status === 'matched' && w.gameId) { clearInterval(poll.current); nav(`/game/${w.gameId}`); } else if (w) setSearching(s => s && { ...s, waiting: w.waiting ?? s.waiting }); }
      }, 4000);
    } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setBusy(false); }
  }

  async function cancel() {
    clearInterval(poll.current);
    await api.cancelMatchmaking().catch(() => {});
    setSearching(null);
  }

  async function createRoom() {
    setBusy(true);
    try { const r = await api.createRoom(mode, mode === 'classic' ? maxPlayers : 2); nav(`/room/${r.id}`); }
    catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setBusy(false); }
  }

  if (searching) {
    const elapsed = now - searching.since;
    return (
      <Card className="mx-auto mt-6 max-w-md text-center">
        <Loader2 className="mx-auto size-10 animate-spin text-emerald" aria-hidden />
        <h1 className="mt-3 text-xl font-extrabold" aria-live="polite">{t('mm.searching')}</h1>
        <p className="text-sm text-muted">{t(mode === 'duel' ? 'mode.duel' : 'mode.classic')}</p>
        <div className="my-4 flex justify-center gap-2" aria-label={t('mm.waiting', { n: searching.waiting, need: searching.needed })}>
          {Array.from({ length: searching.needed }, (_, i) => (
            <div key={i} className={clsx('grid size-12 place-items-center rounded-full border-2', i < searching.waiting ? 'border-emerald bg-emerald/20' : 'border-dashed border-white/20')}>
              {i < searching.waiting ? <Users className="size-5 text-emerald" /> : <span className="text-muted">?</span>}
            </div>
          ))}
        </div>
        <p className="text-sm">{t('mm.waiting', { n: searching.waiting, need: searching.needed })}</p>
        <p className="mt-1 text-sm text-muted">{t('mm.elapsed')} : <span className="tabular-nums">{mmss(elapsed)}</span></p>
        {elapsed > 30_000 && (
          <div className="mt-4 rounded-xl bg-white/5 p-3 text-sm">
            <p>{t('mm.slow')} {t('mm.alt')}</p>
            <div className="mt-2 flex justify-center gap-2">
              <Button variant="outline" onClick={async () => { await cancel(); nav('/play?private=1'); }}><Lock className="size-4" />{t('lobby.playFriend')}</Button>
              <Button variant="outline" onClick={async () => { await cancel(); nav('/training'); }}><GraduationCap className="size-4" />{t('lobby.training')}</Button>
            </div>
          </div>
        )}
        <Button variant="ghost" className="mt-4 w-full" onClick={cancel}><X className="size-4" />{t('mm.cancel')}</Button>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle>{privateMode ? t('lobby.playFriend') : t('lobby.playNow')}</PageTitle>
      {expired && <p role="status" className="mb-3 rounded-xl bg-gold/10 px-3 py-2 text-sm text-gold">{t('mm.expired')}</p>}
      <p className="mb-2 text-sm text-muted">{t('mode.pick')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {([['duel', Swords, t('mode.duel'), '2'], ['classic', Users, t('mode.classic'), privateMode ? '2–4' : '4']] as const).map(([m, Icon, label, n]) => (
          <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
            className={clsx('card flex items-center gap-3 p-4 text-left transition', mode === m ? 'ring-2 ring-emerald' : 'hover:ring-1 hover:ring-white/20')}>
            <Icon className="size-8 text-emerald" aria-hidden /><div><div className="font-bold">{label}</div><div className="text-xs text-muted">{n} joueurs</div></div>
          </button>
        ))}
      </div>
      {privateMode && mode === 'classic' && (
        <div className="mt-3 flex items-center gap-2 text-sm">
          {[2, 3, 4].map(n => <button key={n} onClick={() => setMaxPlayers(n)} className={clsx('min-h-11 rounded-xl px-4', maxPlayers === n ? 'bg-emerald text-night' : 'bg-white/5')}>{n}</button>)}
        </div>
      )}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        {privateMode
          ? <Button variant="gold" className="flex-1 h-12" loading={busy} onClick={createRoom}><Lock className="size-4" />{t('room.create')}</Button>
          : <Button className="flex-1 h-12" loading={busy} onClick={search}>{t('lobby.playNow')}</Button>}
        <Link to={privateMode ? '/play' : '/play?private=1'} className="inline-flex min-h-12 flex-1 items-center justify-center rounded-xl border border-white/15 text-sm font-semibold hover:bg-white/5">
          {privateMode ? t('lobby.playNow') : t('lobby.playFriend')}
        </Link>
      </div>
    </div>
  );
}
