import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { clsx } from 'clsx';
import { db } from '../lib/supabase';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { Button, EmptyState, PageTitle, Spinner } from '../components/ui';
import { notificationText, type Notification } from '../hooks/useNotifications';
import { dateFmt } from '../lib/format';
import { useSettings } from '../store/settings';

export default function Notifications() {
  const t = useT();
  const nav = useNavigate();
  const lang = useSettings(s => s.language);
  const [items, setItems] = useState<Notification[] | null>(null);
  const load = () => { void db().from('notifications').select('*').order('created_at', { ascending: false }).limit(100).then(({ data }) => setItems((data ?? []) as Notification[])); };
  useEffect(load, []);
  const open = async (n: Notification) => {
    if (!n.read_at) await api.markRead([n.id]).catch(() => {});
    const p = n.payload;
    if (p.room_id) nav(`/room/${p.room_id}`);
    else if (p.game_id) nav('/profile#history');
    else if (p.tournament_id) nav(`/tournaments/${p.tournament_id}`);
    else if (n.type.startsWith('friend')) nav('/friends');
    else if (n.type === 'support_reply') nav('/community#support');
    else load();
  };
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle right={<Button variant="ghost" onClick={async () => { await api.markRead(); load(); }}>{t('notif.markAll')}</Button>}>{t('notif.title')}</PageTitle>
      {!items ? <Spinner /> : items.length === 0 ? <EmptyState icon={<Bell className="size-8" />} text={t('notif.empty')} /> : (
        <ul className="space-y-2">
          {items.map(n => (
            <li key={n.id}>
              <button onClick={() => open(n)} className={clsx('card flex w-full items-start gap-3 p-3 text-left', !n.read_at && 'ring-1 ring-emerald/40')}>
                {!n.read_at && <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-emerald" aria-label="non lue" />}
                <span className="flex-1 text-sm">{notificationText(n)}</span>
                <time className="shrink-0 text-xs text-muted">{dateFmt(n.created_at, lang)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
