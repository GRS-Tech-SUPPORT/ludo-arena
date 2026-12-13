import { useEffect } from 'react';
import { create } from 'zustand';

/** Bloque la proposition de mise à jour PWA pendant une partie en cours (proposée après la partie). */
export const useGate = create<{ busy: boolean; set: (b: boolean) => void }>((set) => ({ busy: false, set: (busy) => set({ busy }) }));
export function useUpdateGate(busy: boolean) {
  useEffect(() => { useGate.getState().set(busy); return () => useGate.getState().set(false); }, [busy]);
}
