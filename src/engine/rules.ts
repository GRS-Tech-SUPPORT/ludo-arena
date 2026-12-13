/**
 * LUDO ARENA — Fiche de règles versionnée (configuration centralisée).
 * Toute partie enregistre `rulesVersion`. Une modification de règles crée une
 * nouvelle version ; les parties en cours conservent la leur.
 */
export const RULES_VERSION = '1.0.0';

export type Color = 'blue' | 'red' | 'green' | 'yellow';
export type GameMode = 'duel' | 'classic';

/** Ordre des couleurs autour du plateau (sens horaire). */
export const COLORS: Color[] = ['blue', 'red', 'green', 'yellow'];

export interface RulesConfig {
  version: string;
  mode: GameMode;
  /** Couleurs utilisées, dans l'ordre des tours. */
  colors: Color[];
  tokensPerPlayer: number;
  /** Valeur(s) de dé permettant de sortir un pion de la base. */
  exitValues: number[];
  /** Un 6 donne un tour supplémentaire. */
  extraTurnOnSix: boolean;
  /** Une capture donne un tour supplémentaire. */
  extraTurnOnCapture: boolean;
  /** Un pion arrivé donne un tour supplémentaire. */
  extraTurnOnFinish: boolean;
  /** Au 3e 6 consécutif, le tour est perdu sans déplacement. */
  maxConsecutiveSixes: number;
  /** Lancer exact obligatoire pour entrer dans l'arrivée. */
  exactRollToFinish: boolean;
  /** Deux pions de même couleur sur une case normale forment un blocage infranchissable. */
  blockades: boolean;
  /** Durée d'un tour (secondes) — appliquée par l'heure serveur. */
  turnSeconds: number;
  /** Délai de reconnexion (secondes) ; le chronomètre du tour continue pendant ce délai. */
  reconnectSeconds: number;
  /** Nombre de tours expirés consécutifs avant abandon automatique. */
  maxMissedTurns: number;
}

/** Géométrie : 52 cases sur le parcours commun, 6 cases dans le couloir d'arrivée. */
export const TRACK_LENGTH = 52;
/** Progression relative : -1 = base, 0..50 = parcours, 51..55 = couloir, 56 = arrivée. */
export const BASE = -1;
export const LAST_TRACK = 50;
export const HOME_COLUMN_START = 51;
export const FINISH = 56;

/** Case de départ absolue de chaque couleur sur le parcours commun. */
export const START_OFFSET: Record<Color, number> = { blue: 0, red: 13, green: 26, yellow: 39 };
/** Cases sûres absolues : cases de départ + cases étoilées. */
export const SAFE_SQUARES = new Set<number>([0, 8, 13, 21, 26, 34, 39, 47]);

const base = {
  version: RULES_VERSION,
  exitValues: [6],
  extraTurnOnSix: true,
  extraTurnOnCapture: true,
  extraTurnOnFinish: true,
  maxConsecutiveSixes: 3,
  exactRollToFinish: true,
  blockades: false,
  reconnectSeconds: 60,
  maxMissedTurns: 3,
};

export const DEFAULT_RULES: Record<GameMode, RulesConfig> = {
  // Duel : couleurs opposées pour un plateau équilibré, 4 pions, tours plus courts.
  duel: { ...base, mode: 'duel', colors: ['blue', 'green'], tokensPerPlayer: 4, turnSeconds: 20 },
  classic: { ...base, mode: 'classic', colors: ['blue', 'red', 'green', 'yellow'], tokensPerPlayer: 4, turnSeconds: 25 },
};

export function rulesFor(mode: GameMode, overrides: Partial<RulesConfig> = {}): RulesConfig {
  return { ...DEFAULT_RULES[mode], ...overrides };
}

/** Convertit une progression relative en case absolue du parcours commun (ou null hors parcours). */
export function absoluteSquare(color: Color, progress: number): number | null {
  if (progress < 0 || progress > LAST_TRACK) return null;
  return (START_OFFSET[color] + progress) % TRACK_LENGTH;
}
