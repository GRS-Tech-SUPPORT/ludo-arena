-- LUDO ARENA — Fonctions serveur sécurisées (RPC)
-- Toutes les écritures sensibles passent par ces fonctions SECURITY DEFINER.
-- Les fonctions marquées [service] ne sont exécutables que par le rôle service_role (Edge Functions).

-- =====================================================================
-- Identité, rôles, contrôle d'accès
-- =====================================================================
create or replace function public.require_user() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); p public.profiles;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select * into p from public.profiles where id = uid;
  if not found then raise exception 'profile_missing' using errcode = 'P0002'; end if;
  if p.status = 'deleted' then raise exception 'account_deleted' using errcode = '42501'; end if;
  if p.status = 'suspended' and (p.suspended_until is null or p.suspended_until > now()) then
    raise exception 'account_suspended' using errcode = '42501';
  end if;
  return uid;
end $$;

create or replace function public.has_role(p_min public.app_role) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active'
      and (role = 'admin' or (p_min = 'moderator' and role = 'moderator') or p_min = 'player')
  );
$$;

create or replace function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.friendships where user_a = least(a, b) and user_b = greatest(a, b));
$$;

create or replace function public.audit(p_action text, p_target uuid, p_reason text, p_data jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.admin_audit_log (actor_id, action, target_id, reason, data) values (auth.uid(), p_action, p_target, p_reason, p_data);
$$;

create or replace function public.notify(p_user uuid, p_type text, p_payload jsonb)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.notifications (user_id, type, payload) values (p_user, p_type, p_payload);
$$;

create or replace function public.setting_int(p_key text, p_default int) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (value #>> '{}')::int from public.app_settings where key = p_key), p_default);
$$;

create or replace function public.board_tz() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select value #>> '{}' from public.app_settings where key = 'leaderboard_timezone'), 'America/Port-au-Prince');
$$;

-- =====================================================================
-- Portefeuille virtuel : un mouvement unique par événement et bénéficiaire
-- =====================================================================
create or replace function public.credit_points(
  p_player uuid, p_amount int, p_reason public.wallet_reason, p_ref_type text, p_ref_id text,
  p_actor uuid default null, p_note text default null
) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare bal bigint;
begin
  if p_amount = 0 then return false; end if;
  select balance into bal from public.virtual_wallets where player_id = p_player for update;
  if not found then
    insert into public.virtual_wallets (player_id, balance) values (p_player, 0) on conflict do nothing;
    select balance into bal from public.virtual_wallets where player_id = p_player for update;
  end if;
  if exists (select 1 from public.wallet_transactions
             where player_id = p_player and reason = p_reason and reference_type = p_ref_type and reference_id = p_ref_id) then
    return false;
  end if;
  if bal + p_amount < 0 then raise exception 'insufficient_points'; end if;
  insert into public.wallet_transactions (player_id, amount, balance_after, reason, reference_type, reference_id, created_by, note)
  values (p_player, p_amount, bal + p_amount, p_reason, p_ref_type, p_ref_id, p_actor, p_note);
  update public.virtual_wallets set balance = bal + p_amount, updated_at = now() where player_id = p_player;
  return true;
end $$;

-- =====================================================================
-- Profils (création idempotente rattachée à auth.users.id)
-- =====================================================================
create or replace function public.ensure_profile_for(p_uid uuid, p_meta jsonb, p_email text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare base text; candidate text; n int := 0; disp text;
begin
  if exists (select 1 from public.profiles where id = p_uid) then return; end if;
  disp := left(coalesce(nullif(p_meta->>'full_name', ''), nullif(p_meta->>'name', ''), split_part(coalesce(p_email, 'Joueur'), '@', 1)), 40);
  base := regexp_replace(coalesce(nullif(p_meta->>'name', ''), split_part(coalesce(p_email, 'joueur'), '@', 1)), '[^A-Za-z0-9_]', '', 'g');
  base := left(case when char_length(base) < 3 then 'joueur' || base else base end, 14);
  candidate := base;
  while exists (select 1 from public.profiles where lower(username) = lower(candidate)) loop
    n := n + 1;
    candidate := base || lpad((floor(random() * 10000))::int::text, 4, '0');
    if n > 20 then candidate := 'joueur' || substr(replace(p_uid::text, '-', ''), 1, 10); exit; end if;
  end loop;
  insert into public.profiles (id, username, display_name, google_avatar_url, avatar_url)
  values (p_uid, candidate, disp, coalesce(p_meta->>'avatar_url', p_meta->>'picture'), coalesce(p_meta->>'avatar_url', p_meta->>'picture'))
  on conflict (id) do nothing;
  insert into public.player_statistics (player_id) values (p_uid) on conflict do nothing;
  insert into public.virtual_wallets (player_id) values (p_uid) on conflict do nothing;
  perform public.credit_points(p_uid, public.setting_int('signup_bonus_points', 500), 'signup_bonus', 'signup', p_uid::text);
end $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.ensure_profile_for(new.id, coalesce(new.raw_user_meta_data, '{}'::jsonb), new.email);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Filet de sécurité appelé par le client après connexion (idempotent).
create or replace function public.ensure_my_profile() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare u record;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select id, email, raw_user_meta_data into u from auth.users where id = auth.uid();
  perform public.ensure_profile_for(u.id, coalesce(u.raw_user_meta_data, '{}'::jsonb), u.email);
  update public.profiles set last_seen_at = now() where id = auth.uid();
end $$;

create or replace function public.get_my_profile() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  return (
    select jsonb_build_object(
      'profile', to_jsonb(p) - 'google_avatar_url',
      'email', (select email from auth.users where id = uid),
      'stats', to_jsonb(s),
      'balance', w.balance,
      'unread', (select count(*) from public.notifications n where n.user_id = uid and n.read_at is null)
    )
    from public.profiles p
    join public.player_statistics s on s.player_id = p.id
    join public.virtual_wallets w on w.player_id = p.id
    where p.id = uid
  );
end $$;

create or replace function public.update_my_profile(
  p_username text default null, p_display_name text default null, p_avatar_url text default null,
  p_language text default null, p_settings jsonb default null, p_reset_avatar boolean default false
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user();
begin
  if p_username is not null and exists (select 1 from public.profiles where lower(username) = lower(p_username) and id <> uid) then
    raise exception 'username_taken';
  end if;
  if p_settings is not null and jsonb_typeof(p_settings) <> 'object' then raise exception 'invalid_settings'; end if;
  update public.profiles set
    username = coalesce(p_username, username),
    display_name = coalesce(p_display_name, display_name),
    avatar_url = case when p_reset_avatar then google_avatar_url else coalesce(p_avatar_url, avatar_url) end,
    language = coalesce(p_language, language),
    settings = case when p_settings is null then settings else settings || p_settings end
  where id = uid;
end $$;

create or replace function public.touch_presence() returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.profiles set last_seen_at = now() where id = auth.uid();
$$;

create or replace function public.get_public_profile(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
    'created_at', p.created_at, 'last_seen_at', case when (p.settings->>'show_online')::boolean then p.last_seen_at end,
    'stats', jsonb_build_object('games_played', s.games_played, 'wins', s.wins, 'losses', s.losses, 'draws', s.draws,
       'best_streak', s.best_streak, 'current_streak', s.current_streak, 'xp', s.xp, 'level', s.level, 'rating', s.rating,
       'duel_played', s.duel_played, 'duel_wins', s.duel_wins, 'classic_played', s.classic_played, 'classic_wins', s.classic_wins),
    'is_friend', public.are_friends(auth.uid(), p.id),
    'blocked', exists (select 1 from public.blocks b where b.blocker_id = auth.uid() and b.blocked_id = p.id)
  )
  from public.profiles p join public.player_statistics s on s.player_id = p.id
  where p.id = p_id and p.status <> 'deleted';
$$;

create or replace function public.search_players(p_query text) returns table (id uuid, username text, display_name text, avatar_url text, level int)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.username, p.display_name, p.avatar_url, s.level
  from public.profiles p join public.player_statistics s on s.player_id = p.id
  where p.status = 'active' and p.id <> auth.uid()
    and char_length(btrim(p_query)) >= 2
    and (p.username ilike '%' || replace(replace(btrim(p_query), '%', ''), '_', '\_') || '%')
    and not exists (select 1 from public.blocks b where b.blocker_id = p.id and b.blocked_id = auth.uid())
  order by (lower(p.username) = lower(btrim(p_query))) desc, p.username
  limit 20;
$$;

-- =====================================================================
-- Amis et blocages
-- =====================================================================
create or replace function public.send_friend_request(p_target uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); rev uuid;
begin
  if p_target = uid then raise exception 'cannot_friend_self'; end if;
  if not exists (select 1 from public.profiles where id = p_target and status = 'active') then raise exception 'player_not_found'; end if;
  if public.is_blocked_between(uid, p_target) then raise exception 'blocked'; end if;
  if public.are_friends(uid, p_target) then return 'already_friends'; end if;
  select id into rev from public.friendship_requests where sender_id = p_target and receiver_id = uid and status = 'pending';
  if rev is not null then
    perform public.respond_friend_request(rev, true);
    return 'accepted';
  end if;
  insert into public.friendship_requests (sender_id, receiver_id) values (uid, p_target)
  on conflict do nothing;
  if found then
    perform public.notify(p_target, 'friend_request', jsonb_build_object('from', uid, 'username', (select username from public.profiles where id = uid)));
  end if;
  return 'sent';
end $$;

create or replace function public.respond_friend_request(p_request uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); r public.friendship_requests;
begin
  select * into r from public.friendship_requests where id = p_request for update;
  if not found or r.receiver_id <> uid or r.status <> 'pending' then raise exception 'request_not_found'; end if;
  if p_accept and public.is_blocked_between(r.sender_id, r.receiver_id) then raise exception 'blocked'; end if;
  update public.friendship_requests set status = case when p_accept then 'accepted'::public.request_status else 'declined' end, responded_at = now() where id = p_request;
  if p_accept then
    insert into public.friendships (user_a, user_b) values (least(r.sender_id, r.receiver_id), greatest(r.sender_id, r.receiver_id)) on conflict do nothing;
    perform public.notify(r.sender_id, 'friend_accepted', jsonb_build_object('from', uid, 'username', (select username from public.profiles where id = uid)));
  end if;
end $$;

create or replace function public.cancel_friend_request(p_request uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user();
begin
  update public.friendship_requests set status = 'cancelled', responded_at = now()
  where id = p_request and sender_id = uid and status = 'pending';
end $$;

create or replace function public.remove_friend(p_friend uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user();
begin
  delete from public.friendships where user_a = least(uid, p_friend) and user_b = greatest(uid, p_friend);
end $$;

create or replace function public.block_user(p_target uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user();
begin
  if p_target = uid then raise exception 'cannot_block_self'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (uid, p_target) on conflict do nothing;
  delete from public.friendships where user_a = least(uid, p_target) and user_b = greatest(uid, p_target);
  update public.friendship_requests set status = 'cancelled', responded_at = now()
  where status = 'pending' and ((sender_id = uid and receiver_id = p_target) or (sender_id = p_target and receiver_id = uid));
  -- Retire les invitations de salle en attente entre les deux comptes.
  update public.room_members m set status = 'rejected'
  from public.game_rooms r
  where m.room_id = r.id and r.status = 'open' and m.status = 'pending'
    and ((r.host_id = uid and m.player_id = p_target) or (r.host_id = p_target and m.player_id = uid));
end $$;

create or replace function public.unblock_user(p_target uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user();
begin
  delete from public.blocks where blocker_id = uid and blocked_id = p_target;
end $$;

create or replace function public.list_friends() returns table (id uuid, username text, display_name text, avatar_url text, level int, last_seen_at timestamptz, since timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.username, p.display_name, p.avatar_url, s.level,
         case when (p.settings->>'show_online')::boolean then p.last_seen_at end, f.created_at
  from public.friendships f
  join public.profiles p on p.id = case when f.user_a = auth.uid() then f.user_b else f.user_a end
  join public.player_statistics s on s.player_id = p.id
  where (f.user_a = auth.uid() or f.user_b = auth.uid()) and p.status <> 'deleted'
  order by p.username;
$$;

-- =====================================================================
-- Salles privées (code à six chiffres vérifié côté serveur)
-- =====================================================================
create or replace function public.gen_room_code() returns char(6)
language plpgsql security definer set search_path = public, pg_temp as $$
declare c char(6); i int := 0;
begin
  loop
    c := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000 + 1000000) % 1000000)::text, 6, '0');
    exit when not exists (select 1 from public.game_rooms where code = c and status = 'open');
    i := i + 1;
    if i > 50 then raise exception 'code_generation_failed'; end if;
  end loop;
  return c;
end $$;

create or replace function public.create_room(p_mode public.game_mode, p_max_players int default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); r public.game_rooms; maxp int;
begin
  maxp := case when p_mode = 'duel' then 2 else coalesce(p_max_players, 4) end;
  if p_mode = 'classic' and maxp not between 2 and 4 then raise exception 'invalid_capacity'; end if;
  -- Ferme les salles ouvertes précédentes de cet hôte.
  update public.game_rooms set status = 'closed' where host_id = uid and status = 'open';
  insert into public.game_rooms (code, host_id, mode, max_players) values (public.gen_room_code(), uid, p_mode, maxp) returning * into r;
  insert into public.room_members (room_id, player_id, status) values (r.id, uid, 'accepted');
  return to_jsonb(r);
end $$;

create or replace function public.join_room(p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); r public.game_rooms; m public.room_members; accepted int;
begin
  if p_code !~ '^[0-9]{6}$' then raise exception 'room_not_found'; end if;
  select * into r from public.game_rooms where code = p_code order by created_at desc limit 1 for update;
  if not found or r.status = 'closed' then raise exception 'room_not_found'; end if;
  if r.status = 'started' then
    if exists (select 1 from public.game_players where game_id = r.game_id and player_id = uid) then
      return jsonb_build_object('room', to_jsonb(r), 'status', 'in_game');
    end if;
    raise exception 'game_already_started';
  end if;
  if r.status = 'expired' or r.expires_at < now() then
    update public.game_rooms set status = 'expired' where id = r.id and status = 'open';
    raise exception 'room_expired';
  end if;
  if public.is_blocked_between(uid, r.host_id) then raise exception 'room_not_found'; end if;
  select * into m from public.room_members where room_id = r.id and player_id = uid;
  if found and m.status in ('accepted', 'pending') then
    return jsonb_build_object('room', to_jsonb(r), 'status', m.status);
  end if;
  if found and m.status = 'rejected' then raise exception 'join_refused'; end if;
  select count(*) into accepted from public.room_members where room_id = r.id and status = 'accepted';
  if accepted >= r.max_players then raise exception 'room_full'; end if;
  insert into public.room_members (room_id, player_id, status) values (r.id, uid, 'pending')
  on conflict (room_id, player_id) do update set status = 'pending', joined_at = now();
  perform public.notify(r.host_id, 'room_request', jsonb_build_object('room_id', r.id, 'from', uid, 'username', (select username from public.profiles where id = uid)));
  return jsonb_build_object('room', to_jsonb(r), 'status', 'pending');
end $$;

create or replace function public.respond_room_member(p_room uuid, p_player uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); r public.game_rooms; accepted int;
begin
  select * into r from public.game_rooms where id = p_room for update;
  if not found or r.host_id <> uid then raise exception 'not_room_host'; end if;
  if r.status <> 'open' then raise exception 'room_not_open'; end if;
  if p_accept then
    select count(*) into accepted from public.room_members where room_id = p_room and status = 'accepted';
    if accepted >= r.max_players then raise exception 'room_full'; end if;
  end if;
  update public.room_members set status = case when p_accept then 'accepted'::public.member_status else 'rejected' end
  where room_id = p_room and player_id = p_player and status = 'pending';
end $$;

create or replace function public.invite_to_room(p_room uuid, p_friend uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room;
  if not found or r.status <> 'open' then raise exception 'room_not_open'; end if;
  if not exists (select 1 from public.room_members where room_id = p_room and player_id = uid and status = 'accepted') then raise exception 'not_room_member'; end if;
  if not public.are_friends(uid, p_friend) then raise exception 'not_friends'; end if;
  if public.is_blocked_between(uid, p_friend) or public.is_blocked_between(r.host_id, p_friend) then raise exception 'blocked'; end if;
  insert into public.room_members (room_id, player_id, status, invited) values (p_room, p_friend, 'pending', true)
  on conflict (room_id, player_id) do update set invited = true where public.room_members.status <> 'accepted';
  perform public.notify(p_friend, 'game_invite', jsonb_build_object('room_id', p_room, 'code', r.code, 'mode', r.mode, 'from', uid,
    'username', (select username from public.profiles where id = uid)));
end $$;

-- Un invité accepte l'invitation : il entre directement (l'hôte l'a désigné).
create or replace function public.accept_room_invite(p_room uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); r public.game_rooms; accepted int;
begin
  select * into r from public.game_rooms where id = p_room for update;
  if not found or r.status <> 'open' or r.expires_at < now() then raise exception 'room_expired'; end if;
  if not exists (select 1 from public.room_members where room_id = p_room and player_id = uid and invited) then raise exception 'no_invite'; end if;
  select count(*) into accepted from public.room_members where room_id = p_room and status = 'accepted';
  if accepted >= r.max_players then raise exception 'room_full'; end if;
  update public.room_members set status = 'accepted' where room_id = p_room and player_id = uid;
end $$;

-- L'hôte quitte avant le lancement : transfert au membre accepté le plus ancien, sinon fermeture.
create or replace function public.leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); r public.game_rooms; heir uuid;
begin
  select * into r from public.game_rooms where id = p_room for update;
  if not found or r.status <> 'open' then return; end if;
  update public.room_members set status = 'left' where room_id = p_room and player_id = uid;
  if r.host_id = uid then
    select player_id into heir from public.room_members
    where room_id = p_room and status = 'accepted' and player_id <> uid order by joined_at limit 1;
    if heir is null then
      update public.game_rooms set status = 'closed' where id = p_room;
    else
      update public.game_rooms set host_id = heir where id = p_room;
    end if;
  end if;
end $$;

-- =====================================================================
-- Parties : création et transitions [service]
-- =====================================================================
create or replace function public.create_game(
  p_mode public.game_mode, p_players uuid[], p_colors text[], p_state jsonb, p_turn_deadline timestamptz,
  p_room uuid default null, p_tournament_match uuid default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare gid uuid; i int;
begin
  insert into public.games (room_id, tournament_match_id, mode, rules_version, state, version, current_player_id, turn_deadline)
  values (p_room, p_tournament_match, p_mode, p_state->>'rulesVersion', p_state, (p_state->>'version')::int, p_players[1], p_turn_deadline)
  returning id into gid;
  for i in 1 .. array_length(p_players, 1) loop
    insert into public.game_players (game_id, player_id, seat, color) values (gid, p_players[i], i - 1, p_colors[i]);
  end loop;
  if p_room is not null then
    -- Verrou : une salle ne lance qu'une seule partie, même avec des demandes simultanées.
    update public.game_rooms set status = 'started', game_id = gid where id = p_room and status = 'open' and game_id is null;
    if not found then raise exception 'room_not_open'; end if;
  end if;
  if p_tournament_match is not null then
    update public.tournament_matches set game_id = gid, status = 'playing' where id = p_tournament_match;
  end if;
  return gid;
end $$;

-- Valide et enregistre une transition dans une seule transaction.
-- * request_id déjà connu  → restitue le résultat initial (replayed = true)
-- * version attendue périmée → refus 'stale_version' + état confirmé courant
create or replace function public.commit_game_transition(
  p_game uuid, p_request_id text, p_player uuid, p_expected_version int, p_state jsonb,
  p_action jsonb, p_events jsonb, p_dice int, p_turn_deadline timestamptz
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare g public.games; prior public.game_moves; newv int := (p_state->>'version')::int;
begin
  select * into prior from public.game_moves where request_id = p_request_id;
  if found then
    select * into g from public.games where id = prior.game_id;
    return jsonb_build_object('ok', true, 'replayed', true, 'version', g.version, 'state', g.state);
  end if;
  select * into g from public.games where id = p_game for update;
  if not found then raise exception 'game_not_found'; end if;
  if g.status <> 'active' or g.version <> p_expected_version or newv <> p_expected_version + 1 then
    return jsonb_build_object('ok', false, 'error', case when g.status <> 'active' then 'game_over' else 'stale_version' end,
                              'replayed', false, 'version', g.version, 'state', g.state);
  end if;
  update public.games set
    state = p_state, version = newv,
    current_player_id = (p_state->'players'->((p_state->>'currentIndex')::int)->>'id')::uuid,
    turn_deadline = case when p_state->>'phase' = 'finished' then null else p_turn_deadline end,
    status = case when p_state->>'phase' = 'finished' then 'finished'::public.game_status else 'active' end
  where id = p_game;
  insert into public.game_moves (game_id, version, request_id, player_id, action, events, dice)
  values (p_game, newv, p_request_id, p_player, p_action, coalesce(p_events, '[]'::jsonb), p_dice);
  if p_state->>'phase' = 'finished' then perform public.close_game(p_game); end if;
  return jsonb_build_object('ok', true, 'replayed', false, 'version', newv, 'state', p_state);
end $$;

-- Barème : miroir de src/engine/scoring.ts
create or replace function public.reward_for(p_mode public.game_mode, p_placement int, p_abandoned boolean)
returns table (rating int, xp int, points int)
language plpgsql immutable set search_path = public, pg_temp as $$
declare r int[]; x int[]; p int[]; i int;
begin
  if p_mode = 'duel' then r := '{25,-15}'; x := '{60,20}'; p := '{50,5}';
  else r := '{30,10,-5,-15}'; x := '{80,45,30,20}'; p := '{80,30,10,5}'; end if;
  i := least(greatest(p_placement, 1), array_length(r, 1));
  if p_abandoned then return query select r[i] - 10, 0, 0;
  else return query select r[i], x[i], p[i]; end if;
end $$;

create or replace function public.level_for_xp(p_xp int) returns int language sql immutable set search_path = public, pg_temp as $$ select p_xp / 250 + 1 $$;

-- Clôture officielle et idempotente d'une partie : statistiques, classements, points, notifications, tournoi.
create or replace function public.close_game(p_game uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  g public.games; gp record; rw record; ranking jsonb; v_place int; v_aband boolean;
  dur int; tz text := public.board_tz(); wk date; mo date; old_level int; new_xp int; n int;
begin
  select * into g from public.games where id = p_game for update;
  if not found or g.closed_at is not null then return; end if;
  ranking := g.state->'ranking';
  dur := greatest(0, extract(epoch from (now() - g.started_at))::int);
  wk := date_trunc('week', now() at time zone tz)::date;
  mo := date_trunc('month', now() at time zone tz)::date;
  select count(*) into n from public.game_players where game_id = p_game;
  for gp in select * from public.game_players where game_id = p_game for update loop
    select (ord - 1)::int + 1 into v_place from jsonb_array_elements_text(ranking) with ordinality as t(pid, ord) where pid = gp.player_id::text;
    v_place := coalesce(v_place, n);
    select coalesce((select (pl->>'status') = 'abandoned' from jsonb_array_elements(g.state->'players') pl where pl->>'id' = gp.player_id::text), false) into v_aband;
    select * into rw from public.reward_for(g.mode, v_place, v_aband);
    update public.game_players set placement = v_place, abandoned = v_aband,
      rating_delta = rw.rating, xp_gained = rw.xp, points_gained = rw.points
    where game_id = p_game and player_id = gp.player_id;

    select level, xp + rw.xp into old_level, new_xp from public.player_statistics where player_id = gp.player_id for update;
    update public.player_statistics set
      games_played = games_played + 1,
      wins = wins + (v_place = 1)::int,
      losses = losses + (v_place > 1)::int,
      abandons = abandons + v_aband::int,
      current_streak = case when v_place = 1 then current_streak + 1 else 0 end,
      best_streak = greatest(best_streak, case when v_place = 1 then current_streak + 1 else 0 end),
      total_duration_seconds = total_duration_seconds + dur,
      duel_played = duel_played + (g.mode = 'duel')::int,
      duel_wins = duel_wins + (g.mode = 'duel' and v_place = 1)::int,
      classic_played = classic_played + (g.mode = 'classic')::int,
      classic_wins = classic_wins + (g.mode = 'classic' and v_place = 1)::int,
      xp = new_xp,
      level = public.level_for_xp(new_xp),
      rating = greatest(0, rating + rw.rating),
      updated_at = now()
    where player_id = gp.player_id;

    -- Classements hebdomadaire et mensuel (le global lit directement le rating).
    insert into public.leaderboard_entries as le (period, period_start, player_id, score, wins, games)
    values ('weekly', wk, gp.player_id, rw.rating, (v_place = 1)::int, 1),
           ('monthly', mo, gp.player_id, rw.rating, (v_place = 1)::int, 1)
    on conflict (period, period_start, player_id) do update
      set score = le.score + excluded.score, wins = le.wins + excluded.wins, games = le.games + 1, updated_at = now();

    if rw.points > 0 then
      perform public.credit_points(gp.player_id, rw.points, 'game_reward', 'game', p_game::text);
    end if;
    perform public.notify(gp.player_id, 'game_result', jsonb_build_object('game_id', p_game, 'placement', v_place,
      'points', rw.points, 'xp', rw.xp, 'rating', rw.rating, 'mode', g.mode));
    if public.level_for_xp(new_xp) > old_level then
      perform public.notify(gp.player_id, 'level_up', jsonb_build_object('level', public.level_for_xp(new_xp)));
    end if;
  end loop;

  update public.games set closed_at = now(), ended_at = coalesce(ended_at, now()), status = 'finished',
    winner_id = (g.state->>'winnerId')::uuid where id = p_game;
  if g.tournament_match_id is not null then
    perform public.resolve_tournament_match(g.tournament_match_id, (g.state->>'winnerId')::uuid);
  end if;
end $$;

-- Historique officiel identique pour tous les participants.
create or replace function public.get_game_history(p_player uuid default null, p_limit int default 30)
returns table (game_id uuid, mode public.game_mode, ended_at timestamptz, duration_seconds int, placement int,
               abandoned boolean, rating_delta int, xp_gained int, points_gained int, players jsonb, tournament boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select g.id, g.mode, g.ended_at, extract(epoch from (g.ended_at - g.started_at))::int, me.placement, me.abandoned,
         me.rating_delta, me.xp_gained, me.points_gained,
         (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url,
                  'color', x.color, 'placement', x.placement, 'abandoned', x.abandoned) order by x.placement)
          from public.game_players x join public.profiles p on p.id = x.player_id where x.game_id = g.id),
         g.tournament_match_id is not null
  from public.game_players me join public.games g on g.id = me.game_id
  where me.player_id = coalesce(p_player, auth.uid()) and g.closed_at is not null
  order by g.ended_at desc
  limit least(greatest(p_limit, 1), 100);
$$;

create or replace function public.my_active_game() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select g.id from public.games g join public.game_players gp on gp.game_id = g.id
  where gp.player_id = auth.uid() and g.status = 'active'
    and not coalesce((select (pl->>'status') = 'abandoned' from jsonb_array_elements(g.state->'players') pl where pl->>'id' = auth.uid()::text), false)
  order by g.started_at desc limit 1;
$$;

create or replace function public.heartbeat_game(p_game uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.game_players set last_seen_at = now() where game_id = p_game and player_id = auth.uid();
  update public.profiles set last_seen_at = now() where id = auth.uid();
$$;

-- =====================================================================
-- Matchmaking [service] — au plus une partie par joueur et par recherche
-- =====================================================================
create or replace function public.mm_enqueue(p_player uuid, p_mode public.game_mode) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare qid uuid;
begin
  update public.matchmaking_queue set status = 'expired' where player_id = p_player and status = 'searching' and expires_at < now();
  select id into qid from public.matchmaking_queue where player_id = p_player and status = 'searching';
  if qid is not null then
    update public.matchmaking_queue set mode = p_mode where id = qid;
    return qid;
  end if;
  insert into public.matchmaking_queue (player_id, mode) values (p_player, p_mode)
  on conflict (player_id) where status = 'searching' do update set mode = excluded.mode
  returning id into qid;
  return qid;
end $$;

create or replace function public.mm_try_match(p_mode public.game_mode) returns table (queue_id uuid, player_id uuid)
language plpgsql security definer set search_path = public, pg_temp as $$
declare need int := case when p_mode = 'duel' then 2 else 4 end; ids uuid[]; pids uuid[];
begin
  select array_agg(q.id order by q.created_at), array_agg(q.player_id order by q.created_at) into ids, pids
  from (select mq.id, mq.player_id, mq.created_at from public.matchmaking_queue mq
        where mq.mode = p_mode and mq.status = 'searching' and mq.expires_at > now()
        order by mq.created_at limit need for update skip locked) q;
  if ids is null or array_length(ids, 1) < need then return; end if;
  update public.matchmaking_queue mq set status = 'matched', matched_at = now() where mq.id = any(ids);
  return query select unnest(ids), unnest(pids);
end $$;

create or replace function public.mm_attach_game(p_queue_ids uuid[], p_game uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.matchmaking_queue set game_id = p_game where id = any(p_queue_ids);
$$;

create or replace function public.mm_cancel() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.matchmaking_queue set status = 'cancelled' where player_id = auth.uid() and status = 'searching';
end $$;

create or replace function public.mm_queue_size(p_mode public.game_mode) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.matchmaking_queue where mode = p_mode and status = 'searching' and expires_at > now();
$$;

-- =====================================================================
-- Points virtuels : bonus quotidien
-- =====================================================================
create or replace function public.claim_daily_bonus() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); d text := (now() at time zone public.board_tz())::date::text; ok boolean;
begin
  ok := public.credit_points(uid, public.setting_int('daily_bonus_points', 25), 'daily_bonus', 'daily', d);
  if ok then perform public.notify(uid, 'reward', jsonb_build_object('kind', 'daily_bonus', 'points', public.setting_int('daily_bonus_points', 25))); end if;
  return jsonb_build_object('granted', ok, 'period', d, 'balance', (select balance from public.virtual_wallets where player_id = uid));
end $$;

-- =====================================================================
-- Classements
-- =====================================================================
create or replace function public.get_leaderboard(p_period public.period_type, p_friends_only boolean default false, p_limit int default 50)
returns table (rank bigint, player_id uuid, username text, display_name text, avatar_url text, level int, wins int, games int, score int)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare tz text := public.board_tz(); start date;
begin
  if p_period = 'global' then
    return query
      select row_number() over (order by s.rating desc, s.wins desc, s.games_played asc, p.created_at asc), p.id, p.username, p.display_name, p.avatar_url,
             s.level, s.wins, s.games_played, s.rating
      from public.player_statistics s join public.profiles p on p.id = s.player_id
      where p.status = 'active' and s.games_played > 0
        and (not p_friends_only or p.id = auth.uid() or public.are_friends(auth.uid(), p.id))
      order by 1 limit least(p_limit, 200);
  else
    start := case when p_period = 'weekly' then date_trunc('week', now() at time zone tz)::date else date_trunc('month', now() at time zone tz)::date end;
    return query
      select row_number() over (order by e.score desc, e.wins desc, e.games asc, e.updated_at asc), p.id, p.username, p.display_name, p.avatar_url,
             s.level, e.wins, e.games, e.score
      from public.leaderboard_entries e join public.profiles p on p.id = e.player_id join public.player_statistics s on s.player_id = p.id
      where e.period = p_period and e.period_start = start and p.status = 'active'
        and (not p_friends_only or p.id = auth.uid() or public.are_friends(auth.uid(), p.id))
      order by 1 limit least(p_limit, 200);
  end if;
end $$;

-- =====================================================================
-- Notifications
-- =====================================================================
create or replace function public.mark_notifications_read(p_ids uuid[] default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids));
$$;

-- =====================================================================
-- Chat et réactions : limitation du spam (trigger)
-- =====================================================================
create or replace function public.guard_game_message() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare recent int; last_body text;
begin
  perform public.require_user();
  if not exists (select 1 from public.game_players where game_id = new.game_id and player_id = new.sender_id) then
    raise exception 'not_a_participant';
  end if;
  new.body := btrim(new.body);
  select count(*) into recent from public.game_messages where sender_id = new.sender_id and created_at > now() - interval '10 seconds';
  if recent >= 5 then raise exception 'rate_limited'; end if;
  select body into last_body from public.game_messages where sender_id = new.sender_id and game_id = new.game_id
    and created_at > now() - interval '30 seconds' order by created_at desc limit 1;
  if last_body is not null and lower(last_body) = lower(new.body) then raise exception 'duplicate_message'; end if;
  new.created_at := now();
  return new;
end $$;
create trigger game_messages_guard before insert on public.game_messages for each row execute function public.guard_game_message();

create or replace function public.guard_game_reaction() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.require_user();
  if not exists (select 1 from public.game_players where game_id = new.game_id and player_id = new.sender_id) then
    raise exception 'not_a_participant';
  end if;
  if exists (select 1 from public.game_reactions where sender_id = new.sender_id and created_at > now() - interval '1500 milliseconds') then
    raise exception 'rate_limited';
  end if;
  new.created_at := now();
  return new;
end $$;
create trigger game_reactions_guard before insert on public.game_reactions for each row execute function public.guard_game_reaction();

-- =====================================================================
-- Signalements et modération
-- =====================================================================
create or replace function public.report_player(p_reported uuid, p_reason text, p_details text default null, p_message uuid default null, p_game uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); rid uuid; excerpt text;
begin
  if p_reported = uid then raise exception 'cannot_report_self'; end if;
  if (select count(*) from public.reports where reporter_id = uid and created_at > now() - interval '1 hour') >= 10 then raise exception 'rate_limited'; end if;
  if p_message is not null then select left(body, 300) into excerpt from public.game_messages where id = p_message and sender_id = p_reported; end if;
  insert into public.reports (reporter_id, reported_id, message_id, message_excerpt, game_id, reason, details)
  values (uid, p_reported, p_message, excerpt, p_game, p_reason, p_details) returning id into rid;
  return rid;
end $$;

create or replace function public.mod_list_reports(p_status public.report_status default 'open')
returns table (id uuid, created_at timestamptz, reason text, details text, message_excerpt text, status public.report_status,
               reporter jsonb, reported jsonb, game_id uuid)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  return query select r.id, r.created_at, r.reason, r.details, r.message_excerpt, r.status,
    jsonb_build_object('id', a.id, 'username', a.username), jsonb_build_object('id', b.id, 'username', b.username, 'status', b.status), r.game_id
  from public.reports r join public.profiles a on a.id = r.reporter_id join public.profiles b on b.id = r.reported_id
  where r.status = p_status order by r.created_at limit 200;
end $$;

create or replace function public.mod_handle_report(p_report uuid, p_status public.report_status, p_resolution text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  update public.reports set status = p_status, resolution = p_resolution, handled_by = auth.uid(), handled_at = now() where id = p_report;
  perform public.audit('report_' || p_status::text, (select reported_id from public.reports where id = p_report), p_resolution, jsonb_build_object('report_id', p_report));
end $$;

-- Modérateur : suspension de 7 jours au plus d'un joueur. Administrateur : sans limite.
create or replace function public.mod_suspend(p_player uuid, p_days int, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare is_admin boolean := public.has_role('admin'); target public.profiles;
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  select * into target from public.profiles where id = p_player;
  if not found then raise exception 'player_not_found'; end if;
  if target.role <> 'player' and not is_admin then raise exception 'forbidden'; end if;
  if not is_admin and (p_days is null or p_days < 1 or p_days > 7) then raise exception 'moderator_limit_7_days'; end if;
  update public.profiles set status = 'suspended', suspended_until = case when p_days is null then null else now() + make_interval(days => p_days) end where id = p_player;
  perform public.audit('suspend', p_player, p_reason, jsonb_build_object('days', p_days));
end $$;

create or replace function public.admin_reactivate(p_player uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  update public.profiles set status = 'active', suspended_until = null where id = p_player and status = 'suspended';
  perform public.audit('reactivate', p_player, p_reason);
end $$;

create or replace function public.admin_set_role(p_player uuid, p_role public.app_role, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  if p_player = auth.uid() then raise exception 'cannot_change_own_role'; end if;
  update public.profiles set role = p_role where id = p_player;
  perform public.audit('set_role', p_player, p_reason, jsonb_build_object('role', p_role));
end $$;

create or replace function public.admin_adjust_points(p_player uuid, p_amount int, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  perform public.credit_points(p_player, p_amount, 'admin_adjustment', 'admin', gen_random_uuid()::text, auth.uid(), p_reason);
  perform public.audit('adjust_points', p_player, p_reason, jsonb_build_object('amount', p_amount));
end $$;

create or replace function public.admin_list_players(p_query text default '', p_limit int default 50, p_offset int default 0)
returns table (id uuid, username text, display_name text, email text, role public.app_role, status public.account_status,
               suspended_until timestamptz, created_at timestamptz, last_seen_at timestamptz, games_played int, rating int, balance bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  return query select p.id, p.username, p.display_name,
    case when public.has_role('admin') then u.email::text end, p.role, p.status, p.suspended_until, p.created_at, p.last_seen_at,
    s.games_played, s.rating, w.balance
  from public.profiles p join public.player_statistics s on s.player_id = p.id join public.virtual_wallets w on w.player_id = p.id
  left join auth.users u on u.id = p.id
  where p_query = '' or p.username ilike '%' || p_query || '%' or p.display_name ilike '%' || p_query || '%'
  order by p.created_at desc limit least(p_limit, 200) offset greatest(p_offset, 0);
end $$;

create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'players', (select count(*) from public.profiles where status <> 'deleted'),
    'active_24h', (select count(*) from public.profiles where last_seen_at > now() - interval '24 hours'),
    'games_active', (select count(*) from public.games where status = 'active'),
    'games_finished', (select count(*) from public.games where status = 'finished'),
    'games_24h', (select count(*) from public.games where started_at > now() - interval '24 hours'),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'searching', (select count(*) from public.matchmaking_queue where status = 'searching' and expires_at > now()),
    'tournaments_running', (select count(*) from public.tournaments where status = 'running')
  );
end $$;

create or replace function public.admin_audit(p_limit int default 100)
returns setof public.admin_audit_log language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  return query select * from public.admin_audit_log order by created_at desc limit least(p_limit, 500);
end $$;

create or replace function public.admin_set_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  insert into public.app_settings (key, value, updated_by, updated_at) values (p_key, p_value, auth.uid(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  perform public.audit('set_setting', null, p_key, jsonb_build_object('value', p_value));
end $$;

-- =====================================================================
-- Tournois
-- =====================================================================
create or replace function public.admin_create_tournament(
  p_name text, p_mode public.game_mode, p_capacity int, p_starts_at timestamptz, p_registration_closes_at timestamptz,
  p_prize_points int[] default '{500,250,100}', p_min_level int default 1, p_description text default null, p_min_participants int default 2
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare tid uuid;
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  if p_mode = 'classic' and p_capacity not in (4, 16, 64) then raise exception 'classic_capacity_4_16_64'; end if;
  if p_starts_at <= now() then raise exception 'start_in_past'; end if;
  insert into public.tournaments (name, description, mode, capacity, starts_at, registration_closes_at, prize_points, min_level, min_participants, created_by)
  values (p_name, p_description, p_mode, p_capacity, p_starts_at, p_registration_closes_at, p_prize_points, p_min_level, greatest(2, p_min_participants), auth.uid())
  returning id into tid;
  perform public.audit('create_tournament', null, p_name, jsonb_build_object('tournament_id', tid));
  return tid;
end $$;

create or replace function public.admin_update_tournament(p_id uuid, p_patch jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tournaments;
begin
  if not public.has_role('admin') then raise exception 'forbidden'; end if;
  select * into t from public.tournaments where id = p_id for update;
  if t.status not in ('draft', 'registration') and (p_patch ? 'capacity' or p_patch ? 'mode') then raise exception 'tournament_already_started'; end if;
  update public.tournaments set
    name = coalesce(p_patch->>'name', name),
    description = coalesce(p_patch->>'description', description),
    starts_at = coalesce((p_patch->>'starts_at')::timestamptz, starts_at),
    registration_closes_at = coalesce((p_patch->>'registration_closes_at')::timestamptz, registration_closes_at),
    min_level = coalesce((p_patch->>'min_level')::int, min_level),
    status = case when p_patch->>'status' in ('cancelled', 'registration', 'draft') then (p_patch->>'status')::public.tournament_status else status end
  where id = p_id;
  perform public.audit('update_tournament', null, t.name, p_patch || jsonb_build_object('tournament_id', p_id));
end $$;

create or replace function public.register_tournament(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); t public.tournaments; cnt int; lvl int;
begin
  select * into t from public.tournaments where id = p_id for update;
  if not found then raise exception 'tournament_not_found'; end if;
  if t.status <> 'registration' or now() > t.registration_closes_at then raise exception 'registration_closed'; end if;
  if exists (select 1 from public.tournament_participants where tournament_id = p_id and player_id = uid and status <> 'withdrawn') then raise exception 'already_registered'; end if;
  select level into lvl from public.player_statistics where player_id = uid;
  if lvl < t.min_level then raise exception 'level_too_low'; end if;
  select count(*) into cnt from public.tournament_participants where tournament_id = p_id and status = 'registered';
  if cnt >= t.capacity then raise exception 'tournament_full'; end if;
  insert into public.tournament_participants (tournament_id, player_id) values (p_id, uid)
  on conflict (tournament_id, player_id) do update set status = 'registered', registered_at = now();
end $$;

create or replace function public.withdraw_tournament(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user();
begin
  if (select status from public.tournaments where id = p_id) <> 'registration' then raise exception 'registration_closed'; end if;
  update public.tournament_participants set status = 'withdrawn' where tournament_id = p_id and player_id = uid;
end $$;

-- Ajoute un joueur qualifié au match suivant et propage les exemptions.
create or replace function public.resolve_tournament_match(p_match uuid, p_winner uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.tournament_matches; nxt public.tournament_matches; feeders int; resolved int; t public.tournaments; loser uuid; g public.games;
begin
  select * into m from public.tournament_matches where id = p_match for update;
  if m.status in ('finished') then return; end if;
  update public.tournament_matches set winner_id = p_winner, status = case when m.status = 'pending' or m.status = 'bye' then 'bye'::public.match_status else 'finished' end
  where id = p_match;
  select * into t from public.tournaments where id = m.tournament_id;
  -- Les perdants sont éliminés à ce tour.
  if m.game_id is not null then select * into g from public.games where id = m.game_id; end if;
  foreach loser in array m.player_ids loop
    if loser is distinct from p_winner then
      update public.tournament_participants set status = case when status = 'forfeit' then status
          when m.game_id is not null and coalesce((select abandoned from public.game_players where game_id = m.game_id and player_id = loser), false) then 'forfeit'::public.participant_status
          else 'eliminated' end,
        eliminated_round = m.round
      where tournament_id = m.tournament_id and player_id = loser;
    end if;
  end loop;
  if m.next_match_id is null then
    -- Finale : clôture et classement final.
    perform public.finish_tournament(m.tournament_id, p_winner);
    return;
  end if;
  select * into nxt from public.tournament_matches where id = m.next_match_id for update;
  if p_winner is not null then
    update public.tournament_matches set player_ids = array_append(player_ids, p_winner) where id = nxt.id;
  end if;
  select count(*), count(*) filter (where status in ('finished', 'bye')) into feeders, resolved
  from public.tournament_matches where next_match_id = nxt.id;
  if resolved = feeders then
    select * into nxt from public.tournament_matches where id = nxt.id;
    update public.tournaments set current_round = greatest(current_round, nxt.round) where id = m.tournament_id;
    if coalesce(array_length(nxt.player_ids, 1), 0) >= 2 then
      update public.tournament_matches set status = 'ready', ready_at = now() where id = nxt.id;
    else
      perform public.resolve_tournament_match(nxt.id, nxt.player_ids[1]);
    end if;
  end if;
end $$;

create or replace function public.finish_tournament(p_id uuid, p_winner uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tournaments; r record; i int := 0;
begin
  select * into t from public.tournaments where id = p_id for update;
  if t.status = 'finished' then return; end if;
  update public.tournament_participants set status = 'winner', final_rank = 1 where tournament_id = p_id and player_id = p_winner;
  -- Départage : tour d'élimination le plus tardif, puis place dans la dernière partie, puis rating.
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

-- Démarrage : construction du tableau [service ou admin].
create or replace function public.start_tournament(p_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.tournaments; table_size int; n int; slots int; rounds int; r int; s int; players uuid[];
  match_ids uuid[]; prev_ids uuid[]; mid uuid; i int; pl uuid[]; total_slots int;
begin
  if auth.uid() is not null and not public.has_role('admin') then raise exception 'forbidden'; end if;
  select * into t from public.tournaments where id = p_id for update;
  if t.status <> 'registration' then return 'not_in_registration'; end if;
  select array_agg(tp.player_id order by s2.rating desc, tp.registered_at) into players
  from public.tournament_participants tp join public.player_statistics s2 on s2.player_id = tp.player_id
  join public.profiles p on p.id = tp.player_id
  where tp.tournament_id = p_id and tp.status = 'registered' and p.status = 'active';
  n := coalesce(array_length(players, 1), 0);
  if n < t.min_participants then
    update public.tournaments set status = 'cancelled' where id = p_id;
    insert into public.notifications (user_id, type, payload)
      select player_id, 'system', jsonb_build_object('kind', 'tournament_cancelled', 'tournament_id', p_id, 'name', t.name)
      from public.tournament_participants where tournament_id = p_id and status = 'registered';
    return 'cancelled_not_enough_players';
  end if;
  table_size := case when t.mode = 'duel' then 2 else 4 end;
  rounds := 1; total_slots := table_size;
  while total_slots < n loop total_slots := total_slots * table_size; rounds := rounds + 1; end loop;
  update public.tournament_participants set status = 'active' where tournament_id = p_id and status = 'registered';
  -- Création des tours du dernier (finale) au premier pour relier next_match_id.
  prev_ids := array[]::uuid[];
  for r in reverse rounds .. 1 loop
    slots := (total_slots / table_size) / power(table_size, r - 1)::int;
    match_ids := array[]::uuid[];
    for s in 0 .. slots - 1 loop
      insert into public.tournament_matches (tournament_id, round, slot, next_match_id)
      values (p_id, r, s, case when r = rounds then null else prev_ids[s / table_size + 1] end)
      returning id into mid;
      match_ids := match_ids || mid;
    end loop;
    prev_ids := match_ids;
  end loop;
  -- prev_ids = matchs du 1er tour. Répartition en serpentin : les têtes de série sont séparées.
  slots := array_length(prev_ids, 1);
  for i in 1 .. n loop
    update public.tournament_participants set seed = i where tournament_id = p_id and player_id = players[i];
    update public.tournament_matches set player_ids = array_append(player_ids, players[i]) where id = prev_ids[((i - 1) % slots) + 1];
  end loop;
  update public.tournaments set status = 'running', current_round = 1 where id = p_id;
  for i in 1 .. slots loop
    select player_ids into pl from public.tournament_matches where id = prev_ids[i];
    if coalesce(array_length(pl, 1), 0) >= 2 then
      update public.tournament_matches set status = 'ready', ready_at = now() where id = prev_ids[i];
    end if;
  end loop;
  for i in 1 .. slots loop
    select player_ids into pl from public.tournament_matches where id = prev_ids[i];
    if coalesce(array_length(pl, 1), 0) < 2 then
      perform public.resolve_tournament_match(prev_ids[i], pl[1]);
    end if;
  end loop;
  insert into public.notifications (user_id, type, payload)
    select player_id, 'tournament_invite', jsonb_build_object('tournament_id', p_id, 'name', t.name, 'kind', 'started')
    from public.tournament_participants where tournament_id = p_id and status = 'active';
  return 'started';
end $$;

-- Réservation des matchs prêts pour création de partie [service].
create or replace function public.claim_ready_matches(p_limit int default 20)
returns table (match_id uuid, tournament_id uuid, mode public.game_mode, player_ids uuid[])
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return query
  with c as (
    select m.id from public.tournament_matches m
    where m.status = 'ready' and m.game_id is null
    order by m.ready_at limit p_limit for update skip locked
  )
  update public.tournament_matches m set status = 'playing'
  from c, public.tournaments t
  where m.id = c.id and t.id = m.tournament_id
  returning m.id, m.tournament_id, t.mode, m.player_ids;
end $$;

-- Maintenance périodique [service] : salles et recherches expirées.
create or replace function public.maintenance_sweep() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare a int; b int; c int;
begin
  update public.game_rooms set status = 'expired' where status = 'open' and expires_at < now();
  get diagnostics a = row_count;
  update public.matchmaking_queue set status = 'expired' where status = 'searching' and expires_at < now();
  get diagnostics b = row_count;
  -- Match trouvé sans partie créée (Edge Function interrompue) : remise en recherche.
  update public.matchmaking_queue set status = 'searching', matched_at = null, expires_at = now() + interval '2 minutes'
  where status = 'matched' and game_id is null and matched_at < now() - interval '30 seconds';
  get diagnostics c = row_count;
  -- Rappels de tournoi (une heure avant le début), une seule fois.
  insert into public.notifications (user_id, type, payload)
  select tp.player_id, 'tournament_soon', jsonb_build_object('tournament_id', t.id, 'name', t.name, 'starts_at', t.starts_at)
  from public.tournaments t join public.tournament_participants tp on tp.tournament_id = t.id and tp.status = 'registered'
  where t.status = 'registration' and t.starts_at between now() and now() + interval '1 hour'
    and not exists (select 1 from public.notifications n where n.user_id = tp.player_id and n.type = 'tournament_soon' and n.payload->>'tournament_id' = t.id::text);
  return jsonb_build_object('rooms_expired', a, 'queue_expired', b, 'queue_requeued', c);
end $$;

create or replace function public.due_tournaments() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from public.tournaments where status = 'registration' and starts_at <= now();
$$;

create or replace function public.overdue_games(p_limit int default 50) returns table (id uuid, version int)
language sql stable security definer set search_path = public, pg_temp as $$
  select id, version from public.games where status = 'active' and turn_deadline < now() order by turn_deadline limit p_limit;
$$;

-- Suppression de compte : anonymisation de l'historique, puis suppression de l'identité [service].
create or replace function public.anonymize_account(p_user uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.profiles set username = 'supprime_' || substr(replace(id::text, '-', ''), 1, 8), display_name = 'Compte supprimé',
    avatar_url = null, google_avatar_url = null, status = 'deleted', settings = '{}'::jsonb where id = p_user;
  delete from public.friendships where user_a = p_user or user_b = p_user;
  delete from public.friendship_requests where sender_id = p_user or receiver_id = p_user;
  delete from public.blocks where blocker_id = p_user or blocked_id = p_user;
  delete from public.notifications where user_id = p_user;
  update public.matchmaking_queue set status = 'cancelled' where player_id = p_user and status = 'searching';
  update public.game_messages set body = '[message supprimé]' where sender_id = p_user;
  delete from public.leaderboard_entries where player_id = p_user;
  insert into public.admin_audit_log (actor_id, action, target_id, reason) values (p_user, 'delete_account', p_user, 'self');
end $$;

-- =====================================================================
-- Privilèges d'exécution
-- =====================================================================
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.ensure_my_profile(), public.get_my_profile(), public.update_my_profile(text, text, text, text, jsonb, boolean),
  public.touch_presence(), public.get_public_profile(uuid), public.search_players(text),
  public.send_friend_request(uuid), public.respond_friend_request(uuid, boolean), public.cancel_friend_request(uuid),
  public.remove_friend(uuid), public.block_user(uuid), public.unblock_user(uuid), public.list_friends(),
  public.create_room(public.game_mode, int), public.join_room(text), public.respond_room_member(uuid, uuid, boolean),
  public.invite_to_room(uuid, uuid), public.accept_room_invite(uuid), public.leave_room(uuid),
  public.get_game_history(uuid, int), public.my_active_game(), public.heartbeat_game(uuid),
  public.mm_cancel(), public.mm_queue_size(public.game_mode), public.claim_daily_bonus(),
  public.get_leaderboard(public.period_type, boolean, int), public.mark_notifications_read(uuid[]),
  public.report_player(uuid, text, text, uuid, uuid), public.mod_list_reports(public.report_status),
  public.mod_handle_report(uuid, public.report_status, text), public.mod_suspend(uuid, int, text),
  public.admin_reactivate(uuid, text), public.admin_set_role(uuid, public.app_role, text),
  public.admin_adjust_points(uuid, int, text), public.admin_list_players(text, int, int), public.admin_stats(),
  public.admin_audit(int), public.admin_set_setting(text, jsonb),
  public.admin_create_tournament(text, public.game_mode, int, timestamptz, timestamptz, int[], int, text, int),
  public.admin_update_tournament(uuid, jsonb), public.register_tournament(uuid), public.withdraw_tournament(uuid),
  public.start_tournament(uuid), public.has_role(public.app_role), public.reward_for(public.game_mode, int, boolean),
  public.level_for_xp(int), public.are_friends(uuid, uuid)
to authenticated;
-- Les triggers et helpers internes restent exécutables via SECURITY DEFINER.
grant execute on all functions in schema public to service_role;
