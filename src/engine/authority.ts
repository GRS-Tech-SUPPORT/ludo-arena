/**
 * Contrat d'autorité (miroir en mémoire de la RPC SQL `commit_game_transition`).
 * - Chaque demande porte un identifiant unique : une demande répétée restitue son résultat initial.
 * - Chaque demande porte la version attendue : deux demandes concurrentes incompatibles
 *   produisent une seule transition ; l'autre reçoit l'état confirmé courant.
 * Utilisé par le mode entraînement et par les tests ; en ligne, la base applique le même contrat.
 */
import { applyAbandon, applyMove, applyRoll, applyTimeout, RuleError, type GameState } from './engine.ts';

export type Action =
  | { kind: 'roll'; playerId: string }
  | { kind: 'move'; playerId: string; token: number }
  | { kind: 'abandon'; playerId: string }
  | { kind: 'timeout' };

export interface ActionRequest { requestId: string; expectedVersion: number; action: Action }

export type ActionResult =
  | { ok: true; state: GameState; replayed: boolean }
  | { ok: false; error: string; state: GameState; replayed: boolean };

export class GameAuthority {
  private results = new Map<string, ActionResult>();
  constructor(public state: GameState, private rollDice: () => number) {}

  submit(req: ActionRequest): ActionResult {
    const prior = this.results.get(req.requestId);
    if (prior) return { ...prior, replayed: true };
    let res: ActionResult;
    if (req.expectedVersion !== this.state.version) {
      res = { ok: false, error: 'stale_version', state: this.state, replayed: false };
    } else {
      try {
        const a = req.action;
        const next =
          a.kind === 'roll' ? applyRoll(this.state, a.playerId, this.rollDice())
          : a.kind === 'move' ? applyMove(this.state, a.playerId, a.token)
          : a.kind === 'abandon' ? applyAbandon(this.state, a.playerId)
          : applyTimeout(this.state);
        this.state = next;
        res = { ok: true, state: next, replayed: false };
      } catch (e) {
        res = { ok: false, error: e instanceof RuleError ? e.code : 'internal', state: this.state, replayed: false };
      }
    }
    this.results.set(req.requestId, res);
    return res;
  }
}

/** Dé sécurisé (crypto) sans biais de modulo. */
export function secureDice(): number {
  const buf = new Uint8Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < 252) return (buf[0] % 6) + 1;
  }
}
