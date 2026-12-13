import { useEffect } from 'react';
import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import { useAuth } from '../store/auth';
import { useSettings } from '../store/settings';

export type Presence = 'online' | 'ingame' | 'offline';
export const usePresenceStore = create<{ map: Record<string, Presence>; mine: Presence; setMine: (p: Presence) => void }>((set) => ({
  map: {}, mine: 'online', setMine: (mine) => set({ mine }),
}));

/** Présence en temps réel (Realtime Presence). Masquée si le joueur l'a désactivée dans la confidentialité. */
export function usePresence() {
  const uid = useAuth(s => s.session?.user.id);
  const show = useSettings(s => s.showOnline);
  const mine = usePresenceStore(s => s.mine);
  useEffect(() => {
    if (!supabase || !uid) return;
    const ch = supabase.channel('presence:lobby', { config: { presence: { key: uid } } });
    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState<{ status: Presence }>();
      const map: Record<string, Presence> = {};
      for (const [k, v] of Object.entries(state)) map[k] = v[0]?.status ?? 'online';
      usePresenceStore.setState({ map });
    });
    ch.subscribe(async (s) => { if (s === 'SUBSCRIBED' && show) await ch.track({ status: mine }); });
    const touch = setInterval(() => { void supabase!.rpc('touch_presence'); }, 60_000);
    return () => { clearInterval(touch); void supabase!.removeChannel(ch); };
  }, [uid, show, mine]);
}
