import { Volume2, VolumeX } from 'lucide-react';
import { clsx } from 'clsx';
import { useSettings } from '../store/settings';
import { useT } from '../lib/i18n';

/** Bouton haut-parleur : coupe ou rétablit tout le son (musique + effets) d'un seul geste. */
export function MuteButton({ className }: { className?: string }) {
  const t = useT();
  const muted = useSettings(s => s.muted);
  const set = useSettings(s => s.set);
  const label = muted ? t('sound.unmute') : t('sound.mute');
  return (
    <button type="button" onClick={() => set({ muted: !muted })} aria-pressed={muted} aria-label={label} title={label}
      className={clsx('grid min-h-11 min-w-11 place-items-center rounded-xl transition hover:bg-white/5', muted ? 'text-muted' : 'text-white', className)}>
      {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
    </button>
  );
}
