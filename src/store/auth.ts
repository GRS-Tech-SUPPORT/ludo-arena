import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { api, type MyBundle } from '../lib/api';
import { useSettings } from './settings';
import { APP } from '../config';

interface AuthState {
  ready: boolean;
  session: Session | null;
  me: MyBundle | null;
  error: string | null;
  init: () => void;
  refresh: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

let initialized = false;

export const useAuth = create<AuthState>((set, get) => ({
  ready: !supabase,
  session: null,
  me: null,
  error: null,
  init: () => {
    if (initialized || !supabase) return;
    initialized = true;
    supabase.auth.getSession().then(async ({ data }) => {
      set({ session: data.session });
      if (data.session) await get().refresh();
      set({ ready: true });
    });
    supabase.auth.onAuthStateChange((_evt, session) => {
      const had = get().session?.user.id;
      set({ session });
      if (session && session.user.id !== had) void get().refresh();
      if (!session) set({ me: null });
    });
  },
  refresh: async () => {
    try {
      await api.ensureProfile(); // création idempotente rattachée à l'identifiant Supabase
      const me = await api.myBundle();
      set({ me, error: null });
      const s = me.profile.settings as Record<string, unknown>;
      useSettings.getState().set({
        language: me.profile.language,
        ...(typeof s.sound === 'boolean' ? { sound: s.sound } : {}),
        ...(typeof s.volume === 'number' ? { volume: s.volume } : {}),
        ...(typeof s.music === 'boolean' ? { music: s.music } : {}),
        ...(typeof s.music_volume === 'number' ? { musicVolume: s.music_volume } : {}),
        ...(typeof s.vibration === 'boolean' ? { vibration: s.vibration } : {}),
        ...(typeof s.animations === 'boolean' ? { animations: s.animations } : {}),
        ...(typeof s.reactions === 'boolean' ? { reactions: s.reactions } : {}),
        ...(typeof s.show_online === 'boolean' ? { showOnline: s.show_online } : {}),
      });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },
  signIn: async () => {
    if (!supabase) return;
    const redirectTo = `${window.location.origin}${APP.base}auth/callback`;
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
    if (error) set({ error: error.message });
  },
  signOut: async () => {
    await supabase?.auth.signOut();
    set({ session: null, me: null });
  },
}));
