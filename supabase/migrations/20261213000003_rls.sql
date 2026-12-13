-- LUDO ARENA — Row Level Security
-- Principe : lecture limitée au strict nécessaire ; AUCUNE écriture directe sur les statistiques,
-- le solde, les résultats ou les coups. Les écritures passent par les RPC (SECURITY DEFINER)
-- ou par les Edge Functions (service_role).

alter table public.profiles enable row level security;
alter table public.player_statistics enable row level security;
alter table public.friendship_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
alter table public.game_rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.games enable row level security;
alter table public.game_players enable row level security;
alter table public.game_moves enable row level security;
alter table public.game_messages enable row level security;
alter table public.game_reactions enable row level security;
alter table public.matchmaking_queue enable row level security;
alter table public.training_results enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_participants enable row level security;
alter table public.tournament_matches enable row level security;
alter table public.leaderboard_entries enable row level security;
alter table public.virtual_wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;
alter table public.admin_audit_log enable row level security;
alter table public.app_settings enable row level security;

-- Aucun accès anonyme aux tables.
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;
grant insert on public.game_messages, public.game_reactions, public.training_results to authenticated;
grant all on all tables in schema public to service_role;

create or replace function public.is_game_participant(p_game uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.game_players where game_id = p_game and player_id = auth.uid());
$$;
grant execute on function public.is_game_participant(uuid) to authenticated;

-- Profils : champs publics lisibles par les joueurs connectés (l'e-mail n'est pas dans cette table).
create policy profiles_read on public.profiles for select to authenticated using (status <> 'deleted' or id = auth.uid());
create policy stats_read on public.player_statistics for select to authenticated using (true);

create policy freq_read on public.friendship_requests for select to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid());
create policy friendships_read on public.friendships for select to authenticated
  using (user_a = auth.uid() or user_b = auth.uid());
create policy blocks_read on public.blocks for select to authenticated using (blocker_id = auth.uid());

-- Salles : visibles par leurs membres (le code n'est jamais listé publiquement).
create or replace function public.is_room_member(p_room uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.room_members where room_id = p_room and player_id = auth.uid() and status in ('accepted', 'pending'));
$$;
grant execute on function public.is_room_member(uuid) to authenticated;
create policy rooms_read on public.game_rooms for select to authenticated
  using (host_id = auth.uid() or public.is_room_member(id));
create policy room_members_read on public.room_members for select to authenticated
  using (player_id = auth.uid() or public.is_room_member(room_id));

-- Parties : participants et équipe de modération.
create policy games_read on public.games for select to authenticated
  using (public.is_game_participant(id) or public.has_role('moderator'));
create policy game_players_read on public.game_players for select to authenticated
  using (public.is_game_participant(game_id) or public.has_role('moderator')
         or exists (select 1 from public.games g where g.id = game_id and g.closed_at is not null));
create policy game_moves_read on public.game_moves for select to authenticated
  using (public.is_game_participant(game_id) or public.has_role('moderator'));

-- Chat : lecture par les participants, sauf messages des comptes que j'ai bloqués.
create policy messages_read on public.game_messages for select to authenticated
  using ((public.is_game_participant(game_id) and not exists (select 1 from public.blocks b where b.blocker_id = auth.uid() and b.blocked_id = sender_id))
         or public.has_role('moderator'));
create policy messages_insert on public.game_messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_game_participant(game_id));
create policy reactions_read on public.game_reactions for select to authenticated
  using (public.is_game_participant(game_id));
create policy reactions_insert on public.game_reactions for insert to authenticated
  with check (sender_id = auth.uid() and public.is_game_participant(game_id));

create policy queue_read on public.matchmaking_queue for select to authenticated using (player_id = auth.uid());

create policy training_read on public.training_results for select to authenticated using (player_id = auth.uid());
create policy training_insert on public.training_results for insert to authenticated with check (player_id = auth.uid());

-- Tournois : publics pour les joueurs connectés (sauf brouillons).
create policy tournaments_read on public.tournaments for select to authenticated using (status <> 'draft' or public.has_role('admin'));
create policy tparticipants_read on public.tournament_participants for select to authenticated using (true);
create policy tmatches_read on public.tournament_matches for select to authenticated using (true);

create policy leaderboard_read on public.leaderboard_entries for select to authenticated using (true);

-- Portefeuille : strictement personnel.
create policy wallet_read on public.virtual_wallets for select to authenticated using (player_id = auth.uid() or public.has_role('admin'));
create policy wallet_tx_read on public.wallet_transactions for select to authenticated using (player_id = auth.uid() or public.has_role('admin'));

create policy notifications_read on public.notifications for select to authenticated using (user_id = auth.uid());

create policy reports_read on public.reports for select to authenticated using (reporter_id = auth.uid() or public.has_role('moderator'));
create policy audit_read on public.admin_audit_log for select to authenticated using (public.has_role('moderator'));
create policy settings_read on public.app_settings for select to authenticated using (true);
-- Les liens de présentation sont lisibles sans connexion (page publique).
grant select on public.app_settings to anon;
create policy settings_read_anon on public.app_settings for select to anon using (key = 'promo_links');
