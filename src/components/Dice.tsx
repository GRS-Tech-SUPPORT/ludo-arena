import { motion, useAnimationControls } from 'framer-motion';
import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { useSettings } from '../store/settings';

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 25], [72, 25], [28, 50], [72, 50], [28, 75], [72, 75]],
};

/**
 * Dé animé. Pendant `rolling`, il tourne et affiche des faces provisoires purement décoratives ;
 * la valeur affichée ensuite est TOUJOURS celle confirmée (serveur ou moteur d'entraînement).
 */
export function Dice({ value, rolling, size = 72, highlight }: { value: number | null; rolling: boolean; size?: number; highlight?: boolean }) {
  const animations = useSettings(s => s.animations);
  const controls = useAnimationControls();
  const [face, setFace] = useState<number>(value ?? 1);
  useEffect(() => {
    if (rolling) {
      if (animations) void controls.start({ rotate: [0, 200, 400, 720], scale: [1, 1.12, 0.94, 1], transition: { duration: 0.7, repeat: Infinity } });
      const id = setInterval(() => setFace(1 + Math.floor(Math.random() * 6)), 90);
      return () => clearInterval(id);
    }
    controls.stop();
    void controls.start({ rotate: 0, scale: [1.15, 1], transition: { duration: animations ? 0.25 : 0 } });
    if (value) setFace(value);
  }, [rolling, value, animations, controls]);
  const shown = rolling ? face : value;
  return (
    <motion.div animate={controls} aria-live="polite" aria-label={value && !rolling ? `Dé : ${value}` : 'Dé'}
      className={clsx('grid place-items-center rounded-2xl bg-gradient-to-br from-white to-slate-200 shadow-[0_10px_25px_-8px_rgba(0,0,0,.7)]',
        highlight && 'ring-4 ring-gold/70')}
      style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size * 0.86} height={size * 0.86} aria-hidden>
        {shown ? PIPS[shown].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={9} fill={shown === 6 || shown === 1 ? '#B91C1C' : '#0F172A'} />)
          : <text x="50" y="62" textAnchor="middle" fontSize="38" fontWeight="800" fill="#94A3B8">?</text>}
      </svg>
    </motion.div>
  );
}
