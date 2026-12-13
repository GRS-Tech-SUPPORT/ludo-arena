import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw } from 'lucide-react';
import { useGate } from '../hooks/useUpdateGate';
import { useT } from '../lib/i18n';
import { Button } from './ui';

/** Propose la nouvelle version de la PWA, jamais pendant une partie en cours. */
export function UpdatePrompt() {
  const t = useT();
  const busy = useGate(s => s.busy);
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW();
  if (!needRefresh || busy) return null;
  return (
    <div role="status" className="safe-bottom fixed inset-x-3 bottom-20 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-night-3 p-3 shadow-2xl ring-1 ring-emerald/40 lg:bottom-4">
      <RefreshCw className="size-5 text-emerald" /><span className="flex-1 text-sm">{t('settings.update')}</span>
      <Button onClick={() => updateServiceWorker(true)}>{t('settings.updateNow')}</Button>
    </div>
  );
}
