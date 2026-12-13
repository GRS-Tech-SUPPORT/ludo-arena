import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../store/auth';
import { toast } from '../components/ui';
import { translate, type TKey } from '../lib/i18n';
import { useSettings } from '../store/settings';

export interface Notification { id: string; type: string; payload: Record<string, any>; read_at: string | null; created_at: string }

export function notificationText(n: Notification) {
  const lang = useSettings.getState().language;
  return translate(lang, `notif.${n.type}` as TKey, Object.fromEntries(Object.entries(n.payload ?? {}).map(([k, v]) => [k, String(v)])));
}

/** Compteur de non-lus en temps réel + toast à l'arrivée. */
export function useNotificationsLive() {
  const uid = useAuth(s => s.session?.user.id);
  const initial = useAuth(s => s.me?.unread ?? 0);
  const [unread, setUnread] = useState(initial);
  useEffect(() => setUnread(initial), [initial]);
  useEffect(() => {
    if (!supabase || !uid) return;
    const ch = supabase.channel(`notif:${uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, (p) => {
        setUnread(u => u + 1);
        if (useSettings.getState().notifications) toast(notificationText(p.new as Notification));
        if ((p.new as Notification).type === 'game_result' || (p.new as Notification).type === 'reward') void useAuth.getState().refresh();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, () => {
        void supabase!.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', uid).is('read_at', null)
          .then(({ count }) => setUnread(count ?? 0));
      })
      .subscribe();
    return () => { void supabase!.removeChannel(ch); };
  }, [uid]);
  return unread;
}
