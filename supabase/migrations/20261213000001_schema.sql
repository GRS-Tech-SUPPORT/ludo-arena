-- LUDO ARENA — Schéma principal
-- Ordre d'application : 0001_schema → 0002_functions → 0003_rls → 0004_realtime → 0005_cron

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------- Types ----------
create type public.app_role as enum ('player', 'moderator', 'admin');
create type public.account_status as enum ('active', 'suspended', 'deleted');
create type public.game_mode as enum ('duel', 'classic');
create type public.room_status as enum ('open', 'started', 'closed', 'expired');
create type public.member_status as enum ('pending', 'accepted', 'rejected', 'left');
create type public.game_status as enum ('active', 'finished', 'cancelled');
create type public.request_status as enum ('pending', 'accepted', 'declined', 'cancelled');
create type public.queue_status as enum ('searching', 'matched', 'cancelled', 'expired');
create type public.tournament_status as enum ('draft', 'registration', 'running', 'finished', 'cancelled');
create type public.participant_status as enum ('registered', 'active', 'eliminated', 'winner', 'forfeit', 'withdrawn');
create type public.match_status as enum ('pending', 'ready', 'playing', 'finished', 'bye');
create type public.report_status as enum ('open', 'reviewing', 'resolved', 'dismissed');
create type public.wallet_reason as enum ('signup_bonus', 'game_reward', 'daily_bonus', 'tournament_reward', 'admin_adjustment');
create type public.period_type as enum ('global', 'weekly', 'monthly');

-- ---------- Utilitaire ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public, pg_temp as $$ begin new.updated_at := now(); return new; end $$;

-- ---------- Profils ----------
-- L'e-mail reste dans auth.users (périmètre privé). Le profil est lié à l'identifiant stable Supabase.
create table public.profiles (
  id uuid primary key,
  username text not null unique check (username ~ '^[A-Za-z0-9_\-\.]{3,20}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_url text check (avatar_url is null or avatar_url ~ '^https://'),
  google_avatar_url text,
  role public.app_role not null default 'player',
  status public.account_status not null default 'active',
  suspended_until timestamptz,
  language text not null default 'fr' check (language in ('fr', 'ht', 'en')),
  settings jsonb not null default '{"sound":true,"volume":0.7,"animations":true,"reactions":true,"notifications":true,"show_online":true}'::jsonb,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_username_lower_idx on public.profiles (lower(username));
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();

create table public.player_statistics (
  player_id uuid primary key references public.profiles(id) on delete cascade,
  games_played int not null default 0,
  wins int not null default 0,
  losses int not null default 0,
  draws int not null default 0,
  abandons int not null default 0,
  current_streak int not null default 0,
  best_streak int not null default 0,
  total_duration_seconds bigint not null default 0,
  duel_played int not null default 0,
  duel_wins int not null default 0,
  classic_played int not null default 0,
  classic_wins int not null default 0,
  xp int not null default 0 check (xp >= 0),
  level int not null default 1,
  rating int not null default 1000,
  updated_at timestamptz not null default now()
);

-- ---------- Social ----------
create table public.friendship_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  status public.request_status not null default 'pending',
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (sender_id <> receiver_id)
);
create unique index friendship_requests_pending_uq on public.friendship_requests
  (least(sender_id, receiver_id), greatest(sender_id, receiver_id)) where status = 'pending';
create index friendship_requests_receiver_idx on public.friendship_requests (receiver_id, status);

create table public.friendships (
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
create index friendships_b_idx on public.friendships (user_b);

create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

-- ---------- Salles et parties ----------
create table public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  code char(6) not null check (code ~ '^[0-9]{6}$'),
  host_id uuid not null references public.profiles(id),
  mode public.game_mode not null,
  max_players int not null check (max_players between 2 and 4),
  status public.room_status not null default 'open',
  game_id uuid,
  expires_at timestamptz not null default now() + interval '30 minutes',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index game_rooms_open_code_uq on public.game_rooms (code) where status = 'open';
create trigger game_rooms_touch before update on public.game_rooms for each row execute function public.touch_updated_at();

create table public.room_members (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  status public.member_status not null default 'pending',
  invited boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (room_id, player_id)
);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references public.game_rooms(id),
  tournament_match_id uuid,
  mode public.game_mode not null,
  rules_version text not null,
  state jsonb not null,
  version int not null default 1,
  status public.game_status not null default 'active',
  current_player_id uuid,
  turn_deadline timestamptz,
  winner_id uuid references public.profiles(id),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_active_deadline_idx on public.games (turn_deadline) where status = 'active';
create trigger games_touch before update on public.games for each row execute function public.touch_updated_at();
alter table public.game_rooms add constraint game_rooms_game_fk foreign key (game_id) references public.games(id);

create table public.game_players (
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id),
  seat int not null check (seat between 0 and 3),
  color text not null check (color in ('blue', 'red', 'green', 'yellow')),
  placement int,
  abandoned boolean not null default false,
  rating_delta int,
  xp_gained int,
  points_gained int,
  last_seen_at timestamptz,
  primary key (game_id, player_id),
  unique (game_id, seat)
);
create index game_players_player_idx on public.game_players (player_id);

-- Journal des transitions confirmées. request_id assure l'idempotence ; (game_id, version) l'ordre.
create table public.game_moves (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games(id) on delete cascade,
  version int not null,
  request_id text not null unique,
  player_id uuid,
  action jsonb not null,
  events jsonb not null default '[]'::jsonb,
  dice smallint check (dice between 1 and 6),
  created_at timestamptz not null default now(),
  unique (game_id, version)
);

create table public.game_messages (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  body text not null check (char_length(btrim(body)) between 1 and 300),
  created_at timestamptz not null default now()
);
create index game_messages_game_idx on public.game_messages (game_id, created_at);
create index game_messages_sender_idx on public.game_messages (sender_id, created_at desc);

create table public.game_reactions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  target_player_id uuid references public.profiles(id),
  emoji text not null check (emoji in ('😂','😭','😡','😎','🔥','❤️','👏','😱','🤣','👍')),
  created_at timestamptz not null default now()
);
create index game_reactions_game_idx on public.game_reactions (game_id, created_at);

create table public.matchmaking_queue (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.profiles(id) on delete cascade,
  mode public.game_mode not null,
  status public.queue_status not null default 'searching',
  game_id uuid references public.games(id),
  created_at timestamptz not null default now(),
  matched_at timestamptz,
  expires_at timestamptz not null default now() + interval '3 minutes'
);
-- Au plus une recherche active par joueur.
create unique index matchmaking_one_active_uq on public.matchmaking_queue (player_id) where status = 'searching';
create index matchmaking_mode_idx on public.matchmaking_queue (mode, created_at) where status = 'searching';

-- Résultats d'entraînement : distincts des statistiques officielles.
create table public.training_results (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.profiles(id) on delete cascade,
  mode public.game_mode not null,
  difficulty text not null check (difficulty in ('easy', 'normal', 'hard')),
  won boolean not null,
  duration_seconds int not null check (duration_seconds >= 0),
  created_at timestamptz not null default now()
);

-- ---------- Tournois ----------
create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 80),
  description text,
  mode public.game_mode not null,
  capacity int not null check (capacity in (2, 4, 8, 16, 32, 64)),
  min_participants int not null default 2,
  min_level int not null default 1,
  starts_at timestamptz not null,
  registration_closes_at timestamptz not null,
  status public.tournament_status not null default 'registration',
  prize_points int[] not null default '{500,250,100}',
  current_round int not null default 0,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (registration_closes_at <= starts_at)
);
create trigger tournaments_touch before update on public.tournaments for each row execute function public.touch_updated_at();

create table public.tournament_participants (
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  player_id uuid not null references public.profiles(id),
  seed int,
  status public.participant_status not null default 'registered',
  eliminated_round int,
  final_rank int,
  registered_at timestamptz not null default now(),
  primary key (tournament_id, player_id)
);

create table public.tournament_matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  round int not null,
  slot int not null,
  player_ids uuid[] not null default '{}',
  game_id uuid references public.games(id),
  winner_id uuid references public.profiles(id),
  next_match_id uuid references public.tournament_matches(id),
  status public.match_status not null default 'pending',
  ready_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tournament_id, round, slot)
);
create trigger tournament_matches_touch before update on public.tournament_matches for each row execute function public.touch_updated_at();
alter table public.games add constraint games_tournament_match_fk foreign key (tournament_match_id) references public.tournament_matches(id);

-- ---------- Classements ----------
create table public.leaderboard_entries (
  period public.period_type not null,
  period_start date not null,
  player_id uuid not null references public.profiles(id) on delete cascade,
  score int not null default 0,
  wins int not null default 0,
  games int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (period, period_start, player_id)
);
create index leaderboard_rank_idx on public.leaderboard_entries (period, period_start, score desc, wins desc);

-- ---------- Portefeuille virtuel (points sans valeur monétaire) ----------
create table public.virtual_wallets (
  player_id uuid primary key references public.profiles(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table public.wallet_transactions (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.profiles(id) on delete cascade,
  amount int not null check (amount <> 0),
  balance_after bigint not null,
  reason public.wallet_reason not null,
  reference_type text not null,
  reference_id text not null,
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  -- Une seule récompense par événement et bénéficiaire.
  unique (player_id, reason, reference_type, reference_id)
);
create index wallet_transactions_player_idx on public.wallet_transactions (player_id, created_at desc);

-- ---------- Notifications, signalements, administration ----------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('friend_request','friend_accepted','game_invite','tournament_invite','tournament_soon','game_result','reward','level_up','room_request','system')),
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id),
  reported_id uuid not null references public.profiles(id),
  message_id uuid references public.game_messages(id) on delete set null,
  message_excerpt text,
  game_id uuid references public.games(id),
  reason text not null check (reason in ('spam','insult','cheating','inappropriate_name','other')),
  details text check (details is null or char_length(details) <= 500),
  status public.report_status not null default 'open',
  handled_by uuid references public.profiles(id),
  handled_at timestamptz,
  resolution text,
  created_at timestamptz not null default now()
);
create index reports_status_idx on public.reports (status, created_at);

create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id),
  action text not null,
  target_id uuid,
  reason text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index admin_audit_log_created_idx on public.admin_audit_log (created_at desc);

-- Paramètres modifiables par les administrateurs (seuils, liens de lancement, etc.)
create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
insert into public.app_settings (key, value) values
  ('level_tiers', '[{"key":"beginner","min_xp":0},{"key":"amateur","min_xp":500},{"key":"intermediate","min_xp":1500},{"key":"expert","min_xp":4000},{"key":"master","min_xp":9000},{"key":"legend","min_xp":20000}]'),
  ('daily_bonus_points', '25'),
  ('signup_bonus_points', '500'),
  ('leaderboard_timezone', '"America/Port-au-Prince"'),
  ('promo_links', '{"video_url":null,"channel_url":null}');
