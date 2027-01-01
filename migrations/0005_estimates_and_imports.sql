-- Estimates a client can say yes to, and files of old hours and clients brought in from elsewhere.

-- Estimates ----------------------------------------------------------------------------------

-- Estimates are counted by themselves, apart from invoices.
alter table business add column next_estimate integer not null default 101 check (next_estimate between 1 and 999999999);

-- A draft until it gets its number. Then it has its own copy of everything printed on it, and only what
-- became of it still changes.
create table estimates (
  id text primary key not null,
  client_id text not null references clients (id),
  number integer unique check (number > 0),
  title text not null check (length(trim(title)) between 1 and 160),
  currency text not null check (currency glob '[A-Z][A-Z][A-Z]'),
  -- The last day it holds. Empty when it has none.
  valid_until text check (valid_until glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  note text not null default '' check (length(note) <= 2000),
  issue_date text check (issue_date glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  from_name text not null default '',
  from_address text not null default '',
  to_name text not null default '',
  to_address text not null default '',
  issued_at text,
  -- When the person last opened an email for it. Only they know whether it was sent.
  emailed_at text,
  -- What the client said, as the person wrote it down.
  answer text check (answer in ('accepted', 'declined')),
  answered_at text,
  -- What came of a yes: the project, the line that bills a deposit, and the line that takes it off again.
  project_id text references projects (id) on delete set null,
  deposit_line_id text references invoice_lines (id) on delete set null,
  deposit_off_line_id text references invoice_lines (id) on delete set null,
  -- The estimate this one was copied from, to take its place.
  version_of text references estimates (id) on delete set null,
  created_at text not null,
  constraint estimate_numbered_whole check (
    (issued_at is null) = (number is null) and (issued_at is null) = (issue_date is null)
  ),
  constraint estimate_answered_whole check ((answer is null) = (answered_at is null)),
  constraint only_numbered_is_answered check (answer is null or issued_at is not null),
  constraint only_a_yes_is_started check (
    answer is 'accepted' or (project_id is null and deposit_line_id is null and deposit_off_line_id is null)
  )
) strict;
create index estimates_client on estimates (client_id);
create index estimates_project on estimates (project_id) where project_id is not null;
create index estimates_deposit on estimates (deposit_line_id) where deposit_line_id is not null;
create index estimates_deposit_off on estimates (deposit_off_line_id) where deposit_off_line_id is not null;
create index estimates_version on estimates (version_of) where version_of is not null;

-- A deposit that is taken off another invoice is no longer billed once its own is canceled.
create trigger void_gives_deposit_back before update of voided_at on invoices
when old.voided_at is null and new.voided_at is not null begin
  select raise(abort, 'The deposit on this invoice is taken off a later one. Cancel that one first.')
  from estimates e
  join invoice_lines d on d.id = e.deposit_line_id and d.invoice_id = old.id
  join invoice_lines o on o.id = e.deposit_off_line_id
  join invoices i on i.id = o.invoice_id and i.issued_at is not null and i.voided_at is null;
  delete from invoice_lines where id in (
    select e.deposit_off_line_id from estimates e
    join invoice_lines d on d.id = e.deposit_line_id and d.invoice_id = old.id
  ) and invoice_id in (select id from invoices where issued_at is null);
end;

create table estimate_lines (
  id text primary key not null,
  estimate_id text not null references estimates (id) on delete cascade,
  position integer not null,
  description text not null check (length(trim(description)) between 1 and 2000),
  -- Hours at a rate, or neither for a fixed amount.
  minutes integer check (minutes > 0),
  rate_cents integer check (rate_cents >= 0),
  amount_cents integer not null check (amount_cents >= 0),
  constraint estimated_hours_add_up check (
    (minutes is null) = (rate_cents is null)
    and (minutes is null or amount_cents = cast(round(minutes * rate_cents / 60.0) as integer))
  )
) strict;
create index estimate_lines_estimate on estimate_lines (estimate_id, position);

create trigger estimate_starts_as_draft before insert on estimates
when new.issued_at is not null begin
  select raise(abort, 'An estimate starts as a draft.');
end;
create trigger numbered_estimate_comes_to_something before update of issued_at on estimates
when old.issued_at is null and new.issued_at is not null
  and (select coalesce(sum(amount_cents), 0) from estimate_lines where estimate_id = old.id) <= 0
begin
  select raise(abort, 'This estimate comes to nothing. Add a line before you save its PDF.');
end;
create trigger numbered_estimate_stays before update on estimates
when old.issued_at is not null and (
  new.id, new.client_id, new.number, new.title, new.currency, new.valid_until, new.note, new.issue_date,
  new.from_name, new.from_address, new.to_name, new.to_address, new.issued_at, new.created_at
) is not (
  old.id, old.client_id, old.number, old.title, old.currency, old.valid_until, old.note, old.issue_date,
  old.from_name, old.from_address, old.to_name, old.to_address, old.issued_at, old.created_at
)
begin
  select raise(abort, 'This estimate has its number, so it can''t change. Make a new version of it.');
end;
create trigger numbered_estimate_is_kept before delete on estimates
when old.issued_at is not null begin
  select raise(abort, 'This estimate has its number, so it stays.');
end;
create trigger estimate_line_only_on_draft before insert on estimate_lines
when (select issued_at from estimates where id = new.estimate_id) is not null begin
  select raise(abort, 'This estimate has its number, so it can''t change. Make a new version of it.');
end;
create trigger numbered_estimate_line_stays before update on estimate_lines
when (select issued_at from estimates where id = old.estimate_id) is not null begin
  select raise(abort, 'This estimate has its number, so it can''t change. Make a new version of it.');
end;
create trigger numbered_estimate_line_is_kept before delete on estimate_lines
when (select issued_at from estimates where id = old.estimate_id) is not null begin
  select raise(abort, 'This estimate has its number, so it can''t change. Make a new version of it.');
end;

-- Files brought in ---------------------------------------------------------------------------

create table imports (
  id text primary key not null,
  kind text not null check (kind in ('hours', 'clients')),
  file_name text not null check (length(file_name) between 1 and 255),
  row_count integer not null check (row_count > 0),
  created_at text not null,
  undone_at text
) strict;

-- What a file added, so that all of it can be taken out again.
alter table clients add column import_id text references imports (id) on delete set null;
alter table projects add column import_id text references imports (id) on delete set null;
alter table time_entries add column import_id text references imports (id) on delete set null;
create index clients_import on clients (import_id) where import_id is not null;
create index projects_import on projects (import_id) where import_id is not null;
create index time_entries_import on time_entries (import_id) where import_id is not null;

-- The row of the file as it was written, so the same row never comes in twice, whatever was changed since.
alter table time_entries add column import_row text;
create unique index time_entries_import_row on time_entries (import_row) where import_row is not null;

-- Billed before the hours came here, so there is no invoice for them. `isBilled` counts these with the rest.
alter table time_entries add column billed_elsewhere integer not null default 0 check (billed_elsewhere in (0, 1));
create trigger billed_elsewhere_is_never_billed before insert on invoice_lines
when new.time_entry_id is not null and (select billed_elsewhere from time_entries where id = new.time_entry_id)
begin
  select raise(abort, 'That time was billed before it came here.');
end;
-- Its rate is left out: the first rate of all still prices it, as it does any hour logged without one.
create trigger billed_elsewhere_stays before update of project_id, work_date, started_at, ended_at, minutes, billable, note
on time_entries
when old.billed_elsewhere and new.billed_elsewhere and (
  new.project_id, new.work_date, new.started_at, new.ended_at, new.minutes, new.billable, new.note
) is not (
  old.project_id, old.work_date, old.started_at, old.ended_at, old.minutes, old.billable, old.note
)
begin
  select raise(abort, 'This time was billed before it came here, so it can''t change.');
end;
create trigger billed_elsewhere_is_kept before delete on time_entries
when old.billed_elsewhere begin
  select raise(abort, 'This time was billed before it came here, so it can''t be deleted. Undo its import instead.');
end;
