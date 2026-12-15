import { useEffect, useRef, useState } from 'react';
import { Flag, MessageCircle, Send, ShieldBan } from 'lucide-react';
import { APP } from '../config';
import { useT, errorKey } from '../lib/i18n';
import { Avatar, Button, Modal, toast } from './ui';
import { api, ApiError } from '../lib/api';
import type { ChatMessage } from '../hooks/useOnlineGame';
import { useSettings } from '../store/settings';

export function ReactionBar({ onSend, disabled }: { onSend: (emoji: string) => void; disabled?: boolean }) {
  const t = useT();
  const enabled = useSettings(s => s.reactions);
  if (!enabled) return null;
  return (
    <div role="toolbar" aria-label={t('game.reactions')} className="flex gap-1 overflow-x-auto pb-1">
      {APP.reactions.map(e => (
        <button key={e} disabled={disabled} onClick={() => onSend(e)} aria-label={e}
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/5 text-xl transition hover:bg-white/10 active:scale-90 disabled:opacity-40">{e}</button>
      ))}
    </div>
  );
}

/**
 * Barre de chat toujours visible sous le plateau (téléphone) : dernier message reçu
 * ou invitation à écrire ; un toucher ouvre la discussion complète.
 */
export function ChatStrip({ messages, profiles, myId, unread, onOpen }: {
  messages: ChatMessage[]; profiles: Record<string, { username: string; avatar_url: string | null }>;
  myId: string | null; unread: number; onOpen: () => void;
}) {
  const t = useT();
  const last = messages[messages.length - 1];
  const who = last ? (last.sender_id === myId ? t('chat.you') : profiles[last.sender_id]?.username ?? '?') : null;
  return (
    <button type="button" onClick={onOpen} aria-label={t('game.chat')}
      className={`flex min-h-12 w-full items-center gap-2 rounded-xl border px-3 text-left text-sm transition active:scale-[.99] lg:hidden ${unread ? 'border-emerald/60 bg-emerald/10' : 'border-white/10 bg-white/5'}`}>
      <MessageCircle className="size-5 shrink-0 text-emerald" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        {last ? <><span className="font-semibold">{who} : </span><span className="text-white/80">{last.body}</span></>
          : <span className="text-muted">{t('chat.write')}</span>}
      </span>
      {unread > 0 && <span className="grid min-w-6 place-items-center rounded-full bg-emerald px-1.5 text-xs font-bold text-night">{unread}</span>}
    </button>
  );
}

export function ChatPanel({ messages, myId, profiles, onSend, gameId }: {
  messages: ChatMessage[]; myId: string | null; gameId: string;
  profiles: Record<string, { username: string; avatar_url: string | null }>; onSend: (body: string) => Promise<void>;
}) {
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<ChatMessage | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try { await onSend(body); setText(''); }
    catch (err) { toast(t(errorKey(err instanceof ApiError ? err.code : 'generic')), 'error'); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1" aria-live="polite">
        {messages.length === 0 && <p className="py-6 text-center text-sm text-muted">{t('chat.empty')}</p>}
        {messages.map(m => {
          const p = profiles[m.sender_id];
          const mine = m.sender_id === myId;
          return (
            <div key={m.id} className={`group flex items-start gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
              <Avatar url={p?.avatar_url} name={p?.username ?? '?'} size={28} />
              <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${mine ? 'bg-emerald/20' : 'bg-white/5'}`}>
                <div className="flex items-baseline gap-2 text-[11px] text-muted">
                  <span className="font-semibold text-white/80">{p?.username ?? '?'}</span>
                  <time>{new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                  {!mine && (
                    <button onClick={() => setTarget(m)} className="ml-1 opacity-60 hover:opacity-100" aria-label={t('chat.report')}>
                      <Flag className="size-3" />
                    </button>
                  )}
                </div>
                <p className="break-words">{m.body}</p>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} className="mt-2 flex gap-2">
        <input value={text} onChange={e => setText(e.target.value.slice(0, 300))} placeholder={t('chat.placeholder')} aria-label={t('chat.placeholder')}
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-night-2 px-3 text-sm outline-none focus:border-emerald" />
        <Button type="submit" loading={busy} aria-label={t('chat.send')} className="px-3"><Send className="size-4" /></Button>
      </form>
      <ReportModal open={!!target} onClose={() => setTarget(null)} playerId={target?.sender_id ?? ''} messageId={target?.id} gameId={gameId}
        name={target ? profiles[target.sender_id]?.username ?? '' : ''} />
    </div>
  );
}

export function ReportModal({ open, onClose, playerId, messageId, gameId, name }: {
  open: boolean; onClose: () => void; playerId: string; messageId?: string; gameId?: string; name: string;
}) {
  const t = useT();
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const reasons = ['spam', 'insult', 'cheating', 'inappropriate_name', 'other'] as const;
  return (
    <Modal open={open} onClose={onClose} title={`${t('report.title')} — ${name}`}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {reasons.map(r => (
            <button key={r} onClick={() => setReason(r)} className={`min-h-11 rounded-xl border px-3 text-sm ${reason === r ? 'border-gold bg-gold/10' : 'border-white/10'}`}>
              {t(`report.${r}` as never)}
            </button>
          ))}
        </div>
        <textarea value={details} onChange={e => setDetails(e.target.value.slice(0, 500))} rows={3}
          className="w-full rounded-xl border border-white/10 bg-night-2 p-3 text-sm" aria-label="Détails" />
        <div className="flex gap-2">
          <Button variant="danger" className="flex-1" loading={busy} onClick={async () => {
            setBusy(true);
            try { await api.report(playerId, reason, details || undefined, messageId, gameId); toast(t('report.sent'), 'success'); onClose(); }
            catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setBusy(false); }
          }}><Flag className="size-4" />{t('report.title')}</Button>
          <Button variant="ghost" onClick={async () => {
            try { await api.block(playerId); toast(t('chat.block'), 'success'); onClose(); } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); }
          }}><ShieldBan className="size-4" />{t('chat.block')}</Button>
        </div>
      </div>
    </Modal>
  );
}
