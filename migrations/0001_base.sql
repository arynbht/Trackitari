-- One person's business: who they work for, what on, and the time it took. The rules that must hold are
-- here, so no screen can get around them. Moments are UTC text from toISOString, days are YYYY-MM-DD.

-- There is one business, so there is one row. It is empty until the person fills it in.
create table business (
  id integer primary key check (id = 1),
  name text not null default '' check (length(name) <= 120),
  person text not null default '' check (length(person) <= 120),
  email text not null default '' check (length(email) <= 320),
  address text not null default '' check (length(address) <= 1000),
  -- Money is kept in hundredths, so only currencies that have hundredths fit.
  currency text not null default 'USD' check (currency glob '[A-Z][A-Z][A-Z]' and currency not in (
    'BHD', 'BIF', 'CLF', 'CLP', 'DJF', 'GNF', 'IQD', 'ISK', 'JOD', 'JPY', 'KMF', 'KRW', 'KWD', 'LYD', 'MGA', 'MRU', 'OMR',
    'PYG', 'RWF', 'TND', 'UGX', 'UYI', 'UYW', 'VND', 'VUV', 'XAF', 'XOF', 'XPF')),
  timezone text not null default 'UTC',
  rate_cents integer check (rate_cents >= 0),
  payment_terms_days integer not null default 30 check (payment_terms_days between 0 and 365),
  round_minutes integer check (round_minutes in (5, 6, 10, 15, 30, 60)),
  guide_hidden integer not null default 0 check (guide_hidden in (0, 1))
) strict;
insert into business (id) values (1);
create trigger business_stays before delete on business begin
  select raise(abort, 'The business can''t be deleted.');
end;

create table clients (
  id text primary key not null,
  name text not null unique check (length(trim(name)) between 1 and 160),
  email text not null default '',
  address text not null default '',
  color text not null default 'sun' check (color in ('sun', 'coral', 'sky', 'mint', 'lilac', 'sand')),
  rate_cents integer check (rate_cents >= 0),
  payment_terms_days integer check (payment_terms_days between 0 and 365),
  -- One minute means this client is never rounded, whatever the business does.
  round_minutes integer check (round_minutes in (1, 5, 6, 10, 15, 30, 60)),
  note_required integer not null default 0 check (note_required in (0, 1)),
  archived_at text,
  created_at text not null
) strict;

create table projects (
  id text primary key not null,
  client_id text not null references clients (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  code text not null default '' check (length(code) <= 20),
  rate_cents integer check (rate_cents >= 0),
  billable integer not null default 1 check (billable in (0, 1)),
  starts_on text,
  budget_minutes integer check (budget_minutes > 0),
  budget_cents integer check (budget_cents > 0),
  budget_every text not null default 'once' check (budget_every in ('once', 'month')),
  fixed_cents integer check (fixed_cents > 0),
  archived_at text,
  created_at text not null,
  unique (client_id, name),
  constraint one_kind_of_budget check (budget_minutes is null or budget_cents is null),
  -- The price is what gets billed, so the hours behind it never are.
  constraint a_price_replaces_hours check (fixed_cents is null or billable = 0)
) strict;
create unique index projects_code on projects (lower(code)) where code <> '';

create table tasks (
  id text primary key not null,
  project_id text not null references projects (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  estimate_minutes integer check (estimate_minutes > 0),
  position integer not null default 0,
  done_at text,
  created_at text not null,
  unique (project_id, name),
  unique (id, project_id)
) strict;

-- Time -----------------------------------------------------------------------------------

create table time_entries (
  id text primary key not null,
  project_id text not null references projects (id),
  task_id text,
  work_date text not null check (work_date glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  started_at text,
  ended_at text,
  minutes integer check (minutes between 1 and 1440),
  -- What the client is charged for: the minutes worked, rounded up the way that was agreed.
  charge_minutes integer check (charge_minutes between 1 and 1440),
  rate_cents integer not null default 0 check (rate_cents >= 0),
  billable integer not null default 1 check (billable in (0, 1)),
  -- Not billable only because a fixed price covers it, so it can be billed if the price goes.
  covered integer not null default 0 check (covered in (0, 1)),
  note text not null default '' check (length(note) <= 2000),
  source text not null default 'typed' check (source in ('timer', 'typed', 'commits', 'claude_code', 'calendar', 'import')),
  source_label text not null default '',
  created_at text not null,
  -- Running: a start and no end. Finished: minutes, with or without clock times.
  constraint running_or_finished check (
    (minutes is null and started_at is not null and ended_at is null)
    or (minutes is not null and (started_at is null) = (ended_at is null))
  ),
  constraint ends_after_start check (ended_at is null or ended_at > started_at),
  foreign key (task_id, project_id) references tasks (id, project_id)
) strict;
create unique index one_running_timer on time_entries ((minutes is null)) where minutes is null;
create index time_entries_day on time_entries (work_date);
create index time_entries_project on time_entries (project_id, work_date);
create index time_entries_task on time_entries (task_id) where task_id is not null;

-- The rate comes from the most exact place that has one, and so does the rounding.
create view project_terms as
select p.id as project_id, c.name as client_name, c.note_required,
  coalesce(p.rate_cents, c.rate_cents, b.rate_cents, 0) as rate_cents,
  coalesce(c.round_minutes, b.round_minutes, 1) as step,
  p.fixed_cents is not null as priced
from projects p join clients c on c.id = p.client_id join business b on b.id = 1;

create trigger wants_a_note before insert on time_entries
when new.minutes is not null and trim(new.note) = '' and new.source <> 'import'
  and (select note_required from project_terms where project_id = new.project_id)
begin
  select raise(abort, 'This client wants a note on every entry. Say what you did.');
end;
create trigger still_wants_a_note before update of minutes, note, project_id on time_entries
when new.minutes is not null and trim(new.note) = '' and new.source <> 'import'
  and (new.minutes is not old.minutes or new.note <> old.note or new.project_id <> old.project_id)
  and (select note_required from project_terms where project_id = new.project_id)
begin
  select raise(abort, 'This client wants a note on every entry. Say what you did.');
end;

-- Worked out when time is logged, whatever was sent, so a later change of the rate or the rounding leaves it alone.
create trigger priced_when_logged after insert on time_entries begin
  update time_entries set (rate_cents, covered, charge_minutes) = (
    select t.rate_cents, t.priced, min(1440, (new.minutes + t.step - 1) / t.step * t.step)
    from project_terms t where t.project_id = new.project_id
  ) where id = new.id;
end;
create trigger priced_when_moved after update of project_id on time_entries
when new.project_id <> old.project_id begin
  update time_entries set (rate_cents, covered, charge_minutes) = (
    select t.rate_cents, t.priced, min(1440, (new.minutes + t.step - 1) / t.step * t.step)
    from project_terms t where t.project_id = new.project_id
  ) where id = new.id;
end;
create trigger charged_when_resized after update of minutes on time_entries
when new.minutes is not old.minutes and new.project_id = old.project_id begin
  update time_entries set charge_minutes = (
    select min(1440, (new.minutes + t.step - 1) / t.step * t.step)
    from project_terms t where t.project_id = new.project_id
  ) where id = new.id;
end;

-- Hours logged before there was any rate were kept at zero. The first rate prices them. A rate that was
-- set to zero on purpose is left alone.
create trigger first_rate_of_all after update of rate_cents on business
when old.rate_cents is null and new.rate_cents > 0 begin
  update time_entries set rate_cents = (select rate_cents from project_terms t where t.project_id = time_entries.project_id)
  where rate_cents = 0;
end;
create trigger first_rate_of_client after update of rate_cents on clients
when old.rate_cents is null and new.rate_cents > 0 begin
  update time_entries set rate_cents = (select rate_cents from project_terms t where t.project_id = time_entries.project_id)
  where rate_cents = 0 and project_id in (select id from projects where client_id = new.id);
end;
create trigger first_rate_of_project after update of rate_cents on projects
when old.rate_cents is null and new.rate_cents > 0 begin
  update time_entries set rate_cents = new.rate_cents where rate_cents = 0 and project_id = new.id;
end;

-- What the computer saw ------------------------------------------------------------------

-- Things that happened, with the time they happened: a commit, a meeting, a coding session.
create table activity (
  id text primary key not null,
  project_id text references projects (id) on delete cascade,
  source text not null check (source in ('commits', 'claude_code', 'calendar')),
  external_id text not null,
  happened_at text not null,
  ended_at text check (ended_at is null or ended_at >= happened_at),
  title text not null check (length(title) <= 500),
  unique (source, external_id)
) strict;
create index activity_when on activity (happened_at);

-- A draft someone has to accept. It never counts as time until then.
create table suggestions (
  id text primary key not null,
  project_id text references projects (id) on delete cascade,
  work_date text not null,
  started_at text not null,
  ended_at text not null check (ended_at > started_at),
  note text not null default '',
  source text not null check (source in ('commits', 'claude_code', 'calendar')),
  source_label text not null default '',
  decision text check (decision in ('accepted', 'dismissed')),
  decided_at text,
  entry_id text references time_entries (id) on delete set null,
  created_at text not null,
  unique (started_at, ended_at),
  constraint decided_together check ((decision is null) = (decided_at is null))
) strict;
create index suggestions_open on suggestions (work_date) where decision is null;

-- Who a client is, and what is known about them --------------------------------------------

create table contacts (
  id text primary key not null,
  client_id text not null references clients (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  role text not null default '' check (length(role) <= 200),
  email text not null default '' check (length(email) <= 320),
  phone text not null default '' check (length(phone) <= 60),
  created_at text not null
) strict;
create index contacts_client on contacts (client_id);

-- A note is about a client, or about one of their projects.
create table notes (
  id text primary key not null,
  client_id text not null references clients (id) on delete cascade,
  project_id text references projects (id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at text not null
) strict;
create index notes_client on notes (client_id, created_at);
create trigger same_client before insert on notes
when new.project_id is not null
  and not exists (select 1 from projects p where p.id = new.project_id and p.client_id = new.client_id)
begin
  select raise(abort, 'That project belongs to another client.');
end;

create table saved_views (
  id text primary key not null,
  name text not null unique check (length(trim(name)) between 1 and 80),
  query text not null check (length(query) <= 1000),
  created_at text not null
) strict;
