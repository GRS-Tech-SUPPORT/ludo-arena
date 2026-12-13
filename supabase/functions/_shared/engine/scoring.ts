/**
 * Barème officiel (miroir documentaire de la fonction SQL `close_game`).
 * - Score de classement (rating) : mesure la compétition, sert aux classements.
 * - XP : mesure la progression, détermine le niveau, ne baisse jamais.
 * - Points virtuels : monnaie de jeu SANS valeur monétaire (récompenses, bonus).
 */
import type { GameMode } from './rules.ts';

export interface Reward { rating: number; xp: number; points: number }

const TABLE: Record<GameMode, Reward[]> = {
  duel: [
    { rating: 25, xp: 60, points: 50 },
    { rating: -15, xp: 20, points: 5 },
  ],
  classic: [
    { rating: 30, xp: 80, points: 80 },
    { rating: 10, xp: 45, points: 30 },
    { rating: -5, xp: 30, points: 10 },
    { rating: -15, xp: 20, points: 5 },
  ],
};

/** Un forfait (abandon) donne la dernière place, aucun XP ni point. */
export function rewardFor(mode: GameMode, placement: number, abandoned: boolean): Reward {
  const row = TABLE[mode][placement - 1] ?? TABLE[mode][TABLE[mode].length - 1];
  return abandoned ? { rating: row.rating - 10, xp: 0, points: 0 } : row;
}

export const LEVEL_TIERS = [
  { key: 'beginner', minXp: 0 },
  { key: 'amateur', minXp: 500 },
  { key: 'intermediate', minXp: 1500 },
  { key: 'expert', minXp: 4000 },
  { key: 'master', minXp: 9000 },
  { key: 'legend', minXp: 20000 },
] as const;

export type Tier = (typeof LEVEL_TIERS)[number]['key'];

/** Niveau numérique : 1 niveau tous les 250 XP. */
export function levelFromXp(xp: number): number {
  return Math.floor(xp / 250) + 1;
}

export function tierFromXp(xp: number): Tier {
  let t: Tier = 'beginner';
  for (const tier of LEVEL_TIERS) if (xp >= tier.minXp) t = tier.key;
  return t;
}

export const DAILY_BONUS_POINTS = 25;
export const STARTING_POINTS = 500;
