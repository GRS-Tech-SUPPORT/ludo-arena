// Appelée chaque minute par pg_cron (en-tête x-cron-secret). Boucle ~50 s toutes les 5 s :
// délais de tour à l'heure serveur, tournois dus, matchs de tournoi prêts, appariements, expirations.
import { admin, handle, HttpError, json, loadGame, startGame, timeoutIfDue } from '../_shared/server.ts';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

Deno.serve(handle(async (req) => {
  const db = admin();
  // Secret généré dans le Vault Supabase (migration cron) ; CRON_SECRET d'environnement accepté en secours.
  const given = req.headers.get('x-cron-secret') ?? '';
  const envSecret = Deno.env.get('CRON_SECRET');
  const { data: vaultOk } = await db.rpc('verify_cron_secret', { p_secret: given });
  if (!vaultOk && !(envSecret && given === envSecret)) throw new HttpError(401, 'unauthorized');
  const report = { timeouts: 0, tournamentsStarted: 0, tournamentGames: 0, matches: 0, sweeps: 0 };
  const until = Date.now() + 50_000;
  while (Date.now() < until) {
    const { data: overdue } = await db.rpc('overdue_games', { p_limit: 50 });
    for (const row of overdue ?? []) {
      try { if (await timeoutIfDue(db, await loadGame(db, row.id))) report.timeouts++; } catch (e) { console.error('timeout', row.id, e); }
    }
    const { data: due } = await db.rpc('due_tournaments');
    for (const id of due ?? []) { await db.rpc('start_tournament', { p_id: id }); report.tournamentsStarted++; }
    const { data: ready } = await db.rpc('claim_ready_matches', { p_limit: 20 });
    for (const m of ready ?? []) {
      try { await startGame(db, m.mode, m.player_ids, { tournamentMatchId: m.match_id }); report.tournamentGames++; }
      catch (e) { console.error('tournament game', m.match_id, e); await db.from('tournament_matches').update({ status: 'ready' }).eq('id', m.match_id); }
    }
    for (const mode of ['duel', 'classic'] as const) {
      const { data: rows } = await db.rpc('mm_try_match', { p_mode: mode });
      if (rows?.length) {
        const gameId = await startGame(db, mode, rows.map((r: { player_id: string }) => r.player_id));
        await db.rpc('mm_attach_game', { p_queue_ids: rows.map((r: { queue_id: string }) => r.queue_id), p_game: gameId });
        report.matches++;
      }
    }
    await db.rpc('maintenance_sweep');
    report.sweeps++;
    await sleep(5_000);
  }
  return json(req, { ok: true, ...report });
}));
