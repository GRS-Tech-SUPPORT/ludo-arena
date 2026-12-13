import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, applyRoll, applyMove, applyTimeout, applyAbandon, RuleError, BASE, FINISH,
  TRACK_CELLS, HOME_COLUMNS, tokenPoint, chooseMove, GameAuthority, secureDice, absoluteSquare,
  type GameState,
} from '../src/engine/index.ts';

const duel = () => createGame('duel', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
const four = () => createGame('classic', ['a', 'b', 'c', 'd'].map(id => ({ id, name: id })));
const set = (s: GameState, pid: string, tokens: number[]) => { s.players.find(p => p.id === pid)!.tokens = tokens; return s; };

test('géométrie : 52 cases uniques, couloirs distincts', () => {
  const keys = new Set(TRACK_CELLS.map(([r, c]) => `${r},${c}`));
  assert.equal(TRACK_CELLS.length, 52);
  assert.equal(keys.size, 52);
  for (const col of Object.values(HOME_COLUMNS)) for (const [r, c] of col) assert.ok(!keys.has(`${r},${c}`));
  assert.deepEqual(tokenPoint('blue', 0, 0), { x: 6.5, y: 13.5 });
});

test('un 6 est nécessaire pour sortir de la base ; sans coup légal le tour passe', () => {
  let s = applyRoll(duel(), 'a', 3);
  assert.equal(s.phase, 'awaiting_roll');
  assert.equal(s.players[s.currentIndex].id, 'b');
  assert.ok(s.events.some(e => e.type === 'pass' && e.reason === 'no_legal_move'));
  s = applyRoll(s, 'b', 6);
  assert.equal(s.phase, 'awaiting_move');
  assert.deepEqual(s.legalMoves, [0, 1, 2, 3]);
  s = applyMove(s, 'b', 0);
  assert.equal(s.players[1].tokens[0], 0);
  assert.equal(s.players[s.currentIndex].id, 'b', 'un 6 donne un tour supplémentaire');
});

test('le joueur non actif est bloqué et la phase est contrôlée', () => {
  const s = duel();
  assert.throws(() => applyRoll(s, 'b', 6), (e: RuleError) => e.code === 'not_your_turn');
  assert.throws(() => applyMove(s, 'a', 0), (e: RuleError) => e.code === 'wrong_phase');
  assert.throws(() => applyRoll(s, 'a', 7), (e: RuleError) => e.code === 'invalid_dice');
});

test('capture : le pion adverse retourne à la base et le joueur rejoue', () => {
  // Bleu (départ abs 0) en progression 2 ; vert (départ abs 26) placé sur abs 5 => progression 31.
  let s = set(set(duel(), 'a', [2, BASE, BASE, BASE]), 'b', [31, BASE, BASE, BASE]);
  assert.equal(absoluteSquare('green', 31), 5);
  s = applyRoll(s, 'a', 3);
  s = applyMove(s, 'a', 0);
  assert.equal(s.players[1].tokens[0], BASE);
  const mv = s.events.find(e => e.type === 'move');
  assert.ok(mv && mv.type === 'move' && mv.captured.length === 1);
  assert.equal(s.players[s.currentIndex].id, 'a');
});

test('case sûre : pas de capture sur une étoile', () => {
  // abs 8 est une étoile ; vert y est en progression 34.
  let s = set(set(duel(), 'a', [5, BASE, BASE, BASE]), 'b', [34, BASE, BASE, BASE]);
  s = applyMove(applyRoll(s, 'a', 3), 'a', 0);
  assert.equal(s.players[1].tokens[0], 34);
  assert.equal(s.players[s.currentIndex].id, 'b');
});

test('lancer exact pour l\'arrivée', () => {
  let s = set(duel(), 'a', [53, BASE, BASE, BASE]);
  s = applyRoll(s, 'a', 5); // 53+5 = 58 > 56 : illégal
  assert.equal(s.phase, 'awaiting_roll');
  assert.equal(s.players[s.currentIndex].id, 'b');
  let t = set(duel(), 'a', [53, BASE, BASE, BASE]);
  t = applyMove(applyRoll(t, 'a', 3), 'a', 0);
  assert.equal(t.players[0].tokens[0], FINISH);
  assert.equal(t.players[t.currentIndex].id, 'a', 'arrivée = tour supplémentaire');
});

test('trois 6 consécutifs : tour perdu', () => {
  let s = set(duel(), 'a', [10, BASE, BASE, BASE]);
  s = applyMove(applyRoll(s, 'a', 6), 'a', 0);
  s = applyMove(applyRoll(s, 'a', 6), 'a', 0);
  const pos = s.players[0].tokens[0];
  s = applyRoll(s, 'a', 6);
  assert.equal(s.players[0].tokens[0], pos);
  assert.equal(s.players[s.currentIndex].id, 'b');
  assert.ok(s.events.some(e => e.type === 'pass' && e.reason === 'three_sixes'));
});

test('victoire : le premier qui place tous ses pions gagne', () => {
  let s = set(duel(), 'a', [FINISH, FINISH, FINISH, 55]);
  s = applyMove(applyRoll(s, 'a', 1), 'a', 3);
  assert.equal(s.phase, 'finished');
  assert.equal(s.winnerId, 'a');
  assert.deepEqual(s.ranking, ['a', 'b']);
  assert.throws(() => applyRoll(s, 'b', 3), (e: RuleError) => e.code === 'game_over');
});

test('blocage (variante) : un bloc adverse est infranchissable', () => {
  let s = createGame('duel', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], { blockades: true });
  set(set(s, 'a', [2, BASE, BASE, BASE]), 'b', [31, 31, BASE, BASE]); // bloc vert sur abs 5
  s = applyRoll(s, 'a', 4);
  assert.equal(s.phase, 'awaiting_roll', 'aucun coup légal');
});

test('expiration : dé lancé => coup auto ; 3 expirations => abandon et victoire de l\'autre', () => {
  let s = set(duel(), 'a', [10, BASE, BASE, BASE]);
  s = applyRoll(s, 'a', 2);
  s = applyTimeout(s);
  assert.equal(s.players[0].tokens[0], 12);
  assert.ok(s.events.some(e => e.type === 'auto_move'));
  let t = duel();
  t = applyTimeout(t); // a
  t = applyTimeout(t); // b
  t = applyTimeout(t); // a
  t = applyTimeout(t); // b
  t = applyTimeout(t); // a : 3e expiration => abandon
  assert.equal(t.phase, 'finished');
  assert.equal(t.winnerId, 'b');
});

test('abandon dans une partie à 4 : la partie continue sans le joueur', () => {
  let s = four();
  s = applyAbandon(s, 'a');
  assert.equal(s.players[s.currentIndex].id, 'b');
  s = applyAbandon(s, 'c');
  s = applyAbandon(s, 'd');
  assert.equal(s.winnerId, 'b');
  assert.equal(s.ranking[0], 'b');
});

test('autorité : demande répétée idempotente, demandes concurrentes => une seule transition', () => {
  const auth = new GameAuthority(set(duel(), 'a', [10, BASE, BASE, BASE]), () => 4);
  const r1 = auth.submit({ requestId: 'r1', expectedVersion: 1, action: { kind: 'roll', playerId: 'a' } });
  assert.ok(r1.ok);
  const again = auth.submit({ requestId: 'r1', expectedVersion: 1, action: { kind: 'roll', playerId: 'a' } });
  assert.equal(again.replayed, true);
  assert.equal(again.state.version, r1.state.version);
  const v = auth.state.version;
  const m1 = auth.submit({ requestId: 'm1', expectedVersion: v, action: { kind: 'move', playerId: 'a', token: 0 } });
  const m2 = auth.submit({ requestId: 'm2', expectedVersion: v, action: { kind: 'move', playerId: 'a', token: 0 } });
  assert.ok(m1.ok);
  assert.equal(m2.ok, false);
  assert.equal(!m2.ok && m2.error, 'stale_version');
  assert.equal(m2.state.version, auth.state.version, 'renvoie l\'état confirmé');
  assert.equal(auth.state.players[0].tokens[0], 14, 'un seul déplacement appliqué');
});

test('dé sécurisé : valeurs 1..6, distribution plausible', () => {
  const counts = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 60000; i++) counts[secureDice() - 1]++;
  for (const c of counts) assert.ok(c > 9000 && c < 11000, `fréquence ${c}`);
});

// Intégration : parties complètes IA contre IA avec invariants à chaque transition.
function playOut(mode: 'duel' | 'classic', diffs: ('easy' | 'normal' | 'hard')[], seed: number) {
  let x = seed;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const ids = diffs.map((_, i) => `p${i}`);
  let s = createGame(mode, ids.map(id => ({ id, name: id, isBot: true })));
  let steps = 0;
  while (s.phase !== 'finished' && steps < 20000) {
    const p = s.players[s.currentIndex];
    const before = s.version;
    if (s.phase === 'awaiting_roll') s = applyRoll(s, p.id, 1 + Math.floor(rand() * 6));
    else s = applyMove(s, p.id, chooseMove(s, diffs[s.currentIndex], rand));
    assert.equal(s.version, before + 1);
    for (const pl of s.players) for (const t of pl.tokens) assert.ok(t >= BASE && t <= FINISH);
    // Jamais deux couleurs différentes sur une même case non sûre après un coup
    const occ = new Map<number, Set<string>>();
    for (const pl of s.players) pl.tokens.forEach(t => {
      const a = absoluteSquare(pl.color, t);
      if (a === null || [0, 8, 13, 21, 26, 34, 39, 47].includes(a)) return;
      if (!occ.has(a)) occ.set(a, new Set());
      occ.get(a)!.add(pl.id);
    });
    for (const set of occ.values()) assert.ok(set.size <= 1, 'cohabitation interdite hors case sûre');
    steps++;
  }
  assert.equal(s.phase, 'finished');
  assert.equal(s.ranking.length, ids.length);
  return s;
}

test('intégration : 50 duels complets', () => {
  for (let i = 1; i <= 50; i++) playOut('duel', ['normal', 'easy'], i);
});

test('intégration : 30 parties à 4 complètes', () => {
  for (let i = 1; i <= 30; i++) playOut('classic', ['hard', 'normal', 'easy', 'normal'], i * 7);
});

test('IA difficile bat l\'IA facile en majorité', () => {
  let wins = 0;
  for (let i = 1; i <= 200; i++) if (playOut('duel', ['hard', 'easy'], i * 31).winnerId === 'p0') wins++;
  assert.ok(wins > 110, `victoires difficile : ${wins}/200`);
});
