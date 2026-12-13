/**
 * LUDO ARENA — Moteur de jeu pur et déterministe.
 * Le résultat du dé est TOUJOURS fourni par l'appelant (le serveur en ligne,
 * ou le générateur local en mode entraînement). Le moteur ne tire aucun hasard.
 * Le même code tourne dans le navigateur (entraînement) et dans l'Edge Function.
 */
import {
  BASE, FINISH, HOME_COLUMN_START, LAST_TRACK, SAFE_SQUARES, START_OFFSET, TRACK_LENGTH,
  absoluteSquare, rulesFor, type Color, type GameMode, type RulesConfig,
} from './rules.ts';

export type Phase = 'awaiting_roll' | 'awaiting_move' | 'finished';
export type PlayerStatus = 'active' | 'abandoned';

export interface PlayerState {
  id: string;
  name: string;
  color: Color;
  /** Progression relative de chaque pion (voir rules.ts). */
  tokens: number[];
  status: PlayerStatus;
  missedTurns: number;
  isBot: boolean;
}

export type GameEvent =
  | { type: 'start' }
  | { type: 'roll'; playerId: string; dice: number }
  | { type: 'move'; playerId: string; token: number; from: number; to: number; captured: { playerId: string; token: number }[]; finishedToken: boolean }
  | { type: 'pass'; playerId: string; reason: 'no_legal_move' | 'three_sixes' | 'timeout' }
  | { type: 'auto_move'; playerId: string; token: number }
  | { type: 'abandon'; playerId: string; reason: 'left' | 'timeout' }
  | { type: 'finish'; winnerId: string };

export interface GameState {
  rulesVersion: string;
  rules: RulesConfig;
  players: PlayerState[];
  currentIndex: number;
  phase: Phase;
  dice: number | null;
  consecutiveSixes: number;
  /** Indices des pions jouables pour le dé courant. */
  legalMoves: number[];
  /** Version croissante de l'état confirmé. */
  version: number;
  turnNumber: number;
  winnerId: string | null;
  /** Classement final (ids), du premier au dernier. */
  ranking: string[];
  events: GameEvent[];
}

export class RuleError extends Error {
  constructor(public code: 'not_your_turn' | 'wrong_phase' | 'illegal_move' | 'game_over' | 'invalid_dice' | 'unknown_player', msg?: string) {
    super(msg ?? code);
  }
}

export interface NewPlayer { id: string; name: string; isBot?: boolean }

export function createGame(mode: GameMode, players: NewPlayer[], overrides: Partial<RulesConfig> = {}): GameState {
  const rules = rulesFor(mode, overrides);
  if (players.length !== rules.colors.length) {
    throw new Error(`Le mode ${mode} exige ${rules.colors.length} joueurs`);
  }
  return {
    rulesVersion: rules.version,
    rules,
    players: players.map((p, i) => ({
      id: p.id, name: p.name, color: rules.colors[i], isBot: !!p.isBot,
      tokens: Array(rules.tokensPerPlayer).fill(BASE), status: 'active', missedTurns: 0,
    })),
    currentIndex: 0,
    phase: 'awaiting_roll',
    dice: null,
    consecutiveSixes: 0,
    legalMoves: [],
    version: 1,
    turnNumber: 1,
    winnerId: null,
    ranking: [],
    events: [{ type: 'start' }],
  };
}

const clone = (s: GameState): GameState => JSON.parse(JSON.stringify(s));

export function currentPlayer(s: GameState): PlayerState {
  return s.players[s.currentIndex];
}

/** Nombre de pions d'une couleur sur une case absolue du parcours. */
function occupants(s: GameState, square: number): { player: PlayerState; token: number }[] {
  const out: { player: PlayerState; token: number }[] = [];
  for (const p of s.players) {
    if (p.status !== 'active') continue;
    p.tokens.forEach((t, i) => { if (absoluteSquare(p.color, t) === square) out.push({ player: p, token: i }); });
  }
  return out;
}

function isOpponentBlock(s: GameState, me: PlayerState, square: number): boolean {
  if (SAFE_SQUARES.has(square)) return false;
  const occ = occupants(s, square).filter(o => o.player.id !== me.id);
  const byColor = new Map<string, number>();
  for (const o of occ) byColor.set(o.player.id, (byColor.get(o.player.id) ?? 0) + 1);
  return [...byColor.values()].some(n => n >= 2);
}

/** Destination d'un pion pour un dé donné, ou null si le coup est illégal. */
export function targetOf(s: GameState, player: PlayerState, token: number, dice: number): number | null {
  const from = player.tokens[token];
  const r = s.rules;
  if (from === FINISH) return null;
  if (from === BASE) {
    if (!r.exitValues.includes(dice)) return null;
    if (r.blockades && isOpponentBlock(s, player, START_OFFSET[player.color])) return null;
    return 0;
  }
  let to = from + dice;
  if (to > FINISH) {
    if (r.exactRollToFinish) return null;
    to = FINISH;
  }
  if (r.blockades) {
    for (let p = from + 1; p <= Math.min(to, LAST_TRACK); p++) {
      const sq = absoluteSquare(player.color, p)!;
      if (isOpponentBlock(s, player, sq)) return null;
    }
  }
  return to;
}

export function computeLegalMoves(s: GameState, player: PlayerState, dice: number): number[] {
  return player.tokens.map((_, i) => i).filter(i => targetOf(s, player, i, dice) !== null);
}

function nextActiveIndex(s: GameState, from: number): number {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const idx = (from + k) % n;
    if (s.players[idx].status === 'active') return idx;
  }
  return from;
}

function endTurn(s: GameState, extraTurn: boolean) {
  s.dice = null;
  s.legalMoves = [];
  s.phase = 'awaiting_roll';
  if (!extraTurn) {
    s.consecutiveSixes = 0;
    s.currentIndex = nextActiveIndex(s, s.currentIndex);
    s.turnNumber += 1;
  }
}

function progressScore(p: PlayerState): number {
  return p.tokens.reduce((a, t) => a + (t === BASE ? 0 : t + 1), 0);
}

function finishGame(s: GameState, winnerId: string) {
  s.phase = 'finished';
  s.winnerId = winnerId;
  s.dice = null;
  s.legalMoves = [];
  const winner = s.players.find(p => p.id === winnerId)!;
  const others = s.players.filter(p => p.id !== winnerId);
  const active = others.filter(p => p.status === 'active').sort((a, b) => progressScore(b) - progressScore(a));
  const gone = others.filter(p => p.status !== 'active');
  s.ranking = [winner.id, ...active.map(p => p.id), ...gone.map(p => p.id)];
  s.events.push({ type: 'finish', winnerId });
}

function assertTurn(s: GameState, playerId: string, phase: Phase) {
  if (s.phase === 'finished') throw new RuleError('game_over');
  if (!s.players.some(p => p.id === playerId)) throw new RuleError('unknown_player');
  if (currentPlayer(s).id !== playerId) throw new RuleError('not_your_turn');
  if (s.phase !== phase) throw new RuleError('wrong_phase');
}

/** Applique un lancer de dé (valeur fournie par le serveur). */
export function applyRoll(state: GameState, playerId: string, dice: number): GameState {
  assertTurn(state, playerId, 'awaiting_roll');
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) throw new RuleError('invalid_dice');
  const s = clone(state);
  s.events = [];
  const p = currentPlayer(s);
  p.missedTurns = 0;
  s.dice = dice;
  s.events.push({ type: 'roll', playerId, dice });
  s.consecutiveSixes = dice === 6 ? s.consecutiveSixes + 1 : 0;
  if (dice === 6 && s.consecutiveSixes >= s.rules.maxConsecutiveSixes) {
    s.events.push({ type: 'pass', playerId, reason: 'three_sixes' });
    endTurn(s, false);
  } else {
    const legal = computeLegalMoves(s, p, dice);
    if (legal.length === 0) {
      s.events.push({ type: 'pass', playerId, reason: 'no_legal_move' });
      endTurn(s, false);
    } else {
      s.legalMoves = legal;
      s.phase = 'awaiting_move';
    }
  }
  s.version += 1;
  return s;
}

function doMove(s: GameState, token: number) {
  const p = currentPlayer(s);
  const dice = s.dice!;
  const to = targetOf(s, p, token, dice);
  if (to === null || !s.legalMoves.includes(token)) throw new RuleError('illegal_move');
  const from = p.tokens[token];
  p.tokens[token] = to;
  const captured: { playerId: string; token: number }[] = [];
  const sq = absoluteSquare(p.color, to);
  if (sq !== null && !SAFE_SQUARES.has(sq)) {
    for (const o of occupants(s, sq)) {
      if (o.player.id === p.id) continue;
      o.player.tokens[o.token] = BASE;
      captured.push({ playerId: o.player.id, token: o.token });
    }
  }
  const finishedToken = to === FINISH;
  s.events.push({ type: 'move', playerId: p.id, token, from, to, captured, finishedToken });
  if (p.tokens.every(t => t === FINISH)) {
    finishGame(s, p.id);
    return;
  }
  const r = s.rules;
  const extra = (r.extraTurnOnSix && dice === 6) || (r.extraTurnOnCapture && captured.length > 0) || (r.extraTurnOnFinish && finishedToken);
  endTurn(s, extra);
}

/** Applique le déplacement d'un pion choisi par le joueur actif. */
export function applyMove(state: GameState, playerId: string, token: number): GameState {
  assertTurn(state, playerId, 'awaiting_move');
  const s = clone(state);
  s.events = [];
  currentPlayer(s).missedTurns = 0;
  doMove(s, token);
  s.version += 1;
  return s;
}

/** Pion choisi automatiquement à l'expiration du tour : le plus avancé. */
export function autoMoveChoice(s: GameState): number {
  const p = currentPlayer(s);
  return [...s.legalMoves].sort((a, b) => p.tokens[b] - p.tokens[a])[0];
}

/**
 * Expiration du tour (heure serveur). Dé non lancé : le tour passe.
 * Dé déjà lancé : le pion le plus avancé est joué automatiquement.
 * Après `maxMissedTurns` expirations consécutives : abandon.
 */
export function applyTimeout(state: GameState): GameState {
  if (state.phase === 'finished') throw new RuleError('game_over');
  const s = clone(state);
  s.events = [];
  const p = currentPlayer(s);
  p.missedTurns += 1;
  if (p.missedTurns >= s.rules.maxMissedTurns) {
    abandonInPlace(s, p.id, 'timeout');
  } else if (s.phase === 'awaiting_move') {
    const t = autoMoveChoice(s);
    s.events.push({ type: 'auto_move', playerId: p.id, token: t });
    doMove(s, t);
  } else {
    s.events.push({ type: 'pass', playerId: p.id, reason: 'timeout' });
    endTurn(s, false);
  }
  s.version += 1;
  return s;
}

function abandonInPlace(s: GameState, playerId: string, reason: 'left' | 'timeout') {
  const p = s.players.find(x => x.id === playerId);
  if (!p) throw new RuleError('unknown_player');
  if (p.status !== 'active') return;
  p.status = 'abandoned';
  s.events.push({ type: 'abandon', playerId, reason });
  const remaining = s.players.filter(x => x.status === 'active');
  if (remaining.length === 1) { finishGame(s, remaining[0].id); return; }
  if (currentPlayer(s).id === playerId) endTurn(s, false);
}

/** Abandon volontaire (bouton « Quitter ») ou délai de reconnexion dépassé. */
export function applyAbandon(state: GameState, playerId: string, reason: 'left' | 'timeout' = 'left'): GameState {
  if (state.phase === 'finished') throw new RuleError('game_over');
  const s = clone(state);
  s.events = [];
  abandonInPlace(s, playerId, reason);
  s.version += 1;
  return s;
}

/** Position d'un joueur dans le classement final (1 = vainqueur). */
export function placementOf(s: GameState, playerId: string): number | null {
  const i = s.ranking.indexOf(playerId);
  return i < 0 ? null : i + 1;
}

export { BASE, FINISH, HOME_COLUMN_START, LAST_TRACK, TRACK_LENGTH };
