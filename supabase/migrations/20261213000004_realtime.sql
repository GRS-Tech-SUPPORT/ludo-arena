-- LUDO ARENA — Temps réel et tâches planifiées

-- Publication Realtime (les politiques RLS filtrent ce que chaque client reçoit).
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['games','game_messages','game_reactions','notifications','room_members','game_rooms','matchmaking_queue','tournament_matches','friendship_requests'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

alter table public.games replica identity full;
alter table public.room_members replica identity full;

