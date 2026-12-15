import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { Flag, Headset, MessagesSquare, Trash2 } from 'lucide-react';
import { Conversation } from '../components/Conversation';
import { ReportModal } from '../components/Chat';
import { Card, PageTitle, toast } from '../components/ui';
import { useAuth } from '../store/auth';
import { useT, errorKey } from '../lib/i18n';
import { ApiError } from '../lib/api';
import { useLounge, useSupportThread, useSupportUnread, type CommunityMessage } from '../hooks/useCommunity';

type Tab = 'lounge' | 'support';

/** Communauté : salon général de tous les joueurs + conversation privée avec l'administration. */
export default function Community() {
  const t = useT();
  const [tab, setTab] = useState<Tab>(() => (window.location.hash === '#support' ? 'support' : 'lounge'));
  useEffect(() => { window.history.replaceState(window.history.state, '', `#${tab}`); }, [tab]);
  const unread = useSupportUnread();
  const tabs: [Tab, typeof MessagesSquare, string, number][] = [
    ['lounge', MessagesSquare, t('community.lounge'), 0],
    ['support', Headset, t('community.support'), tab === 'support' ? 0 : unread],
  ];
  return (
    <div className="mx-auto flex max-w-2xl flex-col">
      <PageTitle>{t('community.title')}</PageTitle>
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1" role="tablist">
        {tabs.map(([k, Icon, label, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={clsx('relative flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition', tab === k ? 'bg-emerald text-night' : 'text-white/75')}>
            <Icon className="size-4" aria-hidden />{label}
            {n > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{n}</span>}
          </button>
        ))}
      </div>
      {tab === 'lounge' ? <Lounge /> : <Support />}
    </div>
  );
}

function Lounge() {
  const t = useT();
  const me = useAuth(s => s.me);
  const { messages, profiles, send, remove } = useLounge();
  const [target, setTarget] = useState<CommunityMessage | null>(null);
  const staff = me?.profile.role === 'admin' || me?.profile.role === 'moderator';
  return (
    <>
      <p className="mb-2 text-xs text-muted">{t('community.loungeIntro')}</p>
      <Card className="h-[calc(100dvh-17rem)] min-h-[22rem] p-3 lg:h-[calc(100dvh-14rem)]">
        <Conversation messages={messages} profiles={profiles} myId={me?.profile.id ?? null} onSend={send}
          placeholder={t('community.loungePlaceholder')} empty={t('community.loungeEmpty')} staffLabel={t('community.staff')}
          actions={m => (
            <>
              {m.sender_id !== me?.profile.id && !m.deleted_at && (
                <button onClick={() => setTarget(m)} className="opacity-60 hover:opacity-100" aria-label={t('chat.report')}><Flag className="size-3" /></button>
              )}
              {staff && !m.deleted_at && (
                <button aria-label={t('community.delete')} title={t('community.delete')} className="text-red-300 opacity-70 hover:opacity-100"
                  onClick={() => { if (confirm(t('community.deleteConfirm'))) void remove(m.id).catch(e => toast(t(errorKey((e as ApiError).code)), 'error')); }}>
                  <Trash2 className="size-3" />
                </button>
              )}
            </>
          )} />
      </Card>
      <ReportModal open={!!target} onClose={() => setTarget(null)} playerId={target?.sender_id ?? ''}
        name={target ? profiles[target.sender_id]?.username ?? '' : ''} />
    </>
  );
}

function Support() {
  const t = useT();
  const uid = useAuth(s => s.me?.profile.id ?? null);
  const { messages, profiles, send } = useSupportThread(uid, 'player');
  return (
    <>
      <p className="mb-2 text-xs text-muted">{t('community.supportIntro')}</p>
      <Card className="h-[calc(100dvh-17rem)] min-h-[22rem] p-3 lg:h-[calc(100dvh-14rem)]">
        <Conversation messages={messages} profiles={profiles} myId={uid} onSend={send} maxLength={1000}
          placeholder={t('community.supportPlaceholder')} empty={t('community.supportEmpty')} staffLabel={t('community.staff')} />
      </Card>
    </>
  );
}
