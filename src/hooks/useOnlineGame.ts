import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { db } from '../lib/supabase';
import { api, ApiError, type GameRow } from '../lib/api';
import { uuid } from '../lib/format';
import type { Reaction } from '../components/GameView';

export interface ChatMessage { id: string; sender_id: string; body: string; created_at: string }

/**
 * Synchronisation d'une partie en ligne.
 * - L'état affiché est toujours le dernier état CONFIRMÉ (version croissante).
 * - Reconnexion : recharge l'état confirmé avant de reprendre les mises à jour.
 * - Version manquante : rechargement complet.
 * - Chaque action porte un identifiant unique ; un renvoi après coupure est idempotent.
 */
export function useOnlineGame(gameId: string, myId: string | null) {
  const [game, setGame] = useState<GameRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<'roll' | 'move' | null>(null);
  const [connection, setConnection] = useState<'online' | 'reconnecting' | 'offline'>('online');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [away, setAway] = useState<Set<string>>(new Set());
  const [profiles, setProfiles] = useState<Record<string, { username: string; avatar_url: string | null }>>({});
  const versionRef = useRef(0);
  const channelRef = useRef<RealtimeChannel | null>(null);

  const accept = useCallback((row: Partial<GameRow> & { version: number; state: GameRow['state'] }) => {
    if (row.version < versionRef.current) return;
    versionRef.current = row.version;
    setGame(g => (g ? { ...g, ...row } as GameRow : (row as GameRow)));
  }, []);

  const reload = useCallback(async () => {
    const { data, error: e } = await db().from('games')
      .select('id, mode, state, version, status, turn_deadline, room_id, tournament_match_id').eq('id', gameId).single();
    if (e || !data) { setError(e?.code === 'PGRST116' ? 'forbidden' : 'network'); return; }
    versionRef.current = 0;
    accept(data as GameRow);
    setError(null);
  }, [gameId, accept]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await reload();
      const { data: gp } = await db().from('game_players').select('player_id, profiles(username, avatar_url)').eq('game_id', gameId);
      if (!alive) return;
      const map: typeof profiles = {};
      for (const r of (gp ?? []) as any[]) map[r.player_id] = r.profiles;
      setProfiles(map);
      const { data: msgs } = await db().from('game_messages').select('id, sender_id, body, created_at').eq('game_id', gameId).order('created_at').limit(100);
      if (alive) setMessages((msgs ?? []) as ChatMessage[]);
    })();

    const ch = db().channel(`game:${gameId}`, { config: { presence: { key: myId ?? 'anon' } } });
    ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` }, (payload) => {
      const row = payload.new as GameRow;
      if (row.version > versionRef.current + 1) { void reload(); return; } // version manquante
      accept(row);
    });
    ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'game_messages', filter: `game_id=eq.${gameId}` }, (payload) => {
      const m = payload.new as ChatMessage;
      setMessages(list => (list.some(x => x.id === m.id) ? list : [...list.slice(-199), m]));
    });
    ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'game_reactions', filter: `game_id=eq.${gameId}` }, (payload) => {
      const r = payload.new as { id: string; sender_id: string; emoji: string };
      setReactions(list => [...list.slice(-10), { id: r.id, playerId: r.sender_id, emoji: r.emoji }]);
      setTimeout(() => setReactions(list => list.filter(x => x.id !== r.id)), 2600);
    });
    ch.on('presence', { event: 'sync' }, () => {
      const present = new Set(Object.keys(ch.presenceState()));
      setGame(g => {
        if (g) setAway(new Set(g.state.players.filter(p => !present.has(p.id) && p.status === 'active').map(p => p.id)));
        return g;
      });
    });
    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        setConnection('online');
        await reload(); // état confirmé avant de reprendre
        if (myId) await ch.track({ at: Date.now() });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setConnection('reconnecting');
      else if (status === 'CLOSED') setConnection('offline');
    });
    channelRef.current = ch;

    const onOnline = () => { setConnection('reconnecting'); void reload().then(() => setConnection('online')); };
    const onOffline = () => setConnection('offline');
    const onVisible = () => { if (document.visibilityState === 'visible') void reload(); };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    const hb = setInterval(() => { void api.heartbeat(gameId).catch(() => {}); }, 20_000);
    return () => {
      alive = false;
      clearInterval(hb);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      void db().removeChannel(ch);
    };
  }, [gameId, myId, reload, accept]);

  const act = useCallback(async (action: { kind: 'roll' } | { kind: 'move'; token: number } | { kind: 'abandon' } | { kind: 'tick' }) => {
    if (!game) return { ok: false, error: 'not_loaded' };
    const requestId = uuid();
    const body = { gameId, requestId, expectedVersion: versionRef.current, action };
    if (action.kind === 'roll' || action.kind === 'move') setPending(action.kind);
    try {
      let res;
      try { res = await api.gameAction(body); }
      catch (e) {
        if (e instanceof ApiError && e.code !== 'network') throw e;
        await new Promise(r => setTimeout(r, 1200));
        res = await api.gameAction(body); // même requestId : idempotent
      }
      if (res.state) accept({ state: res.state, version: res.version, status: res.state.phase === 'finished' ? 'finished' : 'active' } as GameRow);
      if (res.ok) await reloadDeadline();
      return res;
    } catch (e) {
      return { ok: false, error: e instanceof ApiError ? e.code : 'network' };
    } finally {
      setPending(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, gameId, accept]);

  async function reloadDeadline() {
    const { data } = await db().from('games').select('turn_deadline, version').eq('id', gameId).single();
    if (data && data.version >= versionRef.current) setGame(g => (g ? { ...g, turn_deadline: data.turn_deadline } : g));
  }

  // Échéance dépassée : n'importe quel participant demande au serveur de l'appliquer (heure serveur).
  useEffect(() => {
    if (!game?.turn_deadline || game.status !== 'active') return;
    const due = new Date(game.turn_deadline).getTime() + 1500 - Date.now();
    const id = setTimeout(() => { void act({ kind: 'tick' }); }, Math.max(0, due));
    return () => clearTimeout(id);
  }, [game?.turn_deadline, game?.version, game?.status, act]);

  const sendMessage = useCallback(async (body: string) => {
    const { error: e } = await db().from('game_messages').insert({ game_id: gameId, sender_id: myId, body });
    if (e) throw new ApiError(/rate_limited|duplicate_message/.exec(e.message)?.[0] ?? 'generic');
  }, [gameId, myId]);

  const sendReaction = useCallback(async (emoji: string, target?: string) => {
    const { error: e } = await db().from('game_reactions').insert({ game_id: gameId, sender_id: myId, emoji, target_player_id: target ?? null });
    if (e) throw new ApiError(/rate_limited/.exec(e.message)?.[0] ?? 'generic');
  }, [gameId, myId]);

  return { game, error, pending, connection, messages, reactions, away, profiles, act, reload, sendMessage, sendReaction };
}
