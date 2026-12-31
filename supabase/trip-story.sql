-- Scrapbook page of the Hawaii Trip tab: a title and text for each day, plus one for the opening ("intro").
-- *_auto = the words were drafted by Claude and nobody has changed them yet, so they may be redrafted.
create table public.trip_story (
  key text primary key check (key = 'intro' or key ~ '^\d{4}-\d\d-\d\d$'),
  title text check (char_length(title) <= 80),
  body text check (char_length(body) <= 2000),
  title_auto boolean not null default false,
  body_auto boolean not null default false
);
alter table public.trip_story enable row level security;
create policy "anyone reads trip story" on public.trip_story for select to anon, authenticated using (true);
revoke all on public.trip_story from anon, authenticated;
grant select on public.trip_story to anon, authenticated;
grant all on public.trip_story to service_role;
alter table public.trip_photos add column caption_auto boolean not null default false;
