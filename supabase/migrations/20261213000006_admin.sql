-- LUDO ARENA — Espace administrateur avancé
-- Tableau de bord, fiche joueur, gestion des tournois, réglages contrôlés.

-- Tableau de bord : chiffres clés + séries quotidiennes (fuseau du classement).
create or replace function public.admin_dashboard(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare tz text := public.board_tz(); d int := least(greatest(coalesce(p_days, 30), 7), 90); since date;
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  since := (now() at time zone tz)::date - (d - 1);
  return jsonb_build_object(
    'days', d,
    'totals', jsonb_build_object(
      'players', (select count(*) from public.profiles where status <> 'deleted'),
      'new_today', (select count(*) from public.profiles where (created_at at time zone tz)::date = (now() at time zone tz)::date),
      'active_7d', (select count(*) from public.profiles where last_seen_at > now() - interval '7 days'),
      'online_now', (select count(*) from public.profiles where last_seen_at > now() - interval '3 minutes'),
      'games_total', (select count(*) from public.games where status = 'finished'),
      'games_active', (select count(*) from public.games where status = 'active'),
      'games_today', (select count(*) from public.games where (started_at at time zone tz)::date = (now() at time zone tz)::date),
      'avg_duration_s', (select coalesce(round(avg(extract(epoch from (ended_at - started_at))))::int, 0) from public.games where status = 'finished' and ended_at > now() - make_interval(days => d)),
      'abandon_rate', (select coalesce(round(100.0 * count(*) filter (where abandoned) / nullif(count(*), 0), 1), 0) from public.game_players gp join public.games g on g.id = gp.game_id where g.closed_at > now() - make_interval(days => d)),
      'points_in_circulation', (select coalesce(sum(balance), 0) from public.virtual_wallets),
      'open_reports', (select count(*) from public.reports where status = 'open'),
      'suspended', (select count(*) from public.profiles where status = 'suspended'),
      'tournaments_running', (select count(*) from public.tournaments where status = 'running'),
      'tournaments_open', (select count(*) from public.tournaments where status = 'registration'),
      'training_7d', (select count(*) from public.training_results where created_at > now() - interval '7 days')
    ),
    'daily', (
      select jsonb_agg(jsonb_build_object(
        'day', day,
        'signups', (select count(*) from public.profiles p where (p.created_at at time zone tz)::date = day),
        'duel', (select count(*) from public.games g where g.mode = 'duel' and (g.started_at at time zone tz)::date = day),
        'classic', (select count(*) from public.games g where g.mode = 'classic' and (g.started_at at time zone tz)::date = day),
        'players', (select count(distinct gp.player_id) from public.game_players gp join public.games g on g.id = gp.game_id where (g.started_at at time zone tz)::date = day)
      ) order by day)
      from generate_series(since, (now() at time zone tz)::date, interval '1 day') as s(day0), lateral (select s.day0::date as day) x
    ),
    'modes', jsonb_build_object(
      'duel', (select count(*) from public.games where mode = 'duel' and started_at > now() - make_interval(days => d)),
      'classic', (select count(*) from public.games where mode = 'classic' and started_at > now() - make_interval(days => d))
    ),
    'top', (
      select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from (
        select p.id, p.username, p.avatar_url, s.rating, s.wins, s.games_played
        from public.player_statistics s join public.profiles p on p.id = s.player_id
        where p.status = 'active' and s.games_played > 0 order by s.rating desc, s.wins desc limit 5) t
    )
  );
end $$;

-- Fiche complète d'un joueur (l'e-mail n'est visible que par les administrateurs).
create or replace function public.admin_player_detail(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare is_admin boolean := public.has_role('admin');
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.profiles where id = p_player) then raise exception 'player_not_found'; end if;
  return jsonb_build_object(
    'profile', (select to_jsonb(p) - 'google_avatar_url' - 'settings' from public.profiles p where p.id = p_player),
    'email', case when is_admin then (select email from auth.users where id = p_player) end,
    'stats', (select to_jsonb(s) from public.player_statistics s where s.player_id = p_player),
    'balance', (select balance from public.virtual_wallets where player_id = p_player),
    'transactions', (select coalesce(jsonb_agg(row_to_json(t) order by t.created_at desc), '[]'::jsonb) from (
        select id, amount, balance_after, reason, reference_type, note, created_at from public.wallet_transactions
        where player_id = p_player order by created_at desc limit 20) t),
    'games', (select coalesce(jsonb_agg(row_to_json(h)), '[]'::jsonb) from (
        select g.id as game_id, g.mode, g.ended_at, extract(epoch from (g.ended_at - g.started_at))::int as duration_seconds,
               me.placement, me.abandoned, me.rating_delta, me.points_gained,
               (select string_agg(p.username, ', ') from public.game_players x join public.profiles p on p.id = x.player_id
                where x.game_id = g.id and x.player_id <> p_player) as opponents
        from public.game_players me join public.games g on g.id = me.game_id
        where me.player_id = p_player and g.closed_at is not null order by g.ended_at desc limit 15) h),
    'reports_received', (select coalesce(jsonb_agg(row_to_json(r) order by r.created_at desc), '[]'::jsonb) from (
        select r.id, r.reason, r.details, r.message_excerpt, r.status, r.created_at, a.username as reporter
        from public.reports r join public.profiles a on a.id = r.reporter_id
        where r.reported_id = p_player order by r.created_at desc limit 20) r),
    'reports_made', (select count(*) from public.reports where reporter_id = p_player),
    'sanctions', (select coalesce(jsonb_agg(row_to_json(l) order by l.created_at desc), '[]'::jsonb) from (
        select l.id, l.action, l.reason, l.data, l.created_at, a.username as actor
        from public.admin_audit_log l left join public.profiles a on a.id = l.actor_id
        where l.target_id = p_player order by l.created_at desc limit 20) l),
    'friends', (select count(*) from public.friendships where user_a = p_player or user_b = p_player),
    'training_games', (select count(*) from public.training_results where player_id = p_player)
  );
end $$;

-- Liste des tournois pour l'administration (tous statuts, avec effectifs).
create or replace function public.admin_list_tournaments()
returns table (id uuid, name text, mode public.game_mode, capacity int, status public.tournament_status, starts_at timestamptz,
               registration_closes_at timestamptz, prize_points int[], min_level int, current_round int, participants bigint,
               matches_playing bigint, matches_ready bigint, description text, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  return query
    select t.id, t.name, t.mode, t.capacity, t.status, t.starts_at, t.registration_closes_at, t.prize_points, t.min_level, t.current_round,
      (select count(*) from public.tournament_participants tp where tp.tournament_id = t.id and tp.status <> 'withdrawn'),
      (select count(*) from public.tournament_matches m where m.tournament_id = t.id and m.status = 'playing'),
      (select count(*) from public.tournament_matches m where m.tournament_id = t.id and m.status = 'ready'),
      t.description, t.created_at
    from public.tournaments t
    order by case t.status when 'running' then 0 when 'registration' then 1 when 'draft' then 2 else 3 end, t.starts_at desc
    limit 200;
end $$;

-- Lancement immédiat d'un tournoi en inscription.
create or replace function public.admin_start_tournament_now(p_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare res text; t public.tournaments;
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  select * into t from public.tournaments where id = p_id for update;
  if not found then raise exception 'tournament_not_found'; end if;
  if t.status <> 'registration' then raise exception 'not_in_registration'; end if;
  update public.tournaments set registration_closes_at = least(registration_closes_at, now()), starts_at = least(starts_at, now()) where id = p_id;
  res := public.start_tournament(p_id);
  perform public.audit('start_tournament_now', null, t.name, jsonb_build_object('tournament_id', p_id, 'result', res));
  return res;
end $$;

-- Annulation motivée : aucune récompense n'est versée, les joueurs sont prévenus.
create or replace function public.admin_cancel_tournament(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tournaments;
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  select * into t from public.tournaments where id = p_id for update;
  if not found then raise exception 'tournament_not_found'; end if;
  if t.status in ('finished', 'cancelled') then raise exception 'tournament_closed'; end if;
  update public.tournaments set status = 'cancelled' where id = p_id;
  update public.tournament_matches set status = 'finished' where tournament_id = p_id and status in ('pending', 'ready');
  insert into public.notifications (user_id, type, payload)
    select player_id, 'system', jsonb_build_object('kind', 'tournament_cancelled', 'tournament_id', p_id, 'name', t.name, 'reason', p_reason)
    from public.tournament_participants where tournament_id = p_id and status <> 'withdrawn';
  perform public.audit('cancel_tournament', null, p_reason, jsonb_build_object('tournament_id', p_id, 'name', t.name));
end $$;

-- Garde-fous : un tournoi annulé ne verse aucun prix et ne crée plus de parties.
create or replace function public.finish_tournament(p_id uuid, p_winner uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tournaments; r record; i int := 0;
begin
  select * into t from public.tournaments where id = p_id for update;
  if t.status in ('finished', 'cancelled') then return; end if;
  update public.tournament_participants set status = 'winner', final_rank = 1 where tournament_id = p_id and player_id = p_winner;
  for r in
    select tp.player_id from public.tournament_participants tp
    left join public.player_statistics s on s.player_id = tp.player_id
    left join lateral (
      select gp.placement from public.tournament_matches tm join public.game_players gp on gp.game_id = tm.game_id and gp.player_id = tp.player_id
      where tm.tournament_id = p_id and tm.round = tp.eliminated_round limit 1) last on true
    where tp.tournament_id = p_id and tp.player_id is distinct from p_winner and tp.status in ('eliminated', 'forfeit', 'active', 'registered')
    order by tp.eliminated_round desc nulls last, last.placement asc nulls last, s.rating desc
  loop
    i := i + 1;
    update public.tournament_participants set final_rank = i + 1 where tournament_id = p_id and player_id = r.player_id;
  end loop;
  for r in select player_id, final_rank from public.tournament_participants where tournament_id = p_id and final_rank is not null loop
    if r.final_rank <= coalesce(array_length(t.prize_points, 1), 0) and t.prize_points[r.final_rank] > 0 then
      if public.credit_points(r.player_id, t.prize_points[r.final_rank], 'tournament_reward', 'tournament', p_id::text) then
        perform public.notify(r.player_id, 'reward', jsonb_build_object('kind', 'tournament', 'tournament_id', p_id, 'rank', r.final_rank, 'points', t.prize_points[r.final_rank]));
      end if;
    end if;
  end loop;
  update public.tournaments set status = 'finished' where id = p_id;
end $$;

create or replace function public.claim_ready_matches(p_limit int default 20)
returns table (match_id uuid, tournament_id uuid, mode public.game_mode, player_ids uuid[])
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return query
  with c as (
    select m.id from public.tournament_matches m join public.tournaments tt on tt.id = m.tournament_id
    where m.status = 'ready' and m.game_id is null and tt.status = 'running'
    order by m.ready_at limit p_limit for update of m skip locked
  )
  update public.tournament_matches m set status = 'playing'
  from c, public.tournaments t
  where m.id = c.id and t.id = m.tournament_id
  returning m.id, m.tournament_id, t.mode, m.player_ids;
end $$;

-- Réglages : seules les clés connues, avec validation des valeurs.
create or replace function public.admin_set_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  if p_key not in ('daily_bonus_points', 'signup_bonus_points', 'level_tiers', 'leaderboard_timezone', 'promo_links') then
    raise exception 'unknown_setting';
  end if;
  if p_key in ('daily_bonus_points', 'signup_bonus_points') then
    if jsonb_typeof(p_value) <> 'number' then raise exception 'invalid_setting'; end if;
    n := (p_value #>> '{}')::int;
    if n < 0 or n > 100000 then raise exception 'invalid_setting'; end if;
  elsif p_key = 'leaderboard_timezone' then
    if jsonb_typeof(p_value) <> 'string' or not exists (select 1 from pg_timezone_names where name = p_value #>> '{}') then raise exception 'invalid_setting'; end if;
  elsif p_key = 'promo_links' then
    if jsonb_typeof(p_value) <> 'object'
       or coalesce(p_value->>'video_url', 'https://') !~ '^https://'
       or coalesce(p_value->>'channel_url', 'https://') !~ '^https://' then raise exception 'invalid_setting'; end if;
  elsif p_key = 'level_tiers' then
    if jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) <> 6 then raise exception 'invalid_setting'; end if;
  end if;
  insert into public.app_settings (key, value, updated_by, updated_at) values (p_key, p_value, auth.uid(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  perform public.audit('set_setting', null, p_key, jsonb_build_object('value', p_value));
end $$;

revoke execute on function public.admin_dashboard(int), public.admin_player_detail(uuid), public.admin_list_tournaments(),
  public.admin_start_tournament_now(uuid), public.admin_cancel_tournament(uuid, text) from public, anon;
grant execute on function public.admin_dashboard(int), public.admin_player_detail(uuid), public.admin_list_tournaments(),
  public.admin_start_tournament_now(uuid), public.admin_cancel_tournament(uuid, text) to authenticated;
grant execute on all functions in schema public to service_role;
