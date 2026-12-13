/** Adversaires automatisés du mode entraînement (identifiés comme tels dans l'interface). */
import { SAFE_SQUARES, absoluteSquare, BASE, FINISH, LAST_TRACK, TRACK_LENGTH } from './rules.ts';
import { currentPlayer, targetOf, type GameState, type PlayerState } from './engine.ts';

export type Difficulty = 'easy' | 'normal' | 'hard';

/** Nombre d'adversaires pouvant atteindre une case absolue au prochain lancer (1..6). */
function threatAt(s: GameState, me: PlayerState, square: number): number {
  if (SAFE_SQUARES.has(square)) return 0;
  let threats = 0;
  for (const o of s.players) {
    if (o.id === me.id || o.status !== 'active') continue;
    for (const t of o.tokens) {
      const a = absoluteSquare(o.color, t);
      if (a === null) continue;
      const dist = (square - a + TRACK_LENGTH) % TRACK_LENGTH;
      if (dist >= 1 && dist <= 6 && t + dist <= LAST_TRACK) threats++;
    }
  }
  return threats;
}

function scoreMove(s: GameState, token: number, deep: boolean): number {
  const me = currentPlayer(s);
  const dice = s.dice!;
  const from = me.tokens[token];
  const to = targetOf(s, me, token, dice)!;
  let score = 0;
  const sq = absoluteSquare(me.color, to);
  if (to === FINISH) score += 100;
  if (from === BASE) score += 60;
  if (sq !== null && !SAFE_SQUARES.has(sq)) {
    for (const o of s.players) {
      if (o.id === me.id || o.status !== 'active') continue;
      o.tokens.forEach(t => { if (absoluteSquare(o.color, t) === sq) score += 80 + t; });
    }
  }
  if (to > LAST_TRACK) score += 40; // entrée dans le couloir protégé
  if (sq !== null && SAFE_SQUARES.has(sq)) score += 25;
  score += to * 0.5;
  if (deep) {
    const fromSq = absoluteSquare(me.color, from);
    if (fromSq !== null) score += threatAt(s, me, fromSq) * 20; // fuir une menace
    if (sq !== null) score -= threatAt(s, me, sq) * 30; // éviter de s'exposer
  }
  return score;
}

export function chooseMove(s: GameState, difficulty: Difficulty, rand: () => number = Math.random): number {
  const legal = s.legalMoves;
  if (legal.length === 1) return legal[0];
  if (difficulty === 'easy') {
    return rand() < 0.6 ? legal[Math.floor(rand() * legal.length)] : best(s, legal, false);
  }
  return best(s, legal, difficulty === 'hard');
}

function best(s: GameState, legal: number[], deep: boolean): number {
  let bestT = legal[0], bestS = -Infinity;
  for (const t of legal) {
    const sc = scoreMove(s, t, deep);
    if (sc > bestS) { bestS = sc; bestT = t; }
  }
  return bestT;
}
