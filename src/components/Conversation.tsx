import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Send, ShieldCheck } from 'lucide-react';
import { Avatar, Button, Spinner, toast } from './ui';
import { useT, errorKey } from '../lib/i18n';
import { ApiError } from '../lib/api';
import type { CommunityMessage, Profile } from '../hooks/useCommunity';

/** Fil de discussion générique (salon, support) : bulles, heure, auteur, zone d'écriture en bas. */
export function Conversation({ messages, profiles, myId, onSend, maxLength = 300, placeholder, empty, actions, staffLabel }: {
  messages: CommunityMessage[] | null; profiles: Record<string, Profile>; myId: string | null;
  onSend: (body: string) => Promise<void>; maxLength?: number; placeholder: string; empty: ReactNode;
  actions?: (m: CommunityMessage) => ReactNode; staffLabel?: string;
}) {
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages?.length]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim(); if (!body || busy) return;
    setBusy(true);
    try { await onSend(body); setText(''); }
    catch (err) { toast(t(errorKey(err instanceof ApiError ? err.code : 'generic')), 'error'); }
    finally { setBusy(false); }
  }

  let lastDay = '';
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-1 py-2" aria-live="polite">
        {!messages ? <Spinner /> : messages.length === 0 ? <div className="py-10 text-center text-sm text-muted">{empty}</div> : messages.map(m => {
          const p = profiles[m.sender_id];
          const mine = m.sender_id === myId;
          const staff = m.from_staff || (staffLabel && p?.role && p.role !== 'player');
          const d = new Date(m.created_at);
          const day = d.toLocaleDateString();
          const sep = day !== lastDay ? (lastDay = day) : null;
          return (
            <div key={m.id}>
              {sep && <div className="my-2 text-center text-[11px] text-muted">{d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div>}
              <div className={`group flex items-start gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                <Avatar url={p?.avatar_url} name={p?.username ?? '?'} size={30} />
                <div className={`max-w-[78%] rounded-2xl px-3 py-2 text-sm ${m.deleted_at ? 'bg-red-500/10 opacity-60' : mine ? 'bg-emerald/20' : staff ? 'bg-ludo-blue/20 ring-1 ring-ludo-blue/40' : 'bg-white/5'}`}>
                  <div className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-muted">
                    <span className="font-semibold text-white/85">{p?.username ?? '?'}</span>
                    {staff && staffLabel && <span className="inline-flex items-center gap-0.5 font-semibold text-sky-300"><ShieldCheck className="size-3" />{staffLabel}</span>}
                    <time dateTime={m.created_at}>{d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                    {actions?.(m)}
                  </div>
                  <p className={`whitespace-pre-wrap break-words ${m.deleted_at ? 'line-through' : ''}`}>{m.body}</p>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} className="flex gap-2 border-t border-white/10 pt-2">
        <textarea value={text} rows={1} placeholder={placeholder} aria-label={placeholder}
          onChange={e => setText(e.target.value.slice(0, maxLength))}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(e); } }}
          className="max-h-28 min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-white/10 bg-night-2 px-3 py-2.5 text-sm outline-none focus:border-emerald" />
        <Button type="submit" loading={busy} disabled={!text.trim()} aria-label={t('chat.send')} className="px-3"><Send className="size-4" /></Button>
      </form>
    </div>
  );
}
