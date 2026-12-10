-- Rooms are public; anyone signed in (incl. guests) can read and post.
create table public.rooms (
  id text primary key,
  name text not null,
  topic text not null default ''
);

-- id is the server sequence: clients order by it, never by device clock.
-- client_id makes resends idempotent (same message sent twice = one row).
create table public.messages (
  id bigint generated always as identity primary key,
  room_id text not null references public.rooms(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  author text not null check (char_length(author) between 1 and 40),
  client_id uuid not null unique,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index messages_room_id_id on public.messages (room_id, id);

alter table public.rooms enable row level security;
alter table public.messages enable row level security;

create policy "rooms readable" on public.rooms for select to authenticated using (true);
create policy "messages readable" on public.messages for select to authenticated using (true);
create policy "post as yourself" on public.messages for insert to authenticated
  with check (user_id = auth.uid());

alter publication supabase_realtime add table public.messages;

insert into public.rooms (id, name, topic) values
  ('general', 'General', 'Say hi. Open this page in two tabs to see it live.'),
  ('builds', 'Builds', 'What are you shipping this week?'),
  ('random', 'Random', 'Anything goes.');
