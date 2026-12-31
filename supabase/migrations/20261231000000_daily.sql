-- DAILY. database.
--
-- Every row belongs to one person and is identified by (user_id, id). The app derives `id` from what the
-- row is (for example '2026-12-31:h_steps'), and the checks below enforce it, so the same thing recorded on
-- two devices is always one row, never two.
--
-- updated_at  when the person changed it, in client milliseconds. The newest change wins.
-- synced_at   when the server stored it. Devices use this to ask "what is new since last time?"
-- deleted     rows are marked, not removed, so other devices learn about it and history stays recoverable.

create table public.user_settings (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id = 'settings'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 100000),
  updated_at bigint not null, deleted boolean not null default false, synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.habits (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (length(id) between 1 and 80),
  name text not null check (length(name) <= 120),
  description text not null default '' check (length(description) <= 1000),
  category text not null, icon text not null,
  kind text not null check (kind in ('check', 'number', 'auto')),
  unit text not null default '',
  target numeric check (target >= 0), target_high numeric check (target_high >= target),
  target_mode text not null check (target_mode in ('min', 'max', 'range', 'log')),
  minutes boolean not null default false,
  frequency text not null check (frequency in ('daily', 'weekly')),
  weekdays smallint[] not null check (weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  times_per_week smallint not null check (times_per_week between 1 and 7),
  optional boolean not null default false,
  xp integer not null check (xp between 0 and 1000),
  streak boolean not null default false, active boolean not null default true,
  sort integer not null default 0, builtin text,
  updated_at bigint not null, deleted boolean not null default false, synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  -- Worship is never worth points, whatever a client sends.
  constraint spiritual_habits_have_no_xp check (category <> 'spiritual' or xp = 0)
);

-- One per calendar date. `plan` is that day's checklist as it stood, so later changes to habits or targets
-- never rewrite history.
create table public.daily_records (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null, date date not null check (id = date::text),
  plan jsonb not null check (jsonb_typeof(plan) = 'array'),
  updated_at bigint not null, deleted boolean not null default false, synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id), unique (user_id, date)
);

create table public.habit_entries (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null, date date not null, habit_id text not null,
  done boolean not null default false,
  value numeric check (value between 0 and 1000000),
  extras jsonb not null default '{}' check (jsonb_typeof(extras) = 'object'),
  updated_at bigint not null, deleted boolean not null default false, synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id), check (id = date::text || ':' || habit_id),
  foreign key (user_id, date) references public.daily_records (user_id, date),
  foreign key (user_id, habit_id) references public.habits (user_id, id)
);

create table public.prayer_records (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null, date date not null,
  prayer text not null check (prayer in ('fajr', 'zuhr', 'asr', 'maghrib', 'isha', 'tahajjud')),
  done boolean not null default false,
  updated_at bigint not null, deleted boolean not null default false, synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id), check (id = date::text || ':' || prayer),
  foreign key (user_id, date) references public.daily_records (user_id, date)
);

create table public.priorities (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null, date date not null, position smallint not null check (position between 0 and 19),
  title text not null default '' check (length(title) <= 300), notes text not null default '' check (length(notes) <= 5000),
  done boolean not null default false,
  updated_at bigint not null, deleted boolean not null default false, synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id), check (id = date::text || ':' || position::text),
  foreign key (user_id, date) references public.daily_records (user_id, date)
);

create table public.journal_entries (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null, date date not null check (id = date::text),
  went_well text not null default '', improve text not null default '', achievement text not null default '', notes text not null default '',
  check (length(went_well) + length(improve) + length(achievement) + length(notes) <= 100000),
  updated_at bigint not null, deleted boolean not null default false, synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  foreign key (user_id, date) references public.daily_records (user_id, date)
);

-- The XP ledger: at most one line per source per day. A reversed award stays as a line worth 0.
create table public.xp_transactions (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null, date date not null, source text not null,
  amount integer not null check (amount between 0 and 1000),
  updated_at bigint not null, deleted boolean not null default false, synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id), check (id = date::text || ':' || source),
  foreign key (user_id, date) references public.daily_records (user_id, date),
  foreign key (user_id, source) references public.habits (user_id, id)
);

create table public.earned_achievements (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (length(id) <= 80), earned_on date not null,
  updated_at bigint not null, deleted boolean not null default false, synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

-- Newest change wins: an older copy arriving late (say, from a phone that was offline) is ignored.
create function public.keep_newest() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then return null; end if;
  -- A device whose clock is far ahead must not be able to block later changes for ever.
  new.updated_at := least(new.updated_at, (extract(epoch from clock_timestamp()) * 1000)::bigint + 300000);
  new.synced_at := clock_timestamp();
  return new;
end $$;

-- Same steps for every table: only the owner can read or write; nobody can hard-delete rows from the app.
do $$
declare t text;
begin
  foreach t in array array['user_settings', 'habits', 'daily_records', 'habit_entries', 'prayer_records',
                           'priorities', 'journal_entries', 'xp_transactions', 'earned_achievements'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy "read own" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "add own" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "change own" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create trigger keep_newest before insert or update on public.%I for each row execute function public.keep_newest()', t);
    execute format('create index on public.%I (user_id, synced_at, id)', t);
  end loop;
end $$;

-- Lets a signed-in person delete their own account. Every row above goes with it.
create function public.delete_my_account() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
revoke all on function public.keep_newest() from public, anon, authenticated;
