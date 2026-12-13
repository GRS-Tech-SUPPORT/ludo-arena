import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useT } from '../lib/i18n';

export function useNetwork() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function ConnectionBanner() {
  const t = useT();
  const online = useNetwork();
  if (online) return null;
  return (
    <div role="status" className="safe-top sticky top-0 z-40 flex items-center justify-center gap-2 bg-red-600 px-3 py-1.5 text-xs font-semibold">
      <WifiOff className="size-4" /> {t('common.offline')}
    </div>
  );
}
