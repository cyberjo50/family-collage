-- Hawaii Trip tab: photos and title. Everyone can read; only the "trip" function (passcode-checked) can write.
create table public.trip_photos (
  id uuid primary key,
  url text not null check (char_length(url) <= 300),
  thumb text not null check (char_length(thumb) <= 300),
  w int not null check (w between 1 and 4096),
  h int not null check (h between 1 and 4096),
  taken timestamp not null,
  by_name text check (char_length(by_name) <= 40),
  caption text check (char_length(caption) <= 120),
  fav boolean not null default false,
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index trip_photos_taken on public.trip_photos (taken, id);
create table public.trip_settings (
  id int primary key default 1 check (id = 1),
  title text check (char_length(title) <= 80),
  sub text check (char_length(sub) <= 80)
);
alter table public.trip_photos enable row level security;
alter table public.trip_settings enable row level security;
create policy "anyone reads trip photos" on public.trip_photos for select to anon, authenticated using (true);
create policy "anyone reads trip settings" on public.trip_settings for select to anon, authenticated using (true);
revoke all on public.trip_photos, public.trip_settings from anon, authenticated;
grant select on public.trip_photos, public.trip_settings to anon, authenticated;
grant all on public.trip_photos, public.trip_settings to service_role;
