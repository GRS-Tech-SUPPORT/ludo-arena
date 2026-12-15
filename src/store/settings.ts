import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Lang } from '../lib/i18n';

/** Préférences locales (stockage local limité aux préférences), synchronisées avec le profil une fois connecté. */
export interface Settings {
  language: Lang;
  /** Effets sonores (activés + volume). */
  sound: boolean;
  volume: number;
  /** Musique de fond (activée + volume). */
  music: boolean;
  musicVolume: number;
  /** Coupure rapide de tout le son (bouton haut-parleur). */
  muted: boolean;
  /** Vibrations sur téléphone (Android ; non prises en charge par iPhone). */
  vibration: boolean;
  animations: boolean;
  reactions: boolean;
  notifications: boolean;
  showOnline: boolean;
  tutorialDone: boolean;
  set: (patch: Partial<Omit<Settings, 'set'>>) => void;
}

const prefersReduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      language: 'fr', sound: true, volume: 0.8, music: true, musicVolume: 0.45, muted: false, vibration: true, animations: !prefersReduced, reactions: true,
      notifications: true, showOnline: true, tutorialDone: false,
      set: (patch) => set(patch),
    }),
    { name: 'ludo-arena-settings' },
  ),
);
