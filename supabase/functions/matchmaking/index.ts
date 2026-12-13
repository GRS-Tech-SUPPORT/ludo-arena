// POST /functions/v1/matchmaking  { mode: 'duel' | 'classic' }
// Inscrit le joueur dans la file (une recherche active max) et tente un appariement atomique.
// Annulation : RPC mm_cancel() côté client. Aucun faux joueur n'est jamais ajouté.
import { admin, handle, HttpError, json, requireUser, startGame } from '../_shared/server.ts';

Deno.serve(handle(async (req) => {
  const db = admin();
  const user = await requireUser(req, db);
  const { mode } = await req.json().catch(() => ({}));
  if (mode !== 'duel' && mode !== 'classic') throw new HttpError(400, 'invalid_mode');

  // Déjà dans une partie active ? On la restitue plutôt que d'en créer une autre.
  const { data: active } = await db.from('game_players').select('game_id, games!inner(status)')
    .eq('player_id', user.id).eq('games.status', 'active').limit(1);
  if (active?.length) return json(req, { ok: true, status: 'matched', gameId: active[0].game_id });

  const { data: queueId, error } = await db.rpc('mm_enqueue', { p_player: user.id, p_mode: mode });
  if (error) throw new HttpError(500, error.message);

  const { data: rows } = await db.rpc('mm_try_match', { p_mode: mode });
  if (rows?.length) {
    const ids = rows.map((r: { player_id: string }) => r.player_id);
    const gameId = await startGame(db, mode, ids);
    await db.rpc('mm_attach_game', { p_queue_ids: rows.map((r: { queue_id: string }) => r.queue_id), p_game: gameId });
    if (ids.includes(user.id)) return json(req, { ok: true, status: 'matched', gameId });
  }
  const { data: waiting } = await db.rpc('mm_queue_size', { p_mode: mode });
  return json(req, { ok: true, status: 'searching', queueId, waiting: waiting ?? 1, needed: mode === 'duel' ? 2 : 4 });
}));
