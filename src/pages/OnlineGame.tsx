import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useOnlineGame } from '../hooks/useOnlineGame';
import { useAuth } from '../store/auth';
import { useT, errorKey } from '../lib/i18n';
import { GameView } from '../components/GameView';
import { ChatPanel, ChatStrip, ReactionBar } from '../components/Chat';
import { play, vibrate } from '../lib/sound';
import { GameResult, type ResultRow } from '../components/GameResult';
import { ErrorBox, Modal, Spinner, toast } from '../components/ui';
import { db } from '../lib/supabase';
import { api, ApiError } from '../lib/api';
import { usePresenceStore } from '../hooks/usePresence';
import { useUpdateGate } from '../hooks/useUpdateGate';

export default function OnlineGame() {
  const { id } = useParams();
  const t = useT();
  const nav = useNavigate();
  const uid = useAuth(s => s.session?.user.id ?? null);
  const g = useOnlineGame(id!, uid);
  const [chatOpen, setChatOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  const [rows, setRows] = useState<ResultRow[] | null>(null);
  const [againBusy, setAgainBusy] = useState(false);
  const finished = g.game?.state.phase === 'finished';
  useUpdateGate(!finished && !!g.game);

  useEffect(() => { usePresenceStore.getState().setMine(finished ? 'online' : 'ingame'); return () => usePresenceStore.getState().setMine('online'); }, [finished]);
  useEffect(() => { if (chatOpen) setSeen(g.messages.length); }, [chatOpen, g.messages.length]);
  // Nouveau message d'un autre joueur : petit son (et vibration légère) si le chat est fermé.
  const lastMsg = g.messages[g.messages.length - 1];
  useEffect(() => {
    if (!lastMsg || lastMsg.sender_id === uid || chatOpen) return;
    if (Date.now() - new Date(lastMsg.created_at).getTime() > 15000) return; // anciens messages au chargement
    play('message'); vibrate('tick');
  }, [lastMsg?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Résultat officiel : lu depuis game_players après clôture serveur.
  useEffect(() => {
    if (!finished) return;
    let tries = 0;
    const load = async () => {
      const { data } = await db().from('game_players').select('player_id, placement, abandoned, points_gained, xp_gained, rating_delta, profiles(username, avatar_url)').eq('game_id', id!);
      if (data?.every((r: any) => r.placement != null)) {
        setRows(data.map((r: any) => ({ id: r.player_id, name: r.profiles.username, avatar: r.profiles.avatar_url, placement: r.placement,
          points: r.points_gained, xp: r.xp_gained, rating: r.rating_delta, abandoned: r.abandoned })));
        void useAuth.getState().refresh();
      } else if (tries++ < 10) setTimeout(load, 800);
    };
    void load();
  }, [finished, id]);

  if (g.error) return <ErrorBox code={g.error} onRetry={g.reload} />;
  if (!g.game) return <Spinner />;
  const state = g.game.state;
  const avatars = Object.fromEntries(Object.entries(g.profiles).map(([k, v]) => [k, v?.avatar_url ?? null]));
  const deadline = g.game.turn_deadline ? new Date(g.game.turn_deadline).getTime() : null;

  const report = (res: { ok: boolean; error?: string }) => {
    if (!res.ok && res.error && res.error !== 'stale_version') toast(t(errorKey(res.error)), res.error === 'turn_expired' ? 'info' : 'error');
  };
  const chat = <ChatPanel messages={g.messages} myId={uid} profiles={g.profiles} onSend={g.sendMessage} gameId={id!} />;

  return (
    <>
      <GameView
        state={state} myId={uid} pending={g.pending} deadline={deadline}
        onRoll={() => void g.act({ kind: 'roll' }).then(report)}
        onMove={(token) => void g.act({ kind: 'move', token }).then(report)}
        onLeave={() => { if (confirm(t('game.leaveConfirm'))) void g.act({ kind: 'abandon' }).then(() => nav('/lobby')); }}
        avatars={avatars} away={g.away} reactions={g.reactions} connection={g.connection}
        onOpenChat={() => setChatOpen(true)} unreadChat={Math.max(0, g.messages.length - seen)}
        reactionSlot={<ReactionBar onSend={(e) => void g.sendReaction(e).catch(err => toast(t(errorKey((err as ApiError).code)), 'error'))} />}
        chatSlot={<>
          <div className="hidden h-80 lg:block">{chat}</div>
          <ChatStrip messages={g.messages} profiles={g.profiles} myId={uid} unread={Math.max(0, g.messages.length - seen)} onOpen={() => setChatOpen(true)} />
        </>}
      />
      <Modal open={chatOpen} onClose={() => setChatOpen(false)} title={t('game.chat')}>
        <div className="h-[60vh]">{chat}</div>
      </Modal>
      {finished && rows && (
        <GameResult state={state} myId={uid} rows={rows} official againPending={againBusy}
          againLabel={g.game.room_id ? t('result.rematchAsk') : t('result.again')}
          onAgain={async () => {
            setAgainBusy(true);
            try {
              if (g.game!.room_id) {
                // Revanche : nouvelle salle ; chaque participant doit accepter l'invitation.
                const room = await api.createRoom(g.game!.mode, state.players.length);
                await Promise.all(state.players.filter(p => p.id !== uid).map(p => api.inviteToRoom(room.id, p.id).catch(() => {})));
                toast(t('result.rematchWait'));
                nav(`/room/${room.id}`);
              } else nav('/play');
            } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setAgainBusy(false); }
          }}
          onDetails={() => nav('/profile#history')} onLobby={() => nav('/lobby')} />
      )}
    </>
  );
}
