import { useCallback, useEffect, useRef, useState } from 'react';
import { db, supabase } from '../lib/supabase';
import { rpc, ApiError } from '../lib/api';
import { useAuth } from '../store/auth';

export interface Profile { username: string; avatar_url: string | null; role?: string }
export interface CommunityMessage {
  id: string; sender_id: string; body: string; created_at: string;
  deleted_at?: string | null; from_staff?: boolean; read_at?: string | null;
}

/** Cache partagé des profils (nom + avatar) des auteurs de messages. */
const profileCache: Record<string, Profile> = {};
async function ensureProfiles(ids: string[]) {
  const missing = [...new Set(ids)].filter(id => !profileCache[id]);
  if (!missing.length) return;
  const { data } = await db().from('profiles').select('id, username, avatar_url, role').in('id', missing);
  for (const p of (data ?? []) as (Profile & { id: string })[]) profileCache[p.id] = p;
}

/** Salon général : 150 derniers messages + arrivée en temps réel. */
export function useLounge() {
  const [messages, setMessages] = useState<CommunityMessage[] | null>(null);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await db().from('lounge_messages').select('id, sender_id, body, created_at, deleted_at')
      .order('created_at', { ascending: false }).limit(150);
    if (e) { setError('generic'); return; }
    const list = ((data ?? []) as CommunityMessage[]).reverse();
    await ensureProfiles(list.map(m => m.sender_id));
    setProfiles({ ...profileCache }); setMessages(list); setError(null);
  }, []);

  useEffect(() => {
    void load();
    if (!supabase) return;
    const ch = supabase.channel(`lounge:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lounge_messages' }, async (p) => {
        const m = p.new as CommunityMessage;
        await ensureProfiles([m.sender_id]); setProfiles({ ...profileCache });
        setMessages(list => (list && !list.some(x => x.id === m.id) ? [...list.slice(-199), m] : list));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'lounge_messages' }, (p) => {
        const m = p.new as CommunityMessage;
        setMessages(list => list?.map(x => (x.id === m.id ? { ...x, ...m } : x)) ?? list);
      })
      .subscribe();
    // Au retour sur l'onglet : on recharge (messages manqués, suppressions de modération).
    const vis = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { void supabase!.removeChannel(ch); document.removeEventListener('visibilitychange', vis); };
  }, [load]);

  const send = useCallback(async (body: string) => {
    const uid = useAuth.getState().session?.user.id;
    const { data, error: e } = await db().from('lounge_messages').insert({ sender_id: uid, body }).select('id, sender_id, body, created_at, deleted_at').single();
    if (e) throw new ApiError(/rate_limited|duplicate_message|forbidden|account_suspended/.exec(e.message)?.[0] ?? 'generic');
    await ensureProfiles([uid!]); setProfiles({ ...profileCache });
    setMessages(list => (list && !list.some(x => x.id === (data as CommunityMessage).id) ? [...list, data as CommunityMessage] : list));
  }, []);

  const remove = useCallback(async (id: string) => {
    await rpc('mod_delete_lounge_message', { p_message: id });
    setMessages(list => list?.map(x => (x.id === id ? { ...x, deleted_at: new Date().toISOString() } : x)) ?? list);
  }, []);

  return { messages, profiles, error, reload: load, send, remove };
}

/** Conversation de support d'un joueur (le joueur lui-même, ou un membre de l'équipe qui l'ouvre). */
export function useSupportThread(playerId: string | null, viewer: 'player' | 'staff') {
  const [messages, setMessages] = useState<CommunityMessage[] | null>(null);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const active = useRef(true);

  const markRead = useCallback(() => {
    if (!playerId) return;
    void rpc('mark_support_read', viewer === 'staff' ? { p_player: playerId } : {}).catch(() => {});
  }, [playerId, viewer]);

  const load = useCallback(async () => {
    if (!playerId) return;
    const { data } = await db().from('support_messages').select('id, sender_id, body, created_at, from_staff, read_at')
      .eq('player_id', playerId).order('created_at', { ascending: true }).limit(300);
    const list = (data ?? []) as CommunityMessage[];
    await ensureProfiles(list.map(m => m.sender_id).concat(playerId));
    if (!active.current) return;
    setProfiles({ ...profileCache }); setMessages(list); markRead();
  }, [playerId, markRead]);

  useEffect(() => {
    active.current = true; setMessages(null);
    void load();
    if (!supabase || !playerId) return;
    const ch = supabase.channel(`support:${playerId}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages', filter: `player_id=eq.${playerId}` }, async (p) => {
        const m = p.new as CommunityMessage;
        await ensureProfiles([m.sender_id]); setProfiles({ ...profileCache });
        setMessages(list => (list && !list.some(x => x.id === m.id) ? [...list, m] : list));
        markRead();
      })
      .subscribe();
    return () => { active.current = false; void supabase!.removeChannel(ch); };
  }, [playerId, load, markRead]);

  const send = useCallback(async (body: string) => {
    const id = await rpc<string>('send_support_message', viewer === 'staff' ? { p_body: body, p_player: playerId } : { p_body: body });
    const uid = useAuth.getState().session!.user.id;
    await ensureProfiles([uid]); setProfiles({ ...profileCache });
    const m: CommunityMessage = { id, sender_id: uid, body: body.trim(), created_at: new Date().toISOString(), from_staff: viewer === 'staff' };
    setMessages(list => (list && !list.some(x => x.id === id) ? [...list, m] : list));
  }, [playerId, viewer]);

  return { messages, profiles, send, reload: load };
}

/** Nombre de réponses de l'équipe non lues (badge de l'en-tête), en temps réel. */
export function useSupportUnread() {
  const uid = useAuth(s => s.session?.user.id);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!supabase || !uid) return;
    const refresh = () => void db().from('support_messages').select('id', { count: 'exact', head: true })
      .eq('player_id', uid).eq('from_staff', true).is('read_at', null).then(({ count: c }) => setCount(c ?? 0));
    refresh();
    const ch = supabase.channel(`support-unread:${uid}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages', filter: `player_id=eq.${uid}` }, refresh)
      .subscribe();
    return () => { void supabase!.removeChannel(ch); };
  }, [uid]);
  return count;
}
