import { useSettings } from '../store/settings';

let ctx: AudioContext | null = null;
type Cue = 'roll' | 'move' | 'capture' | 'finish' | 'turn' | 'win' | 'lose' | 'message';
const CUES: Record<Cue, [number, number, OscillatorType][]> = {
  roll: [[320, 0.05, 'square'], [420, 0.05, 'square'], [360, 0.06, 'square']],
  move: [[660, 0.06, 'sine']],
  capture: [[520, 0.08, 'sawtooth'], [260, 0.14, 'sawtooth']],
  finish: [[660, 0.08, 'triangle'], [880, 0.12, 'triangle']],
  turn: [[740, 0.07, 'sine'], [988, 0.09, 'sine']],
  win: [[523, 0.1, 'triangle'], [659, 0.1, 'triangle'], [784, 0.1, 'triangle'], [1047, 0.25, 'triangle']],
  lose: [[392, 0.15, 'sine'], [330, 0.25, 'sine']],
  message: [[880, 0.05, 'sine']],
};

/** Sons synthétisés (aucun fichier à télécharger), respectant le réglage et le volume. */
export function play(cue: Cue) {
  const { sound, volume } = useSettings.getState();
  if (!sound || volume <= 0) return;
  try {
    ctx ??= new AudioContext();
    let t = ctx.currentTime;
    for (const [freq, dur, type] of CUES[cue]) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18 * volume, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02);
      t += dur * 0.9;
    }
  } catch { /* audio indisponible */ }
}
