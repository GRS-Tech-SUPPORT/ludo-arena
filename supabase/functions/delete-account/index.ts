// POST /functions/v1/delete-account  { confirm: 'SUPPRIMER' }
// Abandonne les parties en cours, anonymise l'historique, puis supprime l'identité Supabase.
import { applyAbandon } from '../_shared/engine/index.ts';
import { admin, commit, handle, HttpError, json, loadGame, requireUser } from '../_shared/server.ts';

Deno.serve(handle(async (req) => {
  const db = admin();
  const user = await requireUser(req, db);
  const { confirm } = await req.json().catch(() => ({}));
  if (confirm !== 'SUPPRIMER') throw new HttpError(400, 'confirmation_required');
  const { data: games } = await db.from('game_players').select('game_id, games!inner(status)')
    .eq('player_id', user.id).eq('games.status', 'active');
  for (const g of games ?? []) {
    const row = await loadGame(db, g.game_id);
    const me = row.state.players.find(p => p.id === user.id);
    if (me?.status === 'active') {
      await commit(db, row.id, `delete:${user.id}:${row.id}`, user.id, row.state, applyAbandon(row.state, user.id, 'left'), { kind: 'abandon' }, null);
    }
  }
  const { error } = await db.rpc('anonymize_account', { p_user: user.id });
  if (error) throw new HttpError(500, error.message);
  const { error: delErr } = await db.auth.admin.deleteUser(user.id);
  if (delErr) throw new HttpError(500, delErr.message);
  return json(req, { ok: true });
}));
