-- Trackitari base schema.
-- Money is whole cents, time is whole minutes, dates are dates. Every table a person can
-- reach has row level security, so a mistake in the app still can't cross workspaces.

create schema if not exists private;
revoke all on schema private from public;

-- The app's own roles: someone signed in, and someone with a client's link. Supabase's public roles
-- (anon and authenticated) get nothing at all, so its web address for the database opens nothing, whatever
-- its settings say.
do $$
declare r text;
begin
  foreach r in array array['trackitari_person', 'trackitari_link'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
    execute format('grant %I to current_user', r);
  end loop;
end $$;
grant usage on schema private, public to trackitari_person, trackitari_link, service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
-- Postgres lets everyone run a new function unless it is told not to, and only for all schemas at once.
alter default privileges revoke execute on functions from public;

-- Who is asking, as the server said when it opened this transaction.
create function private.uid() returns uuid language sql stable set search_path = '' as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;

-- The clock. The sample workspace runs on a fixed day, so its pages always look the same.
-- Nobody signed in can change this setting through the app.
create function private.now() returns timestamptz language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('app.now', true), '')::timestamptz, now())
$$;
create function private.today() returns date language sql stable set search_path = '' as $$
  select (private.now() at time zone 'UTC')::date
$$;

create type public.member_role as enum ('owner', 'manager', 'member');
create type public.entry_source as enum ('timer', 'typed', 'github', 'claude_code', 'calendar', 'import');
create type public.suggestion_decision as enum ('accepted', 'dismissed');
create type public.invoice_kind as enum ('invoice', 'credit');
create type public.payment_method as enum ('card', 'bank', 'check', 'cash', 'other');

-- People and workspaces ----------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  name text not null default '',
  timezone text not null default 'UTC',
  -- Whose commits are whose.
  github_login text not null default '' check (github_login ~ '^[A-Za-z0-9-]{0,39}$'),
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  -- Money is kept in hundredths, so only currencies that have hundredths fit.
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$' and currency not in (
    'BHD', 'BIF', 'CLF', 'CLP', 'DJF', 'GNF', 'IQD', 'ISK', 'JOD', 'JPY', 'KMF', 'KRW', 'KWD', 'LYD', 'MGA', 'MRU', 'OMR', 'PYG',
    'RWF', 'TND', 'UGX', 'UYI', 'UYW', 'VND', 'VUV', 'XAF', 'XOF', 'XPF')),
  timezone text not null default 'UTC',
  default_rate_cents bigint check (default_rate_cents >= 0),
  payment_terms_days integer not null default 30 check (payment_terms_days between 0 and 365),
  invoice_prefix text not null default 'INV-' check (length(invoice_prefix) <= 12),
  next_invoice_number integer not null default 1 check (next_invoice_number > 0),
  address text not null default '',
  invoice_footer text not null default '',
  -- Who made it. Handing it to someone else doesn't change this.
  created_by uuid,
  created_at timestamptz not null default now()
);
create index workspaces_created_by on public.workspaces (created_by);

create table public.memberships (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index memberships_user on public.memberships (user_id);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null,
  role public.member_role not null default 'member' check (role <> 'owner'),
  token_hash text not null unique,
  invited_by uuid not null references public.profiles (id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

-- Who is asking ------------------------------------------------------------------------
-- security definer, so a policy on memberships can use them without calling itself.

create function private.role_in(ws uuid) returns public.member_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.memberships m
  where m.workspace_id = ws and m.user_id = (select private.uid())
$$;

create function private.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.role_in(ws) is not null
$$;

create function private.can_manage(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_in(ws) in ('owner', 'manager'), false)
$$;

create function private.is_owner(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_in(ws) = 'owner', false)
$$;

create function private.shares_workspace(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships mine
    join public.memberships theirs using (workspace_id)
    where mine.user_id = (select private.uid()) and theirs.user_id = other
  )
$$;

-- Clients, projects, rates -------------------------------------------------------------

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  email text not null default '',
  address text not null default '',
  color text not null default 'sun' check (color in ('sun', 'coral', 'sky', 'mint', 'lilac', 'sand')),
  rate_cents bigint check (rate_cents >= 0),
  payment_terms_days integer check (payment_terms_days between 0 and 365),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, name)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 160),
  rate_cents bigint check (rate_cents >= 0),
  budget_minutes integer check (budget_minutes > 0),
  billable boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (client_id, name),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade
);
create index projects_workspace on public.projects (workspace_id);

create table public.project_rates (
  project_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  rate_cents bigint not null check (rate_cents >= 0),
  primary key (project_id, user_id),
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete cascade
);

-- Time ---------------------------------------------------------------------------------

create table public.imports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by uuid not null references public.profiles (id),
  file_name text not null,
  row_count integer not null,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  project_id uuid not null,
  work_date date not null,
  started_at timestamptz,
  ended_at timestamptz,
  minutes integer check (minutes between 1 and 1440),
  rate_cents bigint not null default 0 check (rate_cents >= 0),
  billable boolean not null default true,
  note text not null default '' check (length(note) <= 2000),
  source public.entry_source not null default 'typed',
  source_label text not null default '',
  import_id uuid references public.imports (id),
  approved_at timestamptz,
  approved_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id),
  -- Running: a start and no end. Finished: minutes, with or without clock times.
  constraint running_or_finished check (
    (minutes is null and started_at is not null and ended_at is null)
    or (minutes is not null and (started_at is null) = (ended_at is null))
  ),
  constraint ends_after_start check (ended_at is null or ended_at > started_at),
  unique (id, workspace_id)
);
create unique index one_running_timer on public.time_entries (user_id) where minutes is null;
create index time_entries_day on public.time_entries (workspace_id, work_date, user_id);
create index time_entries_project on public.time_entries (project_id, work_date);
create index time_entries_person on public.time_entries (user_id, workspace_id);

create table public.repos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid not null,
  full_name text not null check (full_name ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  -- The GitHub App installation that may read it.
  installation_id bigint,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, full_name),
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete cascade
);

-- Things that happened, with the time they happened: a commit, a meeting, a coding session.
create table public.activity_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid,
  source public.entry_source not null,
  external_id text not null,
  happened_at timestamptz not null,
  ended_at timestamptz check (ended_at is null or ended_at >= happened_at),
  title text not null check (length(title) <= 500),
  url text not null default '',
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id, source, external_id),
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete cascade
);
create index activity_events_when on public.activity_events (workspace_id, user_id, happened_at);

-- A draft someone has to accept. It never counts as time until then.
create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid,
  work_date date not null,
  started_at timestamptz not null,
  ended_at timestamptz not null check (ended_at > started_at),
  note text not null default '',
  source public.entry_source not null,
  source_label text not null default '',
  guessed boolean not null default true,
  decision public.suggestion_decision,
  decided_at timestamptz,
  entry_id uuid references public.time_entries (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, started_at, ended_at),
  constraint decided_together check ((decision is null) = (decided_at is null)),
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete cascade
);
create index suggestions_open on public.suggestions (workspace_id, user_id, work_date) where decision is null;

create table public.timesheets (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  submitted_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references public.profiles (id),
  returned_note text not null default '',
  primary key (workspace_id, user_id, week_start)
);

-- Money --------------------------------------------------------------------------------

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete restrict,
  client_id uuid not null,
  kind public.invoice_kind not null default 'invoice',
  credits_invoice_id uuid references public.invoices (id),
  number text,
  currency char(3) not null default 'USD',
  issue_date date not null default private.today(),
  due_date date not null,
  period_start date,
  period_end date,
  discount_cents bigint not null default 0 check (discount_cents >= 0),
  tax_basis_points integer not null default 0 check (tax_basis_points between 0 and 10000),
  note text not null default '',
  sent_at timestamptz,
  voided_at timestamptz,
  void_reason text not null default '',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, number),
  constraint due_after_issue check (due_date >= issue_date),
  constraint sent_has_number check (sent_at is null or number is not null),
  constraint only_sent_is_voided check (voided_at is null or sent_at is not null),
  constraint credit_points_at_invoice check ((kind = 'credit') = (credits_invoice_id is not null)),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete restrict
);
create index invoices_client on public.invoices (client_id);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  invoice_id uuid not null,
  position integer not null,
  -- The project and day, copied here so the invoice reads the same whatever happens to them.
  heading text not null default '',
  work_date date,
  description text not null check (length(description) <= 2000),
  minutes integer check (minutes > 0),
  rate_cents bigint check (rate_cents >= 0),
  amount_cents bigint not null,
  unique (invoice_id, position),
  -- An hourly line can't say one thing and charge another.
  constraint hourly_amount check (
    minutes is null or (rate_cents is not null and amount_cents = round(minutes * rate_cents / 60.0))
  ),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  project_id uuid not null,
  spent_on date not null,
  description text not null check (length(trim(description)) between 1 and 500),
  amount_cents bigint not null check (amount_cents > 0),
  billable boolean not null default true,
  receipt_path text,
  created_at timestamptz not null default now(),
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id),
  unique (id, workspace_id)
);

-- What an invoice bills. An hour or an expense sits on one live invoice at most.
create table public.billed_time (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  invoice_id uuid not null,
  time_entry_id uuid not null,
  -- The line that charges for it. Taking the line off a draft lets it go.
  line_id uuid references public.invoice_lines (id) on delete cascade,
  released_at timestamptz,
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  -- Only this workspace's own hours can be billed here.
  foreign key (time_entry_id, workspace_id) references public.time_entries (id, workspace_id) on delete restrict
);
create unique index an_hour_is_billed_once on public.billed_time (time_entry_id) where released_at is null;
create index billed_time_invoice on public.billed_time (invoice_id);

create table public.billed_expenses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  invoice_id uuid not null,
  expense_id uuid not null,
  -- The line that charges for it. Taking the line off a draft lets it go.
  line_id uuid references public.invoice_lines (id) on delete cascade,
  released_at timestamptz,
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  foreign key (expense_id, workspace_id) references public.expenses (id, workspace_id) on delete restrict
);
create unique index an_expense_is_billed_once on public.billed_expenses (expense_id) where released_at is null;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  invoice_id uuid not null,
  amount_cents bigint not null check (amount_cents <> 0),
  method public.payment_method not null,
  received_on date not null,
  -- Stripe can send the same event twice. The second one changes nothing.
  external_id text unique,
  note text not null default '',
  recorded_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete restrict
);
create index payments_invoice on public.payments (invoice_id);

create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  title text not null check (length(trim(title)) between 1 and 200),
  valid_until date,
  sent_at timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  project_id uuid references public.projects (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  constraint one_answer check (accepted_at is null or declined_at is null),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade
);

create table public.estimate_lines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  estimate_id uuid not null,
  position integer not null,
  description text not null,
  minutes integer check (minutes > 0),
  rate_cents bigint check (rate_cents >= 0),
  amount_cents bigint not null check (amount_cents >= 0),
  unique (estimate_id, position),
  constraint hourly_amount check (
    minutes is null or (rate_cents is not null and amount_cents = round(minutes * rate_cents / 60.0))
  ),
  foreign key (estimate_id, workspace_id) references public.estimates (id, workspace_id) on delete cascade
);

create table public.recurring_invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  description text not null,
  amount_cents bigint not null check (amount_cents > 0),
  day_of_month integer not null check (day_of_month between 1 and 28),
  next_on date not null,
  paused_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade
);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  invoice_id uuid not null,
  days_late integer not null,
  sent_to text not null,
  sent_at timestamptz not null default now(),
  unique (invoice_id, days_late),
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade
);

-- A client's own page. Only a hash of the link is kept, so a copy of the database opens nothing.
create table public.client_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_id uuid not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_opened_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade
);

-- Automations --------------------------------------------------------------------------

create table public.automations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  trigger text not null,
  conditions jsonb not null default '[]',
  action text not null,
  settings jsonb not null default '{}',
  daily_limit integer not null default 20 check (daily_limit between 1 and 500),
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, workspace_id)
);

create table public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  automation_id uuid not null,
  subject_key text not null,
  trial boolean not null default false,
  outcome text not null check (outcome in ('done', 'nothing_to_do', 'over_limit', 'failed')),
  detail text not null default '',
  ran_at timestamptz not null default now(),
  foreign key (automation_id, workspace_id) references public.automations (id, workspace_id) on delete cascade
);
create index automation_runs_when on public.automation_runs (automation_id, ran_at desc);
-- The same thing never fires the same automation twice.
create unique index automation_runs_once on public.automation_runs (automation_id, subject_key)
  where outcome = 'done' and not trial;

-- A computer or service allowed to send activity for one person.
create table public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- The private address of one person's calendar. Only they can read it.
create table public.calendar_feeds (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  url text not null check (url like 'https://%' and length(url) <= 2000),
  last_synced_at timestamptz,
  -- The last try, whether or not it worked, so one that fails isn't tried on every visit.
  tried_at timestamptz,
  problem text not null default '',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- History nobody can edit --------------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  actor_id uuid,
  table_name text not null,
  row_id uuid not null,
  action text not null,
  before jsonb,
  after jsonb,
  at timestamptz not null default private.now()
);
create index audit_log_row on public.audit_log (table_name, row_id, at);

create function private.no_changes() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% is a history. It can only be added to.', tg_table_name using errcode = 'P0001';
end $$;
create trigger audit_log_is_append_only before update or delete on public.audit_log
  for each row execute function private.no_changes();

create function private.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
begin
  insert into public.audit_log (workspace_id, actor_id, table_name, row_id, action, before, after)
  values (
    (coalesce(new_row, old_row) ->> 'workspace_id')::uuid,
    (select private.uid()), tg_table_name, (coalesce(new_row, old_row) ->> 'id')::uuid,
    lower(tg_op), old_row, new_row
  );
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['invoices', 'invoice_lines', 'payments', 'expenses', 'billed_time',
    'billed_expenses', 'client_links', 'time_entries', 'recurring_invoices'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
      for each row execute function private.write_audit()', t);
  end loop;
end $$;

-- Rules on money -----------------------------------------------------------------------

-- A sent invoice is locked. It can be voided, and that is all.
create function private.lock_sent_invoice() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.sent_at is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'A sent invoice can''t be deleted. Void it instead.' using errcode = 'P0001';
  end if;
  if old.voided_at is not null
    or (to_jsonb(new) - 'voided_at' - 'void_reason') <> (to_jsonb(old) - 'voided_at' - 'void_reason') then
    raise exception 'A sent invoice can''t be changed. Void it, or send a credit.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger lock_sent before update or delete on public.invoices
  for each row execute function private.lock_sent_invoice();

create function private.lock_sent_lines() returns trigger language plpgsql set search_path = '' as $$
declare target uuid := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;
begin
  -- Held until this change is saved, so an invoice can't be sent between the check and the change.
  perform 1 from public.invoices i where i.id = target for no key update;
  if exists (select 1 from public.invoices i where i.id = target and i.sent_at is not null)
    or (tg_op = 'UPDATE' and old.invoice_id <> new.invoice_id) then
    raise exception 'The lines of a sent invoice can''t be changed.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger lock_sent before insert or update or delete on public.invoice_lines
  for each row execute function private.lock_sent_lines();

-- What a sent invoice bills can only be let go, and only once it is void.
create function private.lock_billed() returns trigger language plpgsql set search_path = '' as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices i
    where i.id = case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end
    for no key update;
  if tg_op = 'UPDATE' and new.released_at is distinct from old.released_at and inv.voided_at is null then
    raise exception 'Time and expenses stay on an invoice until it is void.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' and new.released_at is not null
    -- A line that goes takes its hours with it. On its own, an hour stays with the line that charges for it.
    or tg_op = 'DELETE' and pg_trigger_depth() = 1 then
    raise exception 'Take the line off the invoice to let its time go.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'released_at') <> (to_jsonb(old) - 'released_at') then
    raise exception 'What an invoice bills can''t be moved to another line.' using errcode = 'P0001';
  end if;
  if inv.sent_at is null or tg_op = 'UPDATE' and inv.voided_at is not null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'What a sent invoice bills can''t be changed. Void it first.' using errcode = 'P0001';
end $$;
create trigger lock_sent before insert or update or delete on public.billed_time
  for each row execute function private.lock_billed();
create trigger lock_sent before insert or update or delete on public.billed_expenses
  for each row execute function private.lock_billed();

create function private.release_voided() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.billed_time set released_at = new.voided_at
    where invoice_id = new.id and released_at is null;
  update public.billed_expenses set released_at = new.voided_at
    where invoice_id = new.id and released_at is null;
  return null;
end $$;
create trigger release_voided after update of voided_at on public.invoices
  for each row when (old.voided_at is null and new.voided_at is not null)
  execute function private.release_voided();

-- Time on a live invoice stays as it was billed.
create function private.lock_billed_entry() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  if exists (select 1 from public.billed_time b where b.time_entry_id = old.id and b.released_at is null) then
    raise exception 'This time is on an invoice, so it can''t be changed.' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger lock_billed before update or delete on public.time_entries
  for each row execute function private.lock_billed_entry();

-- So does an expense.
create function private.lock_billed_expense() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  if exists (select 1 from public.billed_expenses b where b.expense_id = old.id and b.released_at is null) then
    raise exception 'This expense is on an invoice, so it can''t be changed.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger lock_billed before update or delete on public.expenses
  for each row execute function private.lock_billed_expense();

-- A client answers the estimate they were sent, so it stays as it was. The answer is given once.
create function private.lock_sent_estimate() returns trigger language plpgsql set search_path = '' as $$
declare may_change text[] := case when old.accepted_at is null and old.declined_at is null
  then array['accepted_at', 'declined_at', 'project_id'] else array['project_id'] end;
begin
  if old.sent_at is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    -- It still goes when its whole client or workspace does.
    if pg_trigger_depth() > 1 then return old; end if;
    raise exception 'A sent estimate can''t be deleted.' using errcode = 'P0001';
  end if;
  if (to_jsonb(new) - may_change) <> (to_jsonb(old) - may_change) then
    raise exception 'A sent estimate can''t be changed.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger lock_sent before update or delete on public.estimates
  for each row execute function private.lock_sent_estimate();

create function private.lock_sent_estimate_lines() returns trigger language plpgsql set search_path = '' as $$
declare target uuid := case when tg_op = 'DELETE' then old.estimate_id else new.estimate_id end;
begin
  perform 1 from public.estimates e where e.id = target for no key update;
  if exists (select 1 from public.estimates e where e.id = target and e.sent_at is not null)
    or (tg_op = 'UPDATE' and old.estimate_id <> new.estimate_id) then
    raise exception 'The lines of a sent estimate can''t be changed.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger lock_sent before insert or update or delete on public.estimate_lines
  for each row execute function private.lock_sent_estimate_lines();

-- A row stays in the workspace, and with the person, it was made for. Without this, someone who runs a
-- workspace of their own could take a row there, change it by their own rules, and bring it back.
create function private.stay_put() returns trigger language plpgsql set search_path = '' as $$
begin
  if to_jsonb(new) ->> 'workspace_id' is distinct from to_jsonb(old) ->> 'workspace_id'
    or to_jsonb(new) ->> 'user_id' is distinct from to_jsonb(old) ->> 'user_id' then
    raise exception 'That can''t be moved to another workspace or person.' using errcode = '42501';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  for t in select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'workspace_id'
      and table_name in (select tablename from pg_tables where schemaname = 'public') loop
    execute format('create trigger a_stay_put before update on public.%I
      for each row execute function private.stay_put()', t);
  end loop;
end $$;

-- A time zone nobody has heard of would stop every job that works out what day it is.
create function private.known_timezone() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.timezone)
    -- Only places. The rest of the list holds entries that programs outside the database refuse.
    or new.timezone !~ '^[A-Z][A-Za-z_]+/' then
    raise exception 'Choose a time zone from the list.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger known_timezone before insert or update of timezone on public.workspaces
  for each row when (new.timezone <> 'UTC') execute function private.known_timezone();
create trigger known_timezone before insert or update of timezone on public.profiles
  for each row when (new.timezone <> 'UTC') execute function private.known_timezone();

-- One counter per workspace, taken under a row lock: two people can't get the same number.
create function public.take_invoice_number(ws uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare taken text;
begin
  if not private.can_manage(ws) and current_setting('request.jwt.claims', true)::jsonb ->> 'role' is distinct from 'service_role' then
    raise exception 'Only an owner or a manager can number an invoice.' using errcode = '42501';
  end if;
  update public.workspaces set next_invoice_number = next_invoice_number + 1 where id = ws
    returning invoice_prefix || lpad((next_invoice_number - 1)::text, 4, '0') into taken;
  return taken;
end $$;

-- Totals and status are worked out here from the facts, never stored.
create view public.invoice_totals with (security_invoker = true) as
with lines as (
  select invoice_id, sum(amount_cents)::bigint as subtotal from public.invoice_lines group by invoice_id
), paid as (
  select invoice_id, sum(amount_cents)::bigint as paid from public.payments group by invoice_id
), sums as (
  select i.*, coalesce(l.subtotal, 0) as subtotal_cents, coalesce(p.paid, 0) as paid_cents,
    round((coalesce(l.subtotal, 0) - i.discount_cents) * i.tax_basis_points / 10000.0)::bigint as tax_cents
  from public.invoices i
  left join lines l on l.invoice_id = i.id
  left join paid p on p.invoice_id = i.id
)
select id as invoice_id, workspace_id, client_id, kind, number, currency, issue_date, due_date, sent_at, voided_at,
  subtotal_cents, discount_cents, tax_cents,
  subtotal_cents - discount_cents + tax_cents as total_cents,
  paid_cents,
  subtotal_cents - discount_cents + tax_cents - paid_cents as balance_cents,
  case
    when voided_at is not null then 'void'
    when sent_at is null then 'draft'
    when subtotal_cents - discount_cents + tax_cents - paid_cents <= 0 then 'paid'
    when due_date < private.today() then 'overdue'
    else 'sent'
  end as status
from sums;

-- New people and workspaces ------------------------------------------------------------

create function private.new_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data ->> 'name', ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.new_profile();

create function public.create_workspace(workspace_name text, tz text default 'UTC') returns uuid
language plpgsql security definer set search_path = '' as $$
declare ws uuid; me uuid := (select private.uid());
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  -- Each workspace may send its own emails, so nobody can make them without end.
  perform 1 from public.profiles p where p.id = me for update;
  if (select count(*) from public.workspaces w where w.created_by = me) >= 5 then
    raise exception 'You have already made 5 workspaces, which is the most for one person.' using errcode = 'P0001';
  end if;
  insert into public.workspaces (name, timezone, created_by) values (workspace_name, tz, me) returning id into ws;
  insert into public.memberships (workspace_id, user_id, role) values (ws, me, 'owner');
  return ws;
end $$;

create function public.accept_invite(hash text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invites; me public.profiles;
begin
  select * into me from public.profiles where id = (select private.uid());
  select * into inv from public.invites where token_hash = hash for update;
  if me.id is null or inv.id is null or inv.accepted_at is not null or inv.expires_at < private.now()
    or lower(inv.email) <> lower(me.email) then
    raise exception 'This invite can''t be used.' using errcode = 'P0001';
  end if;
  insert into public.memberships (workspace_id, user_id, role) values (inv.workspace_id, me.id, inv.role)
    on conflict do nothing;
  update public.invites set accepted_at = now() where id = inv.id;
  return inv.workspace_id;
end $$;

-- A workspace always keeps an owner.
create function private.keep_an_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner')
    and exists (select 1 from public.workspaces w where w.id = old.workspace_id)
    and not exists (
      select 1 from public.memberships m
      where m.workspace_id = old.workspace_id and m.role = 'owner' and m.user_id <> old.user_id
    ) then
    raise exception 'A workspace needs at least one owner.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger keep_an_owner before update or delete on public.memberships
  for each row execute function private.keep_an_owner();

-- A client's link ----------------------------------------------------------------------
-- The server passes the hash of the link as a claim. Everything below reads the client from
-- here, so a link can't be pointed at anyone else.

create function private.link_client() returns uuid
language sql stable security definer set search_path = '' as $$
  select l.client_id from public.client_links l
  where l.token_hash = nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'link_hash'
    and l.revoked_at is null and l.expires_at > private.now()
$$;

-- Someone who left still has a name beside the hours they logged for the people who run the workspace.
create function private.worked_for_me(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.time_entries t
    join public.memberships mine using (workspace_id)
    where t.user_id = other and mine.user_id = (select private.uid()) and mine.role <> 'member'
  )
$$;
create function private.works_here(ws uuid, person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.workspace_id = ws and m.user_id = person)
$$;

-- How many emails a workspace has had sent today. Only the server reads or writes it.
create table public.mail_counts (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  day date not null,
  sent integer not null default 0,
  primary key (workspace_id, day)
);

-- Row level security -------------------------------------------------------------------

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to trackitari_person', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
revoke insert, update, delete on public.mail_counts from trackitari_person;
revoke insert, update, delete on public.audit_log from trackitari_person;
revoke insert, delete on public.workspaces from trackitari_person;
revoke update on public.workspaces from trackitari_person;
grant update (name, currency, timezone, default_rate_cents, payment_terms_days, invoice_prefix, address, invoice_footer)
  on public.workspaces to trackitari_person;
revoke insert, delete on public.profiles from trackitari_person;
revoke update on public.profiles from trackitari_person;
grant update (name, timezone, github_login) on public.profiles to trackitari_person;
revoke insert, update on public.memberships from trackitari_person;
grant update (role) on public.memberships to trackitari_person;
revoke update, delete on public.payments from trackitari_person;
revoke update, delete on public.automation_runs from trackitari_person;
revoke all on public.invoice_totals from anon, authenticated;
grant select on public.invoice_totals to trackitari_person, trackitari_link, service_role;
grant usage, select on all sequences in schema public to service_role;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.create_workspace(text, text), public.accept_invite(text),
  public.take_invoice_number(uuid) to trackitari_person, service_role;
revoke execute on all functions in schema private from public;
grant execute on function private.role_in(uuid), private.is_member(uuid), private.can_manage(uuid),
  private.is_owner(uuid), private.shares_workspace(uuid), private.worked_for_me(uuid),
  private.works_here(uuid, uuid), private.link_client(), private.uid(), private.now(), private.today()
  to trackitari_person, trackitari_link, service_role;

create policy "me and my teammates" on public.profiles for select to trackitari_person
  using (id = (select private.uid()) or private.shares_workspace(id) or private.worked_for_me(id));
create policy "my own profile" on public.profiles for update to trackitari_person
  using (id = (select private.uid())) with check (id = (select private.uid()));

create policy "my workspaces" on public.workspaces for select to trackitari_person using (private.is_member(id));
create policy "owners change settings" on public.workspaces for update to trackitari_person
  using (private.is_owner(id)) with check (private.is_owner(id));

create policy "teammates" on public.memberships for select to trackitari_person using (private.is_member(workspace_id));
create policy "owners change roles" on public.memberships for update to trackitari_person
  using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id));
create policy "owners remove, or I leave" on public.memberships for delete to trackitari_person
  using (private.is_owner(workspace_id) or user_id = (select private.uid()));

create policy "owners invite" on public.invites for all to trackitari_person
  using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id));

-- Everyone in the workspace reads clients and projects. Owners and managers change them.
do $$
declare t text;
begin
  foreach t in array array['clients', 'projects', 'repos'] loop
    execute format('create policy "team reads" on public.%I for select to trackitari_person using (private.is_member(workspace_id))', t);
    execute format('create policy "managers add" on public.%I for insert to trackitari_person with check (private.can_manage(workspace_id))', t);
    execute format('create policy "managers change" on public.%I for update to trackitari_person using (private.can_manage(workspace_id)) with check (private.can_manage(workspace_id))', t);
    execute format('create policy "managers delete" on public.%I for delete to trackitari_person using (private.can_manage(workspace_id))', t);
  end loop;
  -- Money and its rules are for owners and managers only.
  foreach t in array array['project_rates', 'invoices', 'invoice_lines', 'billed_time', 'billed_expenses', 'payments',
    'estimates', 'estimate_lines', 'recurring_invoices', 'reminders', 'client_links', 'automations', 'automation_runs', 'imports'] loop
    execute format('create policy "managers only" on public.%I for all to trackitari_person using (private.can_manage(workspace_id)) with check (private.can_manage(workspace_id))', t);
  end loop;
  -- What a person records is theirs. Owners and managers see and fix everyone's.
  foreach t in array array['time_entries', 'expenses'] loop
    execute format('create policy "mine, or I manage" on public.%I for select to trackitari_person using (private.is_member(workspace_id) and (user_id = (select private.uid()) or private.can_manage(workspace_id)))', t);
    execute format('create policy "I add mine" on public.%I for insert to trackitari_person with check (private.is_member(workspace_id) and (user_id = (select private.uid()) or private.can_manage(workspace_id) and private.works_here(workspace_id, user_id)))', t);
    execute format('create policy "I change mine" on public.%I for update to trackitari_person using (private.is_member(workspace_id) and (user_id = (select private.uid()) or private.can_manage(workspace_id))) with check (private.is_member(workspace_id) and (user_id = (select private.uid()) or private.can_manage(workspace_id)))', t);
    execute format('create policy "I delete mine" on public.%I for delete to trackitari_person using (private.is_member(workspace_id) and (user_id = (select private.uid()) or private.can_manage(workspace_id)))', t);
  end loop;
  -- Raw activity is private to the person, managers included.
  foreach t in array array['activity_events', 'suggestions', 'device_tokens', 'calendar_feeds'] loop
    execute format('create policy "only mine" on public.%I for all to trackitari_person using (user_id = (select private.uid()) and private.is_member(workspace_id)) with check (user_id = (select private.uid()) and private.is_member(workspace_id))', t);
  end loop;
end $$;

create policy "mine, or I manage" on public.timesheets for select to trackitari_person
  using (private.is_member(workspace_id) and (user_id = (select private.uid()) or private.can_manage(workspace_id)));
create policy "I hand in mine" on public.timesheets for insert to trackitari_person
  with check (private.is_member(workspace_id) and user_id = (select private.uid()) and approved_at is null);
create policy "managers approve" on public.timesheets for update to trackitari_person
  using (private.can_manage(workspace_id)) with check (private.can_manage(workspace_id));
create policy "I take mine back before approval" on public.timesheets for delete to trackitari_person
  using (user_id = (select private.uid()) and approved_at is null and private.is_member(workspace_id));

create policy "owners and managers read history" on public.audit_log for select to trackitari_person
  using (private.can_manage(workspace_id));

-- A member can't approve their own time or set the rate they are billed at.
create function private.guard_entry() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- Deleting a workspace takes its time with it, so only a person's own delete is stopped.
    if old.approved_at is not null and pg_trigger_depth() = 1
      and (select private.uid()) is not null and not private.can_manage(old.workspace_id) then
      raise exception 'Approved time can''t be changed. Ask a manager to return it.' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if (select private.uid()) is null or private.can_manage(new.workspace_id) then return new; end if;
  if tg_op = 'INSERT' and (new.approved_at is not null or new.approved_by is not null) then
    raise exception 'Only an owner or a manager can approve time.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.approved_at is distinct from old.approved_at
    or new.approved_by is distinct from old.approved_by) then
    raise exception 'Only an owner or a manager can approve time.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.approved_at is not null then
    raise exception 'Approved time can''t be changed. Ask a manager to return it.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_entry before insert or update or delete on public.time_entries
  for each row execute function private.guard_entry();

-- Whose GitHub installation a repository is on is only written after GitHub has said so. Anyone who
-- could set it themselves could read the commits of a stranger's repository.
create function private.guard_repo() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select private.uid()) is null then return new; end if;
  if tg_op = 'INSERT' and new.installation_id is not null
    or tg_op = 'UPDATE' and (new.installation_id, new.full_name) is distinct from (old.installation_id, old.full_name) then
    raise exception 'Connect the repository through GitHub.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_repo before insert or update on public.repos
  for each row execute function private.guard_repo();

-- The rate comes from the most exact place that has one, whatever the app sends for a member.
create function private.rate_for(person uuid, project uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(r.rate_cents, p.rate_cents, c.rate_cents, w.default_rate_cents, 0)
  from public.projects p
  join public.clients c on c.id = p.client_id
  join public.workspaces w on w.id = p.workspace_id
  left join public.project_rates r on r.project_id = p.id and r.user_id = person
  where p.id = project and ((select private.uid()) is null or private.is_member(w.id))
$$;
grant execute on function private.rate_for(uuid, uuid) to trackitari_person;
create function private.keep_rate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.project_id <> old.project_id then
    new.rate_cents := coalesce(private.rate_for(new.user_id, new.project_id), 0);
  elsif new.rate_cents <> old.rate_cents and (select private.uid()) is not null
    and not private.can_manage(new.workspace_id) then
    new.rate_cents := old.rate_cents;
  end if;
  return new;
end $$;
create trigger keep_rate before insert or update on public.time_entries
  for each row execute function private.keep_rate();

-- What a client's link may read: their sent invoices and estimates, and nothing else.
grant select on public.invoices, public.invoice_lines, public.payments, public.estimates, public.estimate_lines to trackitari_link;
create policy "their sent invoices" on public.invoices for select to trackitari_link
  using (client_id = private.link_client() and sent_at is not null);
create policy "lines of their sent invoices" on public.invoice_lines for select to trackitari_link
  using (exists (select 1 from public.invoices i where i.id = invoice_id));
create policy "payments on their invoices" on public.payments for select to trackitari_link
  using (exists (select 1 from public.invoices i where i.id = invoice_id));
create policy "their estimates" on public.estimates for select to trackitari_link
  using (client_id = private.link_client() and sent_at is not null);
create policy "lines of their estimates" on public.estimate_lines for select to trackitari_link
  using (exists (select 1 from public.estimates e where e.id = estimate_id));

create function public.client_page() returns table (
  client_id uuid, client_name text, client_address text, workspace_id uuid, workspace_name text,
  workspace_address text, invoice_footer text, currency text
) language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.address, w.id, w.name, w.address, w.invoice_footer, w.currency
  from public.clients c join public.workspaces w on w.id = c.workspace_id
  where c.id = private.link_client()
$$;
create function public.answer_estimate(estimate uuid, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.estimates e
    set accepted_at = case when accept then private.now() end, declined_at = case when accept then null else private.now() end
    where e.id = estimate and e.client_id = private.link_client() and e.sent_at is not null
      and e.accepted_at is null and e.declined_at is null
      and (e.valid_until is null or e.valid_until >= private.today());
  if not found then raise exception 'This estimate can''t be answered any more.' using errcode = 'P0001'; end if;
end $$;
revoke execute on function public.client_page(), public.answer_estimate(uuid, boolean) from public;
grant execute on function public.client_page(), public.answer_estimate(uuid, boolean) to trackitari_link, service_role;

-- The server itself runs everything. Everyone else was given what they need, by name, above.
grant execute on all functions in schema private, public to service_role;
