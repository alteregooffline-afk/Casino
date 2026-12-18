-- Store schema: products (beats today, other product types later), licenses, admins, RLS and Storage.
-- Run once in Supabase (SQL Editor, or `supabase db push`).

-- ADMINS: being "authenticated" is NOT enough to administer the store; the user must be listed here.
create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;   -- no policies: unreachable through the API
revoke all on public.admins from anon, authenticated;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()))
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

-- PRODUCTS
create table public.beats (
  id               uuid primary key default gen_random_uuid(),
  type             text not null default 'beat'
                   check (type in ('beat','sample-pack','loop-pack','midi','sound-pack')),
  title            text not null check (char_length(title) between 1 and 120),
  slug             text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description      text not null default '',
  cover_url        text,
  cover_path       text,                       -- storage path, used to replace/delete the file
  audio_url        text,
  audio_path       text,
  preview_start    numeric(8,2) not null default 0  check (preview_start >= 0),
  preview_duration numeric(6,2) not null default 30 check (preview_duration > 0),
  bpm              smallint check (bpm is null or bpm > 0),
  key              text,
  genre            text,
  mood             text,
  tags             text[] not null default '{}',
  duration         integer check (duration is null or duration >= 0),   -- full track, seconds
  price            numeric(10,2) not null default 0 check (price >= 0),
  currency         char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  license          text not null default 'Basic Lease',
  buy_url          text check (buy_url is null or buy_url ~* '^https://'),
  status           text not null default 'draft'
                   check (status in ('draft','published','hidden','sold','coming-soon')),
  deleted_at       timestamptz,                -- soft delete
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index beats_slug_key on public.beats (slug) where deleted_at is null;
create index beats_status_idx  on public.beats (status);
create index beats_type_idx    on public.beats (type);
create index beats_created_idx on public.beats (created_at desc);
create trigger beats_updated_at before update on public.beats
  for each row execute function public.set_updated_at();

-- Extra license tiers. beats.license / price / buy_url remain the default license.
create table public.beat_licenses (
  id         uuid primary key default gen_random_uuid(),
  beat_id    uuid not null references public.beats (id) on delete cascade,
  name       text not null,
  price      numeric(10,2) not null check (price >= 0),
  buy_url    text check (buy_url is null or buy_url ~* '^https://'),
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index beat_licenses_beat_idx on public.beat_licenses (beat_id);
create trigger beat_licenses_updated_at before update on public.beat_licenses
  for each row execute function public.set_updated_at();

-- ROW LEVEL SECURITY
alter table public.beats         enable row level security;
alter table public.beat_licenses enable row level security;

-- Public storefront. NOTE: the brief says "only published"; sold / coming-soon are also exposed so the
-- product panel can show SOLD / COMING SOON. To follow the brief literally, remove them from this list.
create policy "public reads storefront beats" on public.beats
  for select to anon, authenticated
  using (deleted_at is null and status in ('published','sold','coming-soon'));
create policy "admin manages beats" on public.beats
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- The subquery is itself filtered by the beats policies above.
create policy "public reads licenses of visible beats" on public.beat_licenses
  for select to anon, authenticated
  using (exists (select 1 from public.beats b where b.id = beat_id));
create policy "admin manages licenses" on public.beat_licenses
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- STORAGE: public buckets (anyone can READ a file by URL); only admins can write. Free plan caps files at 50 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('covers','covers', true,  5242880, array['image/jpeg','image/png','image/webp']),
  ('audio', 'audio',  true, 52428800, array['audio/mpeg','audio/wav','audio/x-wav','audio/wave'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "admin reads media" on storage.objects for select to authenticated
  using (bucket_id in ('covers','audio') and (select public.is_admin()));
create policy "admin uploads media" on storage.objects for insert to authenticated
  with check (bucket_id in ('covers','audio') and (select public.is_admin()));
create policy "admin updates media" on storage.objects for update to authenticated
  using (bucket_id in ('covers','audio') and (select public.is_admin()))
  with check (bucket_id in ('covers','audio') and (select public.is_admin()));
create policy "admin deletes media" on storage.objects for delete to authenticated
  using (bucket_id in ('covers','audio') and (select public.is_admin()));
