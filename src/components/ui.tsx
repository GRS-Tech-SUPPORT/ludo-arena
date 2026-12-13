import { clsx } from 'clsx';
import { Loader2, AlertTriangle, X } from 'lucide-react';
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { create } from 'zustand';
import { AnimatePresence, motion } from 'framer-motion';
import { useT, errorKey } from '../lib/i18n';

type Variant = 'primary' | 'gold' | 'ghost' | 'danger' | 'outline';
export function Button({ variant = 'primary', loading, className, children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={clsx(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-emerald text-night hover:bg-emerald/90',
        variant === 'gold' && 'bg-gold text-night hover:bg-gold/90',
        variant === 'ghost' && 'bg-white/5 text-white hover:bg-white/10',
        variant === 'outline' && 'border border-white/15 text-white hover:bg-white/5',
        variant === 'danger' && 'bg-red-500/90 text-white hover:bg-red-500',
        className,
      )}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export const Card = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={clsx('card p-4 sm:p-5', className)}>{children}</div>
);

export function Spinner({ label }: { label?: string }) {
  const t = useT();
  return (
    <div role="status" className="flex flex-col items-center justify-center gap-3 py-10 text-muted">
      <Loader2 className="size-7 animate-spin text-emerald" aria-hidden />
      <span className="text-sm">{label ?? t('common.loading')}</span>
    </div>
  );
}

export function Avatar({ url, name, size = 40, ring }: { url?: string | null; name: string; size?: number; ring?: string }) {
  const initials = name.slice(0, 2).toUpperCase();
  return url ? (
    <img src={url} alt="" width={size} height={size} referrerPolicy="no-referrer" loading="lazy"
      className={clsx('shrink-0 rounded-full object-cover', ring)} style={{ width: size, height: size }} />
  ) : (
    <div aria-hidden className={clsx('grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-slate-600 to-slate-800 font-bold', ring)}
      style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials}</div>
  );
}

export function EmptyState({ icon, text, action }: { icon?: ReactNode; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/10 px-4 py-10 text-center text-muted">
      {icon}<p className="max-w-sm text-sm">{text}</p>{action}
    </div>
  );
}

export function ErrorBox({ code, onRetry }: { code: string; onRetry?: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-6 text-center">
      <AlertTriangle className="size-6 text-red-400" aria-hidden />
      <p className="text-sm">{t(errorKey(code))}</p>
      {onRetry && <Button variant="ghost" onClick={onRetry}>{t('common.retry')}</Button>}
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const t = useT();
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-modal="true" aria-label={title}
            className="card safe-bottom max-h-[90vh] w-full overflow-y-auto rounded-b-none p-5 sm:max-w-md sm:rounded-b-[1.25rem]"
            initial={{ y: 40 }} animate={{ y: 0 }} exit={{ y: 40 }} onClick={e => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">{title}</h2>
              <button onClick={onClose} aria-label={t('common.close')} className="rounded-lg p-2 hover:bg-white/10"><X className="size-5" /></button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------- Toasts ----------
interface Toast { id: number; text: string; tone: 'info' | 'error' | 'success' }
export const useToasts = create<{ items: Toast[]; push: (text: string, tone?: Toast['tone']) => void; drop: (id: number) => void }>((set) => ({
  items: [],
  push: (text, tone = 'info') => {
    const id = Date.now() + Math.random();
    set(s => ({ items: [...s.items.slice(-3), { id, text, tone }] }));
    setTimeout(() => set(s => ({ items: s.items.filter(i => i.id !== id) })), 3500);
  },
  drop: (id) => set(s => ({ items: s.items.filter(i => i.id !== id) })),
}));
export const toast = (text: string, tone?: Toast['tone']) => useToasts.getState().push(text, tone);

export function Toasts() {
  const items = useToasts(s => s.items);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3 safe-top">
      <AnimatePresence>
        {items.map(i => (
          <motion.div key={i.id} initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className={clsx('pointer-events-auto rounded-xl px-4 py-2.5 text-sm font-medium shadow-xl',
              i.tone === 'error' ? 'bg-red-500 text-white' : i.tone === 'success' ? 'bg-emerald text-night' : 'bg-night-3 text-white')}>
            {i.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
      <span className="text-sm">{label}</span>
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={clsx('relative h-7 w-12 rounded-full transition', checked ? 'bg-emerald' : 'bg-white/15')}>
        <span className={clsx('absolute top-1 size-5 rounded-full bg-white transition', checked ? 'left-6' : 'left-1')} />
      </button>
    </label>
  );
}

export const PageTitle = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="mb-4 flex items-center justify-between gap-3"><h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{children}</h1>{right}</div>
);
