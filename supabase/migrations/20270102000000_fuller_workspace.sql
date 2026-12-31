-- Tasks, rounding, budgets in money, people at a client, notes, files, credit notes, mileage, bills that
-- repeat more or less often than monthly, daily reports and saved views.

-- Clients and projects -----------------------------------------------------------------

alter table public.workspaces
  add column round_minutes integer check (round_minutes in (5, 6, 10, 15, 30, 60)),
  -- Tenths of a cent, because a mile is paid at amounts like 72.5 cents.
  add column mile_rate_tenths integer check (mile_rate_tenths between 1 and 100000),
  add column claude_notes boolean not null default false;
grant update (round_minutes, mile_rate_tenths, claude_notes) on public.workspaces to trackitari_person;
-- How many notes Claude has written for a workspace that day, beside its emails.
alter table public.mail_counts add column notes integer not null default 0;

alter table public.clients
  -- One minute means this client is never rounded, whatever the workspace does.
  add column round_minutes integer check (round_minutes in (1, 5, 6, 10, 15, 30, 60)),
  add column note_required boolean not null default false;

alter table public.projects
  add column code text not null default '' check (length(code) <= 20),
  add column starts_on date,
  add column budget_cents bigint check (budget_cents > 0),
  add column budget_every text not null default 'once' check (budget_every in ('once', 'month')),
  add column fixed_cents bigint check (fixed_cents > 0),
  add constraint one_kind_of_budget check (budget_minutes is null or budget_cents is null),
  -- The price is what gets billed, so the hours behind it never are.
  add constraint a_price_replaces_hours check (fixed_cents is null or not billable);
create unique index projects_code on public.projects (workspace_id, lower(code)) where code <> '';

-- Tasks --------------------------------------------------------------------------------

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 200),
  estimate_minutes integer check (estimate_minutes > 0),
  assigned_to uuid references public.profiles (id) on delete set null,
  position integer not null default 0,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, name),
  unique (id, project_id),
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete cascade
);
create index tasks_workspace on public.tasks (workspace_id);

-- Time ---------------------------------------------------------------------------------

alter table public.time_entries
  add column task_id uuid,
  -- What the client is charged for: the minutes worked, rounded up the way that was agreed.
  add column charge_minutes integer check (charge_minutes between 1 and 1440),
  -- Not billable only because a fixed price covers it, so it can be billed if the price goes.
  add column covered boolean not null default false,
  add foreign key (task_id, project_id) references public.tasks (id, project_id);
alter table public.time_entries disable trigger user;
update public.time_entries set charge_minutes = minutes;
alter table public.time_entries enable trigger user;
alter table public.time_entries
  add constraint charged_when_finished check ((minutes is null) = (charge_minutes is null));
create index time_entries_task on public.time_entries (task_id) where task_id is not null;

-- Worked out when the time is logged, like its rate, so a later change of the rule leaves it alone.
create function private.round_up() returns trigger
language plpgsql security definer set search_path = '' as $$
declare step integer; needs_note boolean; client_name text; priced boolean;
begin
  select coalesce(c.round_minutes, w.round_minutes, 1), c.note_required, c.name, p.fixed_cents is not null
    into step, needs_note, client_name, priced
    from public.projects p
    join public.clients c on c.id = p.client_id
    join public.workspaces w on w.id = p.workspace_id
    -- This runs before the foreign key is checked, so another workspace's client must not be found here.
    where p.id = new.project_id and p.workspace_id = new.workspace_id;
  if tg_op = 'INSERT' or new.project_id <> old.project_id then
    new.covered := coalesce(priced, false);
  end if;
  if new.minutes is null then
    new.charge_minutes := null;
    return new;
  end if;
  if tg_op = 'INSERT' or new.minutes is distinct from old.minutes or new.project_id <> old.project_id then
    new.charge_minutes := ceil(new.minutes / coalesce(step, 1)::numeric) * coalesce(step, 1);
  else
    new.charge_minutes := old.charge_minutes;
  end if;
  if needs_note and new.source <> 'import' and trim(new.note) = '' and (
    tg_op = 'INSERT' or (new.minutes, new.note, new.project_id) is distinct from (old.minutes, old.note, old.project_id)
  ) then
    raise exception '% wants a note on every entry. Say what you did.', client_name using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger round_up before insert or update on public.time_entries
  for each row execute function private.round_up();

-- Who a client is, what is known about them, and their files ----------------------------

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 160),
  role text not null default '' check (length(role) <= 200),
  email text not null default '' check (length(email) <= 320),
  phone text not null default '' check (length(phone) <= 60),
  created_at timestamptz not null default now(),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade
);
create index contacts_client on public.contacts (client_id);

-- A note is about a client, or about one of their projects.
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id uuid not null,
  project_id uuid,
  written_by uuid references public.profiles (id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete cascade
);
create index notes_client on public.notes (client_id, created_at desc);

-- Kept in the database, so the same rules decide who can open one.
create table public.files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Null for a receipt, which belongs to the person who paid.
  client_id uuid,
  project_id uuid,
  uploaded_by uuid references public.profiles (id) on delete set null,
  name text not null check (length(trim(name)) between 1 and 200),
  content_type text not null default 'application/octet-stream' check (length(content_type) <= 120),
  size_bytes integer not null check (size_bytes between 1 and 4194304),
  content bytea not null,
  -- The email it came in, so the same one never lands twice.
  external_id text,
  created_at timestamptz not null default now(),
  unique (id, workspace_id),
  unique (workspace_id, external_id),
  constraint size_is_true check (size_bytes = octet_length(content)),
  constraint a_project_has_a_client check (project_id is null or client_id is not null),
  foreign key (client_id, workspace_id) references public.clients (id, workspace_id) on delete cascade,
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete cascade
);
create index files_client on public.files (client_id, created_at desc);

create function private.same_client() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.project_id is not null
    and not exists (select 1 from public.projects p where p.id = new.project_id and p.client_id = new.client_id) then
    raise exception 'That project belongs to another client.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger same_client before insert or update on public.notes
  for each row execute function private.same_client();
create trigger same_client before insert or update on public.files
  for each row execute function private.same_client();

create function private.room_for_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.workspaces w where w.id = new.workspace_id for no key update;
  if (select coalesce(sum(f.size_bytes), 0) from public.files f where f.workspace_id = new.workspace_id)
    + new.size_bytes > 209715200 then
    raise exception 'Your files have reached 200 MB, which is the most. Delete some first.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger room_for_file before insert on public.files
  for each row execute function private.room_for_file();

-- Expenses -----------------------------------------------------------------------------

alter table public.expenses
  add column receipt_id uuid,
  -- Tenths of a mile, at tenths of a cent.
  add column miles_tenths integer check (miles_tenths > 0),
  add column mile_rate_tenths integer check (mile_rate_tenths > 0),
  add foreign key (receipt_id, workspace_id) references public.files (id, workspace_id),
  add constraint miles_have_a_rate check ((miles_tenths is null) = (mile_rate_tenths is null)),
  add constraint mileage_amount check (
    miles_tenths is null or amount_cents = round(miles_tenths::numeric * mile_rate_tenths / 100)
  );
create unique index one_expense_per_receipt on public.expenses (receipt_id) where receipt_id is not null;

-- A receipt often turns up after the bill went out. It changes nothing the client was charged.
create or replace function private.lock_billed_expense() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  if exists (select 1 from public.billed_expenses b where b.expense_id = old.id and b.released_at is null)
    and (tg_op = 'DELETE' or (to_jsonb(new) - 'receipt_id') <> (to_jsonb(old) - 'receipt_id')) then
    raise exception 'This expense is on an invoice, so it can''t be changed.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- A person can only attach a receipt they can open.
create function private.own_receipt() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.receipt_id is not null and (tg_op = 'INSERT' or new.receipt_id is distinct from old.receipt_id)
    and not exists (select 1 from public.files f where f.id = new.receipt_id and f.client_id is null) then
    raise exception 'That receipt isn''t there any more. Add it again.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger own_receipt before insert or update on public.expenses
  for each row execute function private.own_receipt();

-- The address a person forwards receipts to.
create table public.receipt_inboxes (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique check (token ~ '^[a-z0-9]{16,40}$'),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- Invoices -----------------------------------------------------------------------------

-- A fixed price is billed once, the way an hour is.
create table public.billed_prices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  invoice_id uuid not null,
  project_id uuid not null,
  line_id uuid references public.invoice_lines (id) on delete cascade,
  released_at timestamptz,
  foreign key (invoice_id, workspace_id) references public.invoices (id, workspace_id) on delete cascade,
  foreign key (project_id, workspace_id) references public.projects (id, workspace_id) on delete restrict
);
create unique index a_price_is_billed_once on public.billed_prices (project_id) where released_at is null;
create index billed_prices_invoice on public.billed_prices (invoice_id);
create trigger lock_sent before insert or update or delete on public.billed_prices
  for each row execute function private.lock_billed();
create trigger audit after insert or update or delete on public.billed_prices
  for each row execute function private.write_audit();

create or replace function private.release_voided() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.billed_time set released_at = new.voided_at where invoice_id = new.id and released_at is null;
  update public.billed_expenses set released_at = new.voided_at where invoice_id = new.id and released_at is null;
  update public.billed_prices set released_at = new.voided_at where invoice_id = new.id and released_at is null;
  return null;
end $$;

-- lpad cuts a number that is longer than the length it pads to.
create or replace function public.take_invoice_number(ws uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare taken text;
begin
  if not private.can_manage(ws)
    and current_setting('request.jwt.claims', true)::jsonb ->> 'role' is distinct from 'service_role' then
    raise exception 'Only an owner or a manager can number an invoice.' using errcode = '42501';
  end if;
  update public.workspaces set next_invoice_number = next_invoice_number + 1 where id = ws
    returning invoice_prefix || lpad(
      (next_invoice_number - 1)::text, greatest(4, length((next_invoice_number - 1)::text)), '0'
    ) into taken;
  return taken;
end $$;

-- A credit takes money off an invoice that was sent. The invoice itself never changes.
-- Several credits must add up to the invoice's own tax, so each keeps its tax to the cent.
alter table public.invoices add column credit_tax_cents bigint,
  add constraint tax_of_a_credit check (credit_tax_cents is null or kind = 'credit' and credit_tax_cents >= 0);
create or replace view public.invoice_totals with (security_invoker = true) as
with lines as (
  select invoice_id, sum(amount_cents)::bigint as subtotal from public.invoice_lines group by invoice_id
), paid as (
  select invoice_id, sum(amount_cents)::bigint as paid from public.payments group by invoice_id
), sums as (
  select i.*, coalesce(l.subtotal, 0) as subtotal_cents, coalesce(p.paid, 0) as paid_cents,
    coalesce(i.credit_tax_cents,
      round((coalesce(l.subtotal, 0) - i.discount_cents) * i.tax_basis_points / 10000.0)::bigint) as tax_cents
  from public.invoices i
  left join lines l on l.invoice_id = i.id
  left join paid p on p.invoice_id = i.id
), credited as (
  select credits_invoice_id as invoice_id, sum(subtotal_cents - discount_cents + tax_cents)::bigint as credited
  from sums where kind = 'credit' and sent_at is not null and voided_at is null
  group by credits_invoice_id
), whole as (
  select s.*, coalesce(c.credited, 0::bigint) as credited_cents,
    case when s.kind = 'credit' then 0::bigint
      else s.subtotal_cents - s.discount_cents + s.tax_cents - s.paid_cents - coalesce(c.credited, 0::bigint)
    end as balance
  from sums s left join credited c on c.invoice_id = s.id
)
select id as invoice_id, workspace_id, client_id, kind, number, currency, issue_date, due_date, sent_at, voided_at,
  subtotal_cents, discount_cents, tax_cents,
  subtotal_cents - discount_cents + tax_cents as total_cents,
  paid_cents,
  balance as balance_cents,
  case
    when voided_at is not null then 'void'
    when sent_at is null then 'draft'
    when kind = 'credit' then 'credit'
    when balance <= 0 then 'paid'
    when due_date < private.today() then 'overdue'
    else 'sent'
  end as status,
  credited_cents,
  credits_invoice_id
from whole;

create function private.check_credit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  target public.invoices;
  sending boolean := new.sent_at is not null and (tg_op = 'INSERT' or old.sent_at is null);
begin
  if tg_op = 'UPDATE' and new.voided_at is not null and old.voided_at is null and new.kind = 'invoice'
    and exists (
      select 1 from public.invoices c
      where c.credits_invoice_id = new.id and c.sent_at is not null and c.voided_at is null
    ) then
    raise exception 'This invoice has a credit. Void the credit first.' using errcode = 'P0001';
  end if;
  if new.kind = 'invoice' then return new; end if;
  select * into target from public.invoices i where i.id = new.credits_invoice_id for no key update;
  if target.id is null or target.kind <> 'invoice' or target.workspace_id <> new.workspace_id
    or target.client_id <> new.client_id or target.currency <> new.currency then
    raise exception 'A credit is for one of this client''s own invoices.' using errcode = 'P0001';
  end if;
  if new.voided_at is null and (target.sent_at is null or target.voided_at is not null) then
    raise exception 'Only an invoice that was sent can be credited.' using errcode = 'P0001';
  end if;
  if sending and (
    select coalesce(sum(t.total_cents), 0) from public.invoice_totals t
    where t.credits_invoice_id = target.id
      and (t.sent_at is not null and t.voided_at is null or t.invoice_id = new.id)
  ) > (select t.total_cents from public.invoice_totals t where t.invoice_id = target.id) then
    raise exception 'That credits more than the invoice was for.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger check_credit before insert or update on public.invoices
  for each row execute function private.check_credit();

alter table public.recurring_invoices
  add column every text not null default 'month' check (every in ('week', 'month', 'quarter', 'year')),
  alter column day_of_month drop not null,
  add constraint a_week_has_no_date check ((every = 'week') = (day_of_month is null));

-- People -------------------------------------------------------------------------------

-- What someone is paid and how much they can take on. For whoever runs the workspace.
create table public.person_terms (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  contractor boolean not null default false,
  pay_cents bigint check (pay_cents >= 0),
  week_minutes integer not null default 2400 check (week_minutes between 0 and 10080),
  primary key (workspace_id, user_id)
);

create table public.daily_reports (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  did text not null default '' check (length(did) <= 4000),
  next text not null default '' check (length(next) <= 4000),
  blocked text not null default '' check (length(blocked) <= 4000),
  unblocked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id, day)
);

create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  query text not null check (length(query) <= 1000),
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id, name)
);

-- Who may see and change what ----------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['tasks', 'contacts', 'notes', 'files', 'receipt_inboxes', 'billed_prices', 'person_terms',
    'daily_reports', 'saved_views'] loop
    execute format('create trigger a_stay_put before update on public.%I
      for each row execute function private.stay_put()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to trackitari_person', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['contacts', 'billed_prices', 'person_terms'] loop
    execute format('create policy "managers only" on public.%I for all to trackitari_person using (private.can_manage(workspace_id)) with check (private.can_manage(workspace_id))', t);
  end loop;
  foreach t in array array['receipt_inboxes', 'saved_views'] loop
    execute format('create policy "only mine" on public.%I for all to trackitari_person using (user_id = (select private.uid()) and private.is_member(workspace_id)) with check (user_id = (select private.uid()) and private.is_member(workspace_id))', t);
  end loop;
end $$;
-- What is in a file never changes. Another version is another file.
revoke update on public.files from trackitari_person;
grant update (name) on public.files to trackitari_person;

create policy "team reads" on public.tasks for select to trackitari_person using (private.is_member(workspace_id));
create policy "managers add" on public.tasks for insert to trackitari_person
  with check (private.can_manage(workspace_id));
create policy "managers and whoever is on it change" on public.tasks for update to trackitari_person
  using (private.can_manage(workspace_id) or private.is_member(workspace_id) and assigned_to = (select private.uid()))
  with check (private.can_manage(workspace_id) or private.is_member(workspace_id) and assigned_to = (select private.uid()));
create policy "managers delete" on public.tasks for delete to trackitari_person
  using (private.can_manage(workspace_id));

create function private.guard_task() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to)
    and not private.works_here(new.workspace_id, new.assigned_to) then
    raise exception 'That person isn''t on your team.' using errcode = 'P0001';
  end if;
  if (select private.uid()) is null or private.can_manage(new.workspace_id) then return new; end if;
  if (to_jsonb(new) - 'done_at') <> (to_jsonb(old) - 'done_at') then
    raise exception 'Only an owner or a manager can change a task.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_task before insert or update on public.tasks
  for each row execute function private.guard_task();

-- What is said about a client is for whoever runs the workspace. What is said about a project is for the team.
create policy "managers, or the team on a project" on public.notes for select to trackitari_person
  using (private.can_manage(workspace_id) or project_id is not null and private.is_member(workspace_id));
create policy "I write mine" on public.notes for insert to trackitari_person
  with check (written_by = (select private.uid())
    and (private.can_manage(workspace_id) or project_id is not null and private.is_member(workspace_id)));
create policy "I delete mine, or I manage" on public.notes for delete to trackitari_person
  using (private.can_manage(workspace_id) or written_by = (select private.uid()) and private.is_member(workspace_id));

create policy "managers, mine, or the team on a project" on public.files for select to trackitari_person
  using (private.can_manage(workspace_id)
    or private.is_member(workspace_id) and (uploaded_by = (select private.uid()) or project_id is not null));
create policy "I add mine" on public.files for insert to trackitari_person
  with check (uploaded_by = (select private.uid()) and external_id is null
    and (private.can_manage(workspace_id)
      or private.is_member(workspace_id) and (client_id is null or project_id is not null)));
create policy "I rename mine, or I manage" on public.files for update to trackitari_person
  using (private.can_manage(workspace_id) or uploaded_by = (select private.uid()) and private.is_member(workspace_id))
  with check (private.can_manage(workspace_id) or uploaded_by = (select private.uid()) and private.is_member(workspace_id));
create policy "I delete mine, or I manage" on public.files for delete to trackitari_person
  using (private.can_manage(workspace_id) or uploaded_by = (select private.uid()) and private.is_member(workspace_id));

create policy "mine, or I manage" on public.daily_reports for select to trackitari_person
  using (private.can_manage(workspace_id) or user_id = (select private.uid()) and private.is_member(workspace_id));
create policy "I write mine" on public.daily_reports for insert to trackitari_person
  with check (user_id = (select private.uid()) and private.is_member(workspace_id));
create policy "I change mine, or I manage" on public.daily_reports for update to trackitari_person
  using (private.can_manage(workspace_id) or user_id = (select private.uid()) and private.is_member(workspace_id))
  with check (private.can_manage(workspace_id) or user_id = (select private.uid()) and private.is_member(workspace_id));
create policy "I delete mine" on public.daily_reports for delete to trackitari_person
  using (user_id = (select private.uid()) and private.is_member(workspace_id));

-- A manager can say someone is no longer stuck. The words stay the person's own.
create function private.guard_report() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select private.uid()) is not null and new.user_id <> (select private.uid())
    and (to_jsonb(new) - 'unblocked_at' - 'updated_at') <> (to_jsonb(old) - 'unblocked_at' - 'updated_at') then
    raise exception 'Only the person who wrote it can change a daily report.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_report before update on public.daily_reports
  for each row execute function private.guard_report();

-- Signing in ---------------------------------------------------------------------------

-- Whether someone also signs in with a code from an app. Asked for whoever hasn't given one yet.
create function private.has_second_step() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.mfa_factors f where f.user_id = (select private.uid()) and f.status::text = 'verified'
  )
$$;
grant execute on function private.has_second_step() to trackitari_person;

-- A note someone had written from their commits, so reading the commits again doesn't undo it.
alter table public.suggestions add column note_written boolean not null default false;

-- The same rules, asked once for a whole query and not again for every row. A year of time has
-- thousands of rows, and every page adds some of them up.
create function private.member_of() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id from public.memberships m where m.user_id = (select private.uid())
$$;
create function private.manager_of() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id from public.memberships m
  where m.user_id = (select private.uid()) and m.role in ('owner', 'manager')
$$;
grant execute on function private.member_of(), private.manager_of() to trackitari_person;

do $$
declare p record;
begin
  for p in select tablename, policyname, qual from pg_policies
    where schemaname = 'public' and qual ~ 'private\.(is_member|can_manage)\(workspace_id\)' loop
    execute format('alter policy %I on public.%I using (%s)', p.policyname, p.tablename,
      replace(replace(p.qual,
        'private.is_member(workspace_id)', '(workspace_id in (select private.member_of()))'),
        'private.can_manage(workspace_id)', '(workspace_id in (select private.manager_of()))'));
  end loop;
end $$;

grant execute on all functions in schema private, public to service_role;
