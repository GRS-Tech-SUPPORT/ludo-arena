-- LUDO ARENA — Communauté : salon général (tous les joueurs) et support (joueur ↔ administration)

-- ---------------------------------------------------------------------
-- Salon général
-- ---------------------------------------------------------------------
create table public.lounge_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 300),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id)
);
create index lounge_messages_created_idx on public.lounge_messages (created_at desc);
create index lounge_messages_sender_idx on public.lounge_messages (sender_id, created_at desc);

-- Limitation du spam : 5 messages / 15 s, pas de doublon en 60 s, comptes suspendus refusés (require_user).
create or replace function public.guard_lounge_message() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); recent int; last_body text;
begin
  if new.sender_id is distinct from uid then raise exception 'forbidden'; end if;
  new.body := btrim(new.body);
  select count(*) into recent from public.lounge_messages where sender_id = uid and created_at > now() - interval '15 seconds';
  if recent >= 5 then raise exception 'rate_limited'; end if;
  select body into last_body from public.lounge_messages where sender_id = uid and created_at > now() - interval '60 seconds'
    order by created_at desc limit 1;
  if last_body is not null and lower(last_body) = lower(new.body) then raise exception 'duplicate_message'; end if;
  new.created_at := now(); new.deleted_at := null; new.deleted_by := null;
  return new;
end $$;
create trigger lounge_messages_guard before insert on public.lounge_messages for each row execute function public.guard_lounge_message();

-- Modération : masque un message (modérateur ou administrateur), journalisé.
create or replace function public.mod_delete_lounge_message(p_message uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.lounge_messages;
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  update public.lounge_messages set deleted_at = now(), deleted_by = auth.uid() where id = p_message and deleted_at is null returning * into m;
  if found then perform public.audit('delete_lounge_message', m.sender_id, coalesce(nullif(btrim(p_reason), ''), 'modération'), jsonb_build_object('body', left(m.body, 300))); end if;
end $$;

-- ---------------------------------------------------------------------
-- Support : une conversation par joueur avec l'équipe d'administration
-- ---------------------------------------------------------------------
create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.profiles(id) on delete cascade,  -- propriétaire de la conversation
  sender_id uuid not null references public.profiles(id) on delete cascade,
  from_staff boolean not null default false,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz  -- lu par le destinataire (équipe si message du joueur, joueur si réponse de l'équipe)
);
create index support_messages_player_idx on public.support_messages (player_id, created_at);
create index support_messages_unread_idx on public.support_messages (player_id) where read_at is null;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'friend_request','friend_accepted','game_invite','tournament_invite','tournament_soon','game_result','reward','level_up','room_request','system','support_reply'));

-- Envoi : le joueur écrit dans sa conversation ; l'équipe répond en précisant p_player.
create or replace function public.send_support_message(p_body text, p_player uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user(); staff boolean := public.has_role('moderator'); owner uuid; recent int; new_id uuid; b text := btrim(coalesce(p_body, ''));
begin
  if char_length(b) not between 1 and 1000 then raise exception 'invalid_message'; end if;
  owner := coalesce(p_player, uid);
  if owner <> uid and not staff then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.profiles where id = owner and status <> 'deleted') then raise exception 'player_not_found'; end if;
  select count(*) into recent from public.support_messages where sender_id = uid and created_at > now() - interval '1 minute';
  if recent >= 6 then raise exception 'rate_limited'; end if;
  insert into public.support_messages (player_id, sender_id, from_staff, body)
  values (owner, uid, owner <> uid, b) returning id into new_id;
  if owner <> uid then
    -- Réponse de l'équipe : les messages du joueur sont considérés comme lus, et le joueur est notifié.
    update public.support_messages set read_at = now() where player_id = owner and not from_staff and read_at is null;
    perform public.notify(owner, 'support_reply', jsonb_build_object('excerpt', left(b, 120)));
  end if;
  return new_id;
end $$;

-- Marque comme lue la conversation (côté joueur, ou côté équipe pour un joueur donné).
create or replace function public.mark_support_read(p_player uuid default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.require_user();
begin
  if p_player is null or p_player = uid then
    update public.support_messages set read_at = now() where player_id = uid and from_staff and read_at is null;
  elsif public.has_role('moderator') then
    update public.support_messages set read_at = now() where player_id = p_player and not from_staff and read_at is null;
  else raise exception 'forbidden'; end if;
end $$;

-- Boîte de réception de l'équipe : une ligne par conversation, les non lues d'abord.
create or replace function public.admin_support_inbox() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_role('moderator') then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(row_to_json(x) order by x.unread > 0 desc, x.last_at desc) from (
    select s.player_id, p.username, p.avatar_url,
      max(s.created_at) as last_at,
      (array_agg(s.body order by s.created_at desc))[1] as last_body,
      (array_agg(s.from_staff order by s.created_at desc))[1] as last_from_staff,
      count(*) filter (where not s.from_staff and s.read_at is null)::int as unread
    from public.support_messages s join public.profiles p on p.id = s.player_id
    group by s.player_id, p.username, p.avatar_url
    order by max(s.created_at) desc limit 200) x), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Sécurité (RLS) et droits
-- ---------------------------------------------------------------------
alter table public.lounge_messages enable row level security;
alter table public.support_messages enable row level security;

grant select, insert on public.lounge_messages to authenticated;
grant select on public.support_messages to authenticated;

-- Salon : messages visibles (hors supprimés pour les joueurs ; hors auteurs que j'ai bloqués).
create policy lounge_read on public.lounge_messages for select to authenticated
  using ((deleted_at is null or public.has_role('moderator'))
    and not exists (select 1 from public.blocks b where b.blocker_id = auth.uid() and b.blocked_id = sender_id));
create policy lounge_insert on public.lounge_messages for insert to authenticated
  with check (sender_id = auth.uid());

-- Support : le joueur voit sa conversation, l'équipe voit tout. Écriture uniquement par la fonction.
create policy support_read on public.support_messages for select to authenticated
  using (player_id = auth.uid() or public.has_role('moderator'));

revoke execute on function public.guard_lounge_message(), public.mod_delete_lounge_message(uuid, text),
  public.send_support_message(text, uuid), public.mark_support_read(uuid), public.admin_support_inbox() from public, anon, authenticated;
grant execute on function public.mod_delete_lounge_message(uuid, text), public.send_support_message(text, uuid),
  public.mark_support_read(uuid), public.admin_support_inbox() to authenticated;
grant execute on all functions in schema public to service_role;

-- Temps réel
do $$
declare t text;
begin
  foreach t in array array['lounge_messages','support_messages'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
alter table public.lounge_messages replica identity full;
