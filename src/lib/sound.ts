import { useSettings } from '../store/settings';

/**
 * Moteur audio LUDO ARENA (Web Audio).
 * - Musiques et effets originaux composés pour le jeu (public/audio, voir scripts/audio/studio.py).
 * - Deux bus séparés : musique et effets, plus une coupure générale (muted).
 * - Le navigateur n'autorise le son qu'après un premier geste : on se déverrouille au premier toucher/clic/touche.
 * - La musique boucle sans couture (chaque fichier contient sa queue de réverbération, on relance toutes les `loop` secondes).
 * - Tout est silencieux en cas d'échec (pas de son plutôt qu'une erreur).
 */

export type Cue =
  | 'roll' | 'land' | 'step' | 'exit' | 'capture' | 'home' | 'six' | 'turn' | 'tick'
  | 'win' | 'lose' | 'click' | 'pop' | 'message'
  // anciens noms, gardés pour compatibilité
  | 'move' | 'finish';
export type Track = 'lobby' | 'game' | 'tension';

interface Manifest {
  version: number;
  music: Record<Track, { file: string; loop: number }>;
  sfx: Record<string, { file: string }>;
}

const BASE = `${import.meta.env.BASE_URL}audio/`;
const ALIAS: Partial<Record<Cue, string>> = { move: 'land', finish: 'home' };
const SFX_GAIN: Partial<Record<string, number>> = { tick: 0.6, click: 0.7, step1: 0.75, step2: 0.75, step3: 0.75, pop: 0.8 };

let ctx: AudioContext | null = null;
let master: GainNode, musicBus: GainNode, sfxBus: GainNode;
let manifest: Promise<Manifest | null> | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
let unlocked = false;
let stepIndex = 0;

function ensureCtx(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain(); musicBus = ctx.createGain(); sfxBus = ctx.createGain();
    // Léger compresseur : évite que musique + effets ne saturent sur les haut-parleurs de téléphone.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
    musicBus.connect(master); sfxBus.connect(master); master.connect(comp).connect(ctx.destination);
    applyLevels(true);
  } catch { ctx = null; }
  return ctx;
}

function loadManifest() {
  manifest ??= fetch(`${BASE}manifest.json`, { cache: 'force-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  return manifest;
}

function loadBuffer(file: string): Promise<AudioBuffer | null> {
  let p = buffers.get(file);
  if (!p) {
    p = fetch(BASE + file)
      .then(r => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then(data => new Promise<AudioBuffer>((res, rej) => ctx!.decodeAudioData(data, res, rej)))
      .catch(() => { buffers.delete(file); return null; });
    buffers.set(file, p);
  }
  return p;
}

/** Niveaux appliqués en douceur pour éviter les clics. */
function applyLevels(immediate = false) {
  if (!ctx) return;
  const s = useSettings.getState();
  const t = ctx.currentTime, k = immediate ? 0.001 : 0.08;
  const curve = (v: number) => v * v; // perception du volume plus naturelle
  master.gain.setTargetAtTime(s.muted ? 0 : 1, t, k);
  musicBus.gain.setTargetAtTime(s.music ? curve(s.musicVolume) * 0.9 : 0, t, k);
  sfxBus.gain.setTargetAtTime(s.sound ? curve(s.volume) : 0, t, k);
  if (!s.music || s.muted) stopMusicSources(true);
  else if (wantedTrack && !current) void startMusic(wantedTrack);
}

/* ------------------------------- Effets ------------------------------- */

/** Joue un effet sonore. `rate` permet de varier légèrement la hauteur. */
export function play(cue: Cue, opts: { rate?: number; gain?: number } = {}) {
  const s = useSettings.getState();
  if (!s.sound || s.muted || s.volume <= 0) return;
  const c = ensureCtx(); if (!c || !unlocked) return;
  let name: string = ALIAS[cue] ?? cue;
  if (name === 'step') name = `step${(stepIndex++ % 3) + 1}`;
  void loadManifest().then(async m => {
    const entry = m?.sfx[name]; if (!entry) return;
    const buf = await loadBuffer(entry.file); if (!buf || !ctx) return;
    const src = ctx.createBufferSource(); src.buffer = buf;
    src.playbackRate.value = opts.rate ?? 1;
    const g = ctx.createGain(); g.gain.value = (SFX_GAIN[name] ?? 1) * (opts.gain ?? 1);
    src.connect(g).connect(sfxBus); src.start();
  });
}

/** Joue une suite de pas (un par case parcourue), rapide et légèrement montante. */
export function playSteps(count: number, intervalMs = 95) {
  const n = Math.max(1, Math.min(count, 12));
  for (let i = 0; i < n; i++) setTimeout(() => play('step', { rate: 1 + i * 0.012 }), i * intervalMs);
  return n * intervalMs;
}

/* ------------------------------- Musique ------------------------------ */

let wantedTrack: Track | null = null;
let current: { track: Track; gain: GainNode; sources: AudioBufferSourceNode[]; timer: number } | null = null;

async function startMusic(track: Track) {
  const s = useSettings.getState();
  if (!s.music || s.muted || !unlocked) return;
  const c = ensureCtx(); const m = await loadManifest();
  if (!c || !m || wantedTrack !== track || current?.track === track) return;
  const info = m.music[track]; const buf = await loadBuffer(info.file);
  if (!buf || wantedTrack !== track || current?.track === track) return;
  stopMusicSources(false);
  const gain = c.createGain(); gain.gain.value = 0; gain.connect(musicBus);
  gain.gain.setTargetAtTime(1, c.currentTime, 0.35);
  const me = { track, gain, sources: [] as AudioBufferSourceNode[], timer: 0 };
  current = me;
  let next = c.currentTime + 0.05;
  const schedule = () => {
    if (current !== me || !ctx) return;
    // On programme les boucles avec 2 s d'avance (la queue de réverbération chevauche la reprise).
    while (next < ctx.currentTime + 2) {
      const src = ctx.createBufferSource(); src.buffer = buf; src.connect(gain); src.start(next);
      src.onended = () => { me.sources = me.sources.filter(x => x !== src); };
      me.sources.push(src); next += info.loop;
    }
    me.timer = window.setTimeout(schedule, 500);
  };
  schedule();
}

function stopMusicSources(fast: boolean) {
  if (!current || !ctx) { current = null; return; }
  const old = current; current = null;
  clearTimeout(old.timer);
  const t = ctx.currentTime;
  old.gain.gain.cancelScheduledValues(t);
  old.gain.gain.setTargetAtTime(0, t, fast ? 0.05 : 0.4);
  const stopAt = t + (fast ? 0.3 : 1.8);
  for (const src of old.sources) { try { src.stop(stopAt); } catch { /* déjà arrêtée */ } }
  setTimeout(() => old.gain.disconnect(), (stopAt - t) * 1000 + 100);
}

/** Choisit la musique de fond (null = silence). Fondu enchaîné entre les morceaux. */
export function setMusic(track: Track | null) {
  if (wantedTrack === track) return;
  wantedTrack = track;
  if (!track) { stopMusicSources(false); return; }
  void startMusic(track);
}

/* ------------------------------ Vibrations ---------------------------- */

const VIBES = { turn: [40], six: [30, 40, 30], capture: [80, 50, 120], captured: [200], home: [40, 30, 40, 30, 90], win: [100, 60, 100, 60, 250], tick: [15] } as const;
export type Vibe = keyof typeof VIBES;
export const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;

/** Vibration courte (Android). Ignorée sur iPhone et si désactivée dans les paramètres. */
export function vibrate(kind: Vibe) {
  if (!canVibrate || !useSettings.getState().vibration) return;
  try { navigator.vibrate([...VIBES[kind]]); } catch { /* non pris en charge */ }
}

/* ---------------------------- Initialisation -------------------------- */

/** À appeler une fois au démarrage de l'application. */
export function initAudio() {
  if (typeof window === 'undefined') return;
  const unlock = () => {
    const c = ensureCtx(); if (!c) return;
    void c.resume().then(() => {
      if (unlocked) return;
      unlocked = true;
      // Préchargement des effets les plus fréquents, puis de la musique voulue.
      void loadManifest().then(m => { if (m) for (const k of ['roll', 'land', 'step1', 'step2', 'step3', 'turn', 'click', 'pop']) if (m.sfx[k]) void loadBuffer(m.sfx[k].file); });
      if (wantedTrack) void startMusic(wantedTrack);
    });
  };
  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(ev, unlock, { passive: true });
  // Pause quand l'onglet est caché (économise la batterie), reprise au retour.
  document.addEventListener('visibilitychange', () => {
    if (!ctx || !unlocked) return;
    if (document.hidden) void ctx.suspend(); else void ctx.resume();
  });
  useSettings.subscribe((s, prev) => {
    if (s.muted !== prev.muted || s.music !== prev.music || s.musicVolume !== prev.musicVolume || s.sound !== prev.sound || s.volume !== prev.volume) applyLevels();
  });
}
