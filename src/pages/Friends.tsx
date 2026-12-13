import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, UserPlus, Check, X, Gamepad2, UserMinus } from 'lucide-react';
import { clsx } from 'clsx';
import { api, ApiError, type PublicPlayer } from '../lib/api';
import { db } from '../lib/supabase';
import { useAuth } from '../store/auth';
import { useT, errorKey } from '../lib/i18n';
import { Avatar, Button, Card, EmptyState, PageTitle, Spinner, toast } from '../components/ui';
import { usePresenceStore } from '../hooks/usePresence';

interface Req { id: string; sender_id: string; receiver_id: string; status: string; sender: PublicPlayer; receiver: PublicPlayer }

export default function Friends() {
  const t = useT();
  const nav = useNavigate();
  const uid = useAuth(s => s.session?.user.id);
  const presence = usePresenceStore(s => s.map);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PublicPlayer[]>([]);
  const [friends, setFriends] = useState<PublicPlayer[] | null>(null);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [blocked, setBlocked] = useState<PublicPlayer[]>([]);

  const load = useCallback(async () => {
    setFriends(await api.friends().catch(() => []));
    const { data } = await db().from('friendship_requests')
      .select('id, sender_id, receiver_id, status, sender:profiles!friendship_requests_sender_id_fkey(id, username, avatar_url), receiver:profiles!friendship_requests_receiver_id_fkey(id, username, avatar_url)')
      .eq('status', 'pending');
    setReqs((data ?? []) as unknown as Req[]);
    const { data: b } = await db().from('blocks').select('blocked:profiles!blocks_blocked_id_fkey(id, username, avatar_url)');
    setBlocked(((b ?? []) as any[]).map(x => x.blocked));
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const id = setTimeout(() => { void api.searchPlayers(q).then(setResults).catch(() => {}); }, 300);
    return () => clearTimeout(id);
  }, [q]);

  const run = async (fn: () => Promise<unknown>) => { try { await fn(); await load(); } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } };
  const status = (id: string) => presence[id] ?? 'offline';
  const incoming = reqs.filter(r => r.receiver_id === uid);
  const outgoing = reqs.filter(r => r.sender_id === uid);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle>{t('nav.friends')}</PageTitle>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('friends.search')} aria-label={t('friends.search')}
          className="min-h-12 w-full rounded-xl border border-white/10 bg-night-2 pl-10 pr-3 text-sm outline-none focus:border-emerald" />
      </div>
      {results.length > 0 && (
        <Card><ul className="space-y-2">{results.map(p => (
          <li key={p.id} className="flex items-center gap-3"><Avatar url={p.avatar_url} name={p.username} size={34} />
            <Link to={`/u/${p.id}`} className="flex-1 truncate hover:underline">{p.username} <span className="text-xs text-muted">· {t('stats.level')} {p.level}</span></Link>
            <Button className="px-3" onClick={() => run(async () => { const r = await api.sendFriendRequest(p.id); toast(r, 'success'); })}><UserPlus className="size-4" />{t('friends.add')}</Button></li>
        ))}</ul></Card>
      )}
      {incoming.length > 0 && (
        <Card><h2 className="mb-2 font-bold">{t('friends.requests')}</h2><ul className="space-y-2">{incoming.map(r => (
          <li key={r.id} className="flex items-center gap-3"><Avatar url={r.sender.avatar_url} name={r.sender.username} size={34} /><span className="flex-1 truncate">{r.sender.username}</span>
            <Button className="px-3" onClick={() => run(() => api.respondFriend(r.id, true))} aria-label={t('room.accept')}><Check className="size-4" /></Button>
            <Button variant="ghost" className="px-3" onClick={() => run(() => api.respondFriend(r.id, false))} aria-label={t('room.reject')}><X className="size-4" /></Button></li>
        ))}</ul></Card>
      )}
      <Card>
        <h2 className="mb-2 font-bold">{t('friends.list')}</h2>
        {!friends ? <Spinner /> : friends.length === 0 ? <EmptyState text={t('friends.none')} /> : (
          <ul className="space-y-2">
            {friends.sort((a, b) => (status(a.id) === 'offline' ? 1 : 0) - (status(b.id) === 'offline' ? 1 : 0)).map(f => (
              <li key={f.id} className="flex items-center gap-3">
                <div className="relative"><Avatar url={f.avatar_url} name={f.username} size={38} />
                  <span className={clsx('absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full border-2 border-night', status(f.id) === 'online' ? 'bg-emerald' : status(f.id) === 'ingame' ? 'bg-gold' : 'bg-slate-500')} /></div>
                <div className="min-w-0 flex-1"><Link to={`/u/${f.id}`} className="block truncate font-medium hover:underline">{f.username}</Link>
                  <span className="text-xs text-muted">{t(`presence.${status(f.id)}` as never)}</span></div>
                <Button variant="ghost" className="px-3" aria-label={t('friends.invite')} onClick={() => run(async () => {
                  const room = await api.createRoom('duel'); await api.inviteToRoom(room.id, f.id); nav(`/room/${room.id}`);
                })}><Gamepad2 className="size-4" /></Button>
                <Button variant="ghost" className="px-3" aria-label={t('friends.remove')} onClick={() => run(() => api.removeFriend(f.id))}><UserMinus className="size-4" /></Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {outgoing.length > 0 && (
        <Card><h2 className="mb-2 text-sm font-bold text-muted">{t('friends.sent')}</h2><ul className="space-y-1 text-sm">{outgoing.map(r => (
          <li key={r.id} className="flex items-center justify-between">{r.receiver.username}<Button variant="ghost" className="min-h-9 px-2 text-xs" onClick={() => run(() => api.cancelFriendRequest(r.id))}>{t('common.cancel')}</Button></li>
        ))}</ul></Card>
      )}
      {blocked.length > 0 && (
        <Card><h2 className="mb-2 text-sm font-bold text-muted">{t('friends.blocked')}</h2><ul className="space-y-1 text-sm">{blocked.map(b => (
          <li key={b.id} className="flex items-center justify-between">{b.username}<Button variant="ghost" className="min-h-9 px-2 text-xs" onClick={() => run(() => api.unblock(b.id))}>{t('friends.unblock')}</Button></li>
        ))}</ul></Card>
      )}
    </div>
  );
}
