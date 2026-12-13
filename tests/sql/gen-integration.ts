/**
 * Génère un scénario SQL d'intégration à partir du VRAI moteur de jeu, puis l'exécute
 * sur PostgreSQL avec les migrations (voir scripts/test-db.sh).
 */
import { createGame, applyRoll, applyMove, FINISH, BASE, type GameState } from '../../src/engine/index.ts';

const U = {
  A: '00000000-0000-4000-8000-00000000000a',
  B: '00000000-0000-4000-8000-00000000000b',
  C: '00000000-0000-4000-8000-00000000000c',
  D: '00000000-0000-4000-8000-00000000000d',
};
const q = (s: unknown) => `'${JSON.stringify(s).replace(/'/g, "''")}'`;
const out: string[] = [];
const sql = (s: string) => out.push(s);
const as = (uid: string | null) => uid
  ? sql(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`)
  : sql(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role;`);
const asserts = (label: string, cond: string) => sql(`do $$ begin assert (${cond}), ${q(label).replace(/"/g, '')}; end $$;`);
const expectError = (label: string, stmt: string, err: string) => sql(
  `do $$ begin ${stmt}; raise exception 'NO_ERROR'; exception when others then if sqlerrm not like '%${err}%' then raise exception '${label}: attendu ${err}, obtenu %', sqlerrm; end if; end $$;`);

/** Scénario de partie gagnée par le premier joueur : états confirmés successifs. */
function quickWin(ids: string[], mode: 'duel' | 'classic' = 'duel'): GameState[] {
  let s = createGame(mode, ids.map(id => ({ id, name: id })), mode === 'classic' && ids.length !== 4
    ? { colors: (['blue', 'red', 'green', 'yellow'] as const).slice(0, ids.length) as never } : {});
  s.players[0].tokens = [FINISH, FINISH, FINISH, 54];
  const states = [s];
  s = applyRoll(s, ids[0], 2); states.push(s);
  s = applyMove(s, ids[0], 3); states.push(s);
  return states;
}

function commitAll(gameVar: string, states: GameState[], prefix: string) {
  for (let i = 1; i < states.length; i++) {
    const st = states[i];
    const ev = st.events[0];
    const action = ev.type === 'roll' ? { kind: 'roll' } : { kind: 'move', token: 3 };
    sql(`select public.commit_game_transition((select id from t_ids where k='${gameVar}'), '${prefix}-${i}', '${states[0].players[states[i - 1].currentIndex].id}', ${states[i - 1].version}, ${q(st)}::jsonb, ${q(action)}::jsonb, ${q(st.events)}::jsonb, ${ev.type === 'roll' ? ev.dice : 'null'}, now() + interval '20 seconds');`);
  }
}

sql(`\\set ON_ERROR_STOP on`);
sql(`create temp table t_ids (k text primary key, id uuid, code text); grant all on t_ids to authenticated, service_role;`);
// 1. Création automatique et idempotente des profils
sql(`insert into auth.users (id, email, raw_user_meta_data) values
  ('${U.A}', 'alice@example.com', '{"full_name":"Alice Jean","name":"Alice","avatar_url":"https://lh3.googleusercontent.com/a"}'),
  ('${U.B}', 'bob@example.com', '{"full_name":"Bob Pierre","name":"Alice"}'),
  ('${U.C}', 'carla@example.com', '{"name":"Carla"}'),
  ('${U.D}', 'dan@example.com', '{}');`);
asserts('4 profils créés', `(select count(*) from public.profiles) = 4`);
asserts('pseudos uniques malgré un nom identique', `(select count(distinct lower(username)) from public.profiles) = 4`);
asserts('bonus d inscription crédité', `(select balance from public.virtual_wallets where player_id='${U.A}') = 500`);
as(U.A);
sql(`select public.ensure_my_profile(); select public.ensure_my_profile();`);
asserts('reconnexion idempotente : un seul bonus', `(select count(*) from public.wallet_transactions where player_id='${U.A}') = 1`);
asserts('mon profil contient mon e-mail', `(public.get_my_profile()->>'email') = 'alice@example.com'`);
asserts('le profil public ne contient aucun e-mail', `public.get_public_profile('${U.B}')::text not like '%@%'`);

// 2. Écritures directes interdites
as(U.B);
expectError('stats directes', `update public.player_statistics set wins = 999 where player_id = '${U.B}'`, 'permission denied');
expectError('solde direct', `update public.virtual_wallets set balance = 99999 where player_id = '${U.B}'`, 'permission denied');
expectError('transaction directe', `insert into public.wallet_transactions (player_id, amount, balance_after, reason, reference_type, reference_id) values ('${U.B}', 10, 10, 'daily_bonus', 'x', 'y')`, 'permission denied');
expectError('rôle admin auto-attribué', `update public.profiles set role = 'admin' where id = '${U.B}'`, 'permission denied');
expectError('RPC de service interdite', `perform public.commit_game_transition(gen_random_uuid(), 'x', null, 1, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, null, now())`, 'permission denied');
expectError('admin via RPC', `perform public.admin_adjust_points('${U.B}', 1000, 'triche')`, 'forbidden');
asserts('B ne voit pas le portefeuille de A', `(select count(*) from public.virtual_wallets where player_id = '${U.A}') = 0`);
sql(`select public.update_my_profile(p_username => 'BobLeRoi', p_language => 'ht');`);
asserts('pseudo personnalisé', `(select username from public.profiles where id='${U.B}') = 'BobLeRoi'`);
as(U.A);
expectError('pseudo déjà pris', `perform public.update_my_profile(p_username => 'boBleroi')`, 'username_taken');
as(U.B);

// 3. Bonus quotidien unique
sql(`select public.claim_daily_bonus(); select public.claim_daily_bonus();`);
asserts('bonus quotidien unique', `(select count(*) from public.wallet_transactions where player_id='${U.B}' and reason='daily_bonus') = 1`);

// 4. Salle privée
as(U.A);
sql(`insert into t_ids select 'room', (r->>'id')::uuid, r->>'code' from (select public.create_room('duel') r) x;`);
as(U.B);
expectError('code invalide', `perform public.join_room('12345')`, 'room_not_found');
sql(`select public.join_room((select code from t_ids where k='room'));`);
asserts('B en attente', `(select status from public.room_members where player_id='${U.B}' and room_id=(select id from t_ids where k='room')) = 'pending'`);
expectError('B ne peut pas accepter', `perform public.respond_room_member((select id from t_ids where k='room'), '${U.B}', true)`, 'not_room_host');
as(U.A);
sql(`select public.respond_room_member((select id from t_ids where k='room'), '${U.B}', true);`);
as(U.C);
expectError('salle pleine', `perform public.join_room((select code from t_ids where k='room'))`, 'room_full');

// 5. Duel complet via le contrat serveur
const duel = quickWin([U.A, U.B]);
as(null);
sql(`insert into t_ids select 'g1', public.create_game('duel', array['${U.A}','${U.B}']::uuid[], array['blue','green'], ${q(duel[0])}::jsonb, now() + interval '20 seconds', (select id from t_ids where k='room'));`);
asserts('salle marquée lancée', `(select status from public.game_rooms where id=(select id from t_ids where k='room')) = 'started'`);
commitAll('g1', duel.slice(0, 2), 'g1');
// demande répétée
sql(`do $$ declare r jsonb; begin
  r := public.commit_game_transition((select id from t_ids where k='g1'), 'g1-1', '${U.A}', 1, ${q(duel[1])}::jsonb, '{}'::jsonb, '[]'::jsonb, 2, now());
  assert (r->>'replayed')::boolean, 'rejeu attendu';
  r := public.commit_game_transition((select id from t_ids where k='g1'), 'g1-concurrent', '${U.A}', 1, ${q(duel[1])}::jsonb, '{}'::jsonb, '[]'::jsonb, 2, now());
  assert r->>'error' = 'stale_version', 'version périmée attendue';
  assert (r->>'version')::int = 2, 'état confirmé renvoyé';
end $$;`);
commitAll('g1', [duel[1], duel[2]], 'g1b');
asserts('partie terminée et close', `(select status = 'finished' and closed_at is not null and winner_id = '${U.A}' from public.games where id=(select id from t_ids where k='g1'))`);
asserts('un seul coup par version', `(select count(*) from public.game_moves where game_id=(select id from t_ids where k='g1')) = 2`);
sql(`select public.close_game((select id from t_ids where k='g1'));`);
asserts('récompense unique malgré clôture répétée', `(select count(*) from public.wallet_transactions where reason='game_reward' and player_id='${U.A}') = 1`);
asserts('stats A', `(select wins = 1 and games_played = 1 and xp = 60 and rating = 1025 and current_streak = 1 from public.player_statistics where player_id='${U.A}')`);
asserts('stats B', `(select losses = 1 and games_played = 1 and xp = 20 and rating = 985 from public.player_statistics where player_id='${U.B}')`);
as(U.A);
sql(`create temp table if not exists h_a as select * from public.get_game_history();`);
as(U.B);
asserts('historiques identiques pour les deux comptes', `(select count(*) from public.get_game_history() h where h.game_id = (select id from t_ids where k='g1') and (h.players->0->>'id') = '${U.A}' and h.placement = 2) = 1`);
asserts('classement hebdo', `exists (select 1 from public.get_leaderboard('weekly') where player_id = '${U.A}' and rank = 1)`);

// 6. Chat : participants seulement, limitation du spam
as(U.B);
sql(`insert into public.game_messages (game_id, sender_id, body) values ((select id from t_ids where k='g1'), '${U.B}', 'Bien joué !');`);
expectError('message répété', `insert into public.game_messages (game_id, sender_id, body) values ((select id from t_ids where k='g1'), '${U.B}', 'bien joué !')`, 'duplicate_message');
sql(`insert into public.game_messages (game_id, sender_id, body) select (select id from t_ids where k='g1'), '${U.B}', 'm' || i from generate_series(1, 4) i;`);
expectError('spam limité', `insert into public.game_messages (game_id, sender_id, body) values ((select id from t_ids where k='g1'), '${U.B}', 'encore')`, 'rate_limited');
expectError('usurpation expéditeur', `insert into public.game_messages (game_id, sender_id, body) values ((select id from t_ids where k='g1'), '${U.A}', 'faux')`, 'row-level security');
as(U.C);
expectError('non-participant', `insert into public.game_messages (game_id, sender_id, body) values ((select id from t_ids where k='g1'), '${U.C}', 'intrus')`, 'not_a_participant');
asserts('C ne lit pas la partie', `(select count(*) from public.games where id=(select id from t_ids where k='g1')) = 0`);
sql(`select public.report_player('${U.B}', 'spam', 'test', (select id from public.game_messages where body='m1' limit 1), null);`);

// 7. Amis et blocage
as(U.A);
sql(`select public.send_friend_request('${U.B}');`);
as(U.B);
asserts('demande reçue', `(select count(*) from public.friendship_requests where receiver_id='${U.B}' and status='pending') = 1`);
sql(`select public.respond_friend_request((select id from public.friendship_requests where receiver_id='${U.B}' and status='pending'), true);`);
asserts('amitié symétrique', `public.are_friends('${U.A}','${U.B}') and public.are_friends('${U.B}','${U.A}')`);
as(U.D);
sql(`select public.block_user('${U.A}');`);
as(U.A);
expectError('demande bloquée', `perform public.send_friend_request('${U.D}')`, 'blocked');
asserts('recherche masque qui m a bloqué', `(select count(*) from public.search_players('dan')) = 0`);

// 8. Matchmaking : une seule partie par recherche, même avec demandes concurrentes
as(null);
sql(`select public.mm_enqueue('${U.C}', 'duel'); select public.mm_enqueue('${U.C}', 'duel'); select public.mm_enqueue('${U.D}', 'duel');`);
asserts('une recherche active par joueur', `(select count(*) from public.matchmaking_queue where player_id='${U.C}' and status='searching') = 1`);
sql(`create temp table mm1 as select * from public.mm_try_match('duel'); create temp table mm2 as select * from public.mm_try_match('duel');`);
asserts('match unique', `(select count(*) from mm1) = 2 and (select count(*) from mm2) = 0`);

// 9. Tournoi complet (duel, 4 joueurs) jusqu'à la récompense unique
as(U.B);
expectError('création réservée aux admins', `perform public.admin_create_tournament('Coupe', 'duel', 4, now() + interval '1 day', now() + interval '1 hour')`, 'forbidden');
as(null);
sql(`update public.profiles set role = 'admin' where id = '${U.A}';`);
as(U.A);
sql(`insert into t_ids select 't1', public.admin_create_tournament('Coupe GRS', 'duel', 4, now() + interval '1 day', now() + interval '1 hour', '{500,250,100}');`);
asserts('création journalisée', `exists (select 1 from public.admin_audit_log where action = 'create_tournament')`);
for (const u of [U.A, U.B, U.C, U.D]) { as(u); sql(`select public.register_tournament((select id from t_ids where k='t1'));`); }
as(U.C);
expectError('double inscription', `perform public.register_tournament((select id from t_ids where k='t1'))`, 'already_registered');
as(null);
sql(`select public.start_tournament((select id from t_ids where k='t1'));`);
asserts('demi-finales prêtes', `(select count(*) from public.tournament_matches where tournament_id=(select id from t_ids where k='t1') and round=1 and status='ready') = 2`);
for (const round of [1, 2]) {
  sql(`create temp table claimed_${round} as select * from public.claim_ready_matches();`);
  asserts(`matchs réservés tour ${round}`, `(select count(*) from claimed_${round}) = ${round === 1 ? 2 : 1}`);
  sql(`create temp table if not exists tm_${round} (ord int, match_id uuid, p1 uuid, p2 uuid);
       insert into tm_${round} select row_number() over (order by match_id), match_id, player_ids[1], player_ids[2] from claimed_${round};`);
  const matches = round === 1 ? 2 : 1;
  for (let m = 1; m <= matches; m++) {
    // On rejoue le même scénario moteur en substituant les identifiants réels.
    const st = quickWin(['P1', 'P2']);
    const sub = (s: GameState) => q(s).replace(/"P1"/g, `"'||(select p1 from tm_${round} where ord=${m})||'"`).replace(/"P2"/g, `"'||(select p2 from tm_${round} where ord=${m})||'"`);
    sql(`insert into t_ids select 'tg${round}${m}', public.create_game('duel', array[(select p1 from tm_${round} where ord=${m}),(select p2 from tm_${round} where ord=${m})], array['blue','green'], (${sub(st[0])})::jsonb, now(), null, (select match_id from tm_${round} where ord=${m}));`);
    for (let i = 1; i < st.length; i++) {
      sql(`select public.commit_game_transition((select id from t_ids where k='tg${round}${m}'), 'tg${round}${m}-${i}', (select p1 from tm_${round} where ord=${m}), ${st[i - 1].version}, (${sub(st[i])})::jsonb, '{}'::jsonb, '[]'::jsonb, null, now() + interval '20 seconds');`);
    }
  }
}
asserts('tournoi terminé', `(select status from public.tournaments where id=(select id from t_ids where k='t1')) = 'finished'`);
asserts('vainqueur unique rang 1', `(select count(*) from public.tournament_participants where tournament_id=(select id from t_ids where k='t1') and final_rank = 1 and status='winner') = 1`);
asserts('rangs complets', `(select count(distinct final_rank) from public.tournament_participants where tournament_id=(select id from t_ids where k='t1')) = 4`);
sql(`select public.finish_tournament((select id from t_ids where k='t1'), (select player_id from public.tournament_participants where tournament_id=(select id from t_ids where k='t1') and final_rank=1));`);
asserts('récompenses de tournoi uniques', `(select count(*) from public.wallet_transactions where reason='tournament_reward' and reference_id=(select id::text from t_ids where k='t1')) = 3`);

// 10. Modération et journal
as(null);
sql(`update public.profiles set role = 'moderator' where id = '${U.C}';`);
as(U.C);
expectError('modérateur limité à 7 jours', `perform public.mod_suspend('${U.D}', 30, 'insultes')`, 'moderator_limit_7_days');
sql(`select public.mod_suspend('${U.D}', 3, 'insultes');`);
expectError('modérateur ne réactive pas', `perform public.admin_reactivate('${U.D}', 'erreur')`, 'forbidden');
asserts('modérateur voit les signalements', `(select count(*) from public.mod_list_reports()) >= 1`);
as(U.D);
expectError('compte suspendu', `perform public.claim_daily_bonus()`, 'account_suspended');
as(U.A);
sql(`select public.admin_reactivate('${U.D}', 'appel accepté'); select public.admin_adjust_points('${U.B}', 100, 'compensation incident');`);
asserts('journal sanctions et solde', `(select count(*) from public.admin_audit_log where action in ('suspend','reactivate','adjust_points') and reason is not null and actor_id is not null) = 3`);

// 11. Espace administrateur avancé
as(U.A);
asserts('tableau de bord', `(select (public.admin_dashboard(14)->'totals'->>'players')::int = 4 and jsonb_array_length(public.admin_dashboard(14)->'daily') = 14)`);
asserts('fiche joueur avec e-mail (admin)', `(public.admin_player_detail('${U.B}')->>'email') = 'bob@example.com' and jsonb_array_length(public.admin_player_detail('${U.B}')->'games') >= 1`);
expectError('réglage inconnu refusé', `perform public.admin_set_setting('hack', '1'::jsonb)`, 'unknown_setting');
expectError('réglage invalide refusé', `perform public.admin_set_setting('daily_bonus_points', '"beaucoup"'::jsonb)`, 'invalid_setting');
sql(`select public.admin_set_setting('daily_bonus_points', '40'::jsonb);`);
asserts('réglage appliqué', `(select value #>> '{}' from public.app_settings where key = 'daily_bonus_points') = '40'`);
sql(`insert into t_ids select 't2', public.admin_create_tournament('Coupe annulée', 'duel', 4, now() + interval '2 day', now() + interval '1 day');`);
for (const u of [U.A, U.B]) { as(u); sql(`select public.register_tournament((select id from t_ids where k='t2'));`); }
as(U.A);
sql(`select public.admin_start_tournament_now((select id from t_ids where k='t2'));`);
asserts('tournoi lancé immédiatement', `(select status from public.tournaments where id=(select id from t_ids where k='t2')) = 'running'`);
asserts('liste admin des tournois', `(select count(*) from public.admin_list_tournaments()) = 2`);
expectError('annulation sans motif', `perform public.admin_cancel_tournament((select id from t_ids where k='t2'), '')`, 'reason_required');
sql(`select public.admin_cancel_tournament((select id from t_ids where k='t2'), 'test annulation');`);
as(null);
asserts('aucun match prêt après annulation', `(select count(*) from public.claim_ready_matches()) = 0`);
asserts('aucun prix pour un tournoi annulé', `(select count(*) from public.wallet_transactions where reference_id=(select id::text from t_ids where k='t2')) = 0`);
as(U.C);
asserts('fiche joueur sans e-mail (modérateur)', `(public.admin_player_detail('${U.B}')->>'email') is null`);
expectError('modérateur ne gère pas les tournois', `perform public.admin_list_tournaments()`, 'forbidden');
as(U.B);
expectError('joueur sans accès au tableau de bord', `perform public.admin_dashboard(14)`, 'forbidden');

// 11. Abandon et forfait sur expiration
sql(`reset role; select 'TOUS LES TESTS SQL ONT RÉUSSI' as resultat;`);
console.log(out.join('\n'));
void BASE;
