// POST /functions/v1/game-action
// Corps : { gameId, requestId, expectedVersion, action: { kind: 'roll' } | { kind: 'move', token } | { kind: 'abandon' } | { kind: 'tick' } }
// Le serveur est l'unique autorité : dé (crypto), coups légaux, chronomètre, résultat.
import { RuleError } from '../_shared/engine/index.ts';
import { admin, commit, compute, handle, HttpError, isUuid, json, loadGame, requireUser, timeoutIfDue, type PlayerAction } from '../_shared/server.ts';

Deno.serve(handle(async (req) => {
  const db = admin();
  const user = await requireUser(req, db);
  const body = await req.json().catch(() => null);
  if (!body || !isUuid(body.gameId) || typeof body.requestId !== 'string' || body.requestId.length > 64
      || !Number.isInteger(body.expectedVersion) || typeof body.action?.kind !== 'string') {
    throw new HttpError(400, 'invalid_request');
  }
  const kind = body.action.kind as string;
  if (!['roll', 'move', 'abandon', 'tick'].includes(kind)) throw new HttpError(400, 'invalid_action');
  if (kind === 'move' && !(Number.isInteger(body.action.token) && body.action.token >= 0 && body.action.token <= 3)) {
    throw new HttpError(400, 'invalid_token');
  }
  const requestId = `${user.id}:${body.requestId}`;

  // Demande déjà traitée : on restitue le résultat confirmé.
  const { data: prior } = await db.from('game_moves').select('game_id').eq('request_id', requestId).maybeSingle();
  let g = await loadGame(db, body.gameId);
  if (!g.state.players.some(p => p.id === user.id)) throw new HttpError(403, 'not_a_participant');
  if (prior) return json(req, { ok: true, replayed: true, version: g.version, state: g.state });
  if (g.status !== 'active') return json(req, { ok: false, error: 'game_over', version: g.version, state: g.state });

  // Échéance à l'heure du serveur.
  const expired = await timeoutIfDue(db, g);
  if (expired) {
    if (kind === 'tick') return json(req, expired);
    return json(req, { ok: false, error: 'turn_expired', version: expired.version, state: expired.state });
  }
  if (kind === 'tick') return json(req, { ok: false, error: 'not_due', version: g.version, state: g.state });
  if (body.expectedVersion !== g.version) {
    return json(req, { ok: false, error: 'stale_version', version: g.version, state: g.state });
  }

  try {
    const { next, dice } = compute(g.state, user.id, body.action as PlayerAction);
    const res = await commit(db, g.id, requestId, user.id, g.state, next, body.action, dice);
    if (!res.ok) { g = await loadGame(db, g.id); return json(req, { ...res, state: g.state, version: g.version }); }
    return json(req, res);
  } catch (e) {
    if (e instanceof RuleError) return json(req, { ok: false, error: e.code, version: g.version, state: g.state }, 200);
    throw e;
  }
}));
