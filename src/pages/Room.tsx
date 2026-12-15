import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Copy, Share2, Crown, Check, X, UserPlus, LogOut } from 'lucide-react';
import { db } from '../lib/supabase';
import { api, ApiError, type PublicPlayer } from '../lib/api';
import { useAuth } from '../store/auth';
import { useT, errorKey } from '../lib/i18n';
import { Avatar, Button, Card, ErrorBox, Modal, PageTitle, Spinner, toast } from '../components/ui';
import { APP } from '../config';
import { mmss } from '../lib/format';

interface Room { id: string; code: string; host_id: string; mode: 'duel' | 'classic'; max_players: number; status: string; game_id: string | null; expires_at: string }
interface Member { player_id: string; status: string; invited: boolean; profiles: { username: string; avatar_url: string | null } }

export default function RoomPage() {
  const { id } = useParams();
  const t = useT();
  const nav = useNavigate();
  const uid = useAuth(s => s.session?.user.id);
  const [room, setRoom] = useState<Room | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    const { data: r, error: e } = await db().from('game_rooms').select('*').eq('id', id!).single();
    if (e || !r) { setError('room_not_found'); return; }
    setRoom(r as Room);
    if (r.status === 'started' && r.game_id) { nav(`/game/${r.game_id}`, { replace: true }); return; }
    const { data: m } = await db().from('room_members').select('player_id, status, invited, profiles(username, avatar_url)').eq('room_id', id!).order('joined_at');
    setMembers((m ?? []) as unknown as Member[]);
  }, [id, nav]);

  useEffect(() => {
    void load();
    const ch = db().channel(`room:${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${id}` }, () => void load())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'game_rooms', filter: `id=eq.${id}` }, () => void load())
      .subscribe();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(tick); void db().removeChannel(ch); };
  }, [id, load]);

  if (error) return <ErrorBox code={error} onRetry={() => nav('/play?private=1')} />;
  if (!room) return <Spinner />;
  const isHost = room.host_id === uid;
  const accepted = members.filter(m => m.status === 'accepted');
  const pending = members.filter(m => m.status === 'pending' && !m.invited);
  const invited = members.filter(m => m.status === 'pending' && m.invited);
  const me = members.find(m => m.player_id === uid);
  const link = `${window.location.origin}${APP.base}join/${room.code}`;
  const left = new Date(room.expires_at).getTime() - now;
  const canStart = isHost && accepted.length >= 2 && (room.mode !== 'duel' || accepted.length === 2);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); await load(); } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setBusy(false); }
  };

  if (room.status === 'expired' || left <= 0) return <ErrorBox code="room_expired" onRetry={() => nav('/play?private=1')} />;
  if (room.status === 'closed') return <ErrorBox code="room_not_found" onRetry={() => nav('/play?private=1')} />;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageTitle>{t(room.mode === 'duel' ? 'mode.duel' : 'mode.classic')}</PageTitle>
      <Card className="text-center">
        <div className="text-xs uppercase tracking-widest text-muted">{t('room.code')}</div>
        <div className="my-2 font-mono text-5xl font-black tracking-[0.3em] text-gold" aria-label={room.code.split('').join(' ')}>{room.code}</div>
        <div className="text-xs text-muted">{t('room.expiresIn', { t: mmss(left) })}</div>
        <a href={`https://wa.me/?text=${encodeURIComponent(t('room.whatsappText', { code: room.code, link }))}`} target="_blank" rel="noopener noreferrer"
          className="mx-auto mt-4 flex min-h-12 w-full max-w-xs items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 font-bold text-[#062b16] shadow-lg transition hover:brightness-110 active:scale-[.98]">
          <WhatsAppIcon />{t('room.whatsapp')}
        </a>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button variant="ghost" onClick={() => { void navigator.clipboard.writeText(room.code); toast(t('room.copied'), 'success'); }}><Copy className="size-4" />{t('room.copy')}</Button>
          <Button variant="ghost" onClick={async () => {
            if (navigator.share) await navigator.share({ title: 'LUDO ARENA', text: `${t('room.code')} : ${room.code}`, url: link }).catch(() => {});
            else { await navigator.clipboard.writeText(link); toast(t('room.copied'), 'success'); }
          }}><Share2 className="size-4" />{t('room.share')}</Button>
          <Button variant="ghost" onClick={() => setInviteOpen(true)}><UserPlus className="size-4" />{t('room.invite')}</Button>
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 font-bold">{t('room.players')} ({accepted.length}/{room.max_players})</h2>
        <ul className="space-y-2">
          {accepted.map(m => (
            <li key={m.player_id} className="flex items-center gap-3">
              <Avatar url={m.profiles.avatar_url} name={m.profiles.username} size={36} />
              <span className="flex-1 truncate font-medium">{m.profiles.username}</span>
              {m.player_id === room.host_id && <span className="flex items-center gap-1 text-xs text-gold"><Crown className="size-4" />{t('room.host')}</span>}
            </li>
          ))}
          {Array.from({ length: Math.max(0, room.max_players - accepted.length) }, (_, i) => (
            <li key={`e${i}`} className="flex h-9 items-center gap-3 text-muted"><div className="size-9 rounded-full border-2 border-dashed border-white/15" />…</li>
          ))}
        </ul>
        {invited.length > 0 && <p className="mt-3 text-xs text-muted">{t('room.invite')} : {invited.map(m => m.profiles.username).join(', ')}</p>}
      </Card>

      {isHost && pending.length > 0 && (
        <Card>
          <h2 className="mb-3 font-bold">{t('room.pending')}</h2>
          <ul className="space-y-2">
            {pending.map(m => (
              <li key={m.player_id} className="flex items-center gap-3">
                <Avatar url={m.profiles.avatar_url} name={m.profiles.username} size={36} />
                <span className="flex-1 truncate">{m.profiles.username}</span>
                <Button className="px-3" disabled={busy} onClick={() => run(() => api.respondMember(room.id, m.player_id, true))} aria-label={t('room.accept')}><Check className="size-4" /></Button>
                <Button variant="ghost" className="px-3" disabled={busy} onClick={() => run(() => api.respondMember(room.id, m.player_id, false))} aria-label={t('room.reject')}><X className="size-4" /></Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!isHost && me?.status === 'pending' && me.invited && (
        <Button className="w-full" loading={busy} onClick={() => run(() => api.acceptInvite(room.id))}>{t('room.accept')}</Button>
      )}
      {!isHost && me?.status === 'pending' && !me.invited && <p className="text-center text-sm text-muted">{t('room.waitAccept')}</p>}
      {!isHost && me?.status === 'accepted' && <p className="text-center text-sm text-muted">{t('room.waitHost')}</p>}
      {me?.status === 'rejected' && <ErrorBox code="join_refused" />}

      <div className="flex gap-2">
        {isHost && <Button variant="gold" className="h-12 flex-1" disabled={!canStart} loading={busy}
          onClick={() => run(async () => { const r = await api.startRoom(room.id); nav(`/game/${r.gameId}`); })}>{t('room.start')}</Button>}
        <Button variant="ghost" className="h-12" onClick={async () => { await api.leaveRoom(room.id).catch(() => {}); nav('/lobby'); }}><LogOut className="size-4" />{t('room.leave')}</Button>
      </div>
      <InviteFriends open={inviteOpen} onClose={() => setInviteOpen(false)} roomId={room.id} exclude={new Set(members.map(m => m.player_id))} />
    </div>
  );
}

function InviteFriends({ open, onClose, roomId, exclude }: { open: boolean; onClose: () => void; roomId: string; exclude: Set<string> }) {
  const t = useT();
  const [friends, setFriends] = useState<PublicPlayer[] | null>(null);
  useEffect(() => { if (open) void api.friends().then(setFriends).catch(() => setFriends([])); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={t('room.invite')}>
      {!friends ? <Spinner /> : friends.length === 0 ? <p className="text-sm text-muted">{t('friends.none')}</p> : (
        <ul className="space-y-2">
          {friends.filter(f => !exclude.has(f.id)).map(f => (
            <li key={f.id} className="flex items-center gap-3">
              <Avatar url={f.avatar_url} name={f.username} size={34} /><span className="flex-1 truncate">{f.username}</span>
              <Button className="px-3" onClick={async () => {
                try { await api.inviteToRoom(roomId, f.id); toast(t('friends.invite'), 'success'); } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); }
              }}>{t('friends.invite')}</Button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** Logo WhatsApp (tracé simple, monochrome). */
function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.6 0-3.1-.4-4.4-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.6-.3Z" />
    </svg>
  );
}
