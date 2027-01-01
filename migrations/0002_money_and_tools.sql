-- Invoices, how the person gets paid, and the tools that fill in the day.

-- Settings ---------------------------------------------------------------------------------

-- The number the next invoice gets. Whoever already sends invoices sets it to follow on from theirs.
alter table business add column next_invoice integer not null default 1001 check (next_invoice between 1 and 999999999);
-- The first page is for someone who hasn't started. Anyone with a client has.
alter table business add column started integer not null default 0 check (started in (0, 1));
update business set started = exists (select 1 from clients);
alter table business add column claude_code integer not null default 0 check (claude_code in (0, 1));
-- Where each copy is saved a second time. Empty until the person chooses a folder.
alter table business add column second_folder text not null default '' check (length(second_folder) <= 1000);

-- What a client needs to pay by bank transfer. The country decides what the codes are called.
create table bank (
  id integer primary key check (id = 1),
  country text not null default '' check (country = '' or country glob '[A-Z][A-Z]'),
  account_name text not null default '' check (length(account_name) <= 160),
  bank_name text not null default '' check (length(bank_name) <= 160),
  -- A routing number, a sort code, a BIC: whatever finds the bank there.
  bank_code text not null default '' check (length(bank_code) <= 40),
  -- An account number or an IBAN.
  account_number text not null default '' check (length(account_number) <= 60),
  account_type text not null default '' check (length(account_type) <= 60),
  extra text not null default '' check (length(extra) <= 500)
) strict;
insert into bank (id) values (1);
create trigger bank_stays before delete on bank begin
  select raise(abort, 'The bank details can be emptied, not deleted.');
end;

-- Invoices ---------------------------------------------------------------------------------

-- A draft until it is issued. Then it has a number and its own copy of everything printed on it, and
-- nothing on it changes again.
create table invoices (
  id text primary key not null,
  client_id text not null references clients (id),
  number integer unique check (number > 0),
  currency text not null check (currency glob '[A-Z][A-Z][A-Z]'),
  terms_days integer not null check (terms_days between 0 and 365),
  issue_date text check (issue_date glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  due_date text check (due_date glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  -- Hundredths of a percent, so 825 is 8.25%.
  tax_basis_points integer not null default 0 check (tax_basis_points between 0 and 10000),
  note text not null default '' check (length(note) <= 2000),
  from_name text not null default '',
  from_address text not null default '',
  to_name text not null default '',
  to_address text not null default '',
  -- The bank details as printed: a list of name and value.
  pay_to text not null default '[]' check (json_valid(pay_to)),
  pay_note text not null default '',
  issued_at text,
  -- When the person last opened an email for it. Only they know whether it was sent.
  emailed_at text,
  voided_at text,
  created_at text not null,
  constraint issued_is_whole check (
    (issued_at is null) = (number is null) and (issued_at is null) = (issue_date is null)
    and (issued_at is null) = (due_date is null)
  ),
  constraint due_after_issue check (due_date >= issue_date),
  constraint only_issued_is_voided check (voided_at is null or issued_at is not null)
) strict;
-- Work for a client goes on the draft they have.
create unique index one_draft on invoices (client_id) where issued_at is null;
create index invoices_client on invoices (client_id);

create table invoice_lines (
  id text primary key not null,
  invoice_id text not null references invoices (id) on delete cascade,
  position integer not null,
  -- The project, as it was called. Empty for a line the person wrote.
  heading text not null default '' check (length(heading) <= 160),
  work_date text,
  description text not null default '' check (length(description) <= 2000),
  minutes integer check (minutes > 0),
  rate_cents integer check (rate_cents >= 0),
  amount_cents integer not null,
  -- The hours it bills, or the project whose fixed price it bills. Neither for a line the person wrote.
  time_entry_id text references time_entries (id) on delete set null,
  price_of text references projects (id) on delete set null,
  constraint one_thing check (time_entry_id is null or price_of is null),
  -- An hourly line can't say one thing and charge another.
  constraint hourly_amount check (
    minutes is null or (rate_cents is not null and amount_cents = cast(round(minutes * rate_cents / 60.0) as integer))
  )
) strict;
create index invoice_lines_invoice on invoice_lines (invoice_id, position);
create index invoice_lines_time on invoice_lines (time_entry_id) where time_entry_id is not null;
create index invoice_lines_price on invoice_lines (price_of) where price_of is not null;

-- Money the person saw arrive in their bank. One written down by mistake is taken off again.
create table payments (
  id text primary key not null,
  invoice_id text not null references invoices (id),
  amount_cents integer not null check (amount_cents > 0),
  received_on text not null check (received_on glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  note text not null default '' check (length(note) <= 500),
  created_at text not null
) strict;
create index payments_invoice on payments (invoice_id);

-- Added up here and nowhere else, and never stored.
create view invoice_totals as
with sums as (
  select i.id, i.discount_cents, i.tax_basis_points,
    coalesce((select sum(amount_cents) from invoice_lines l where l.invoice_id = i.id), 0) as subtotal_cents,
    coalesce((select sum(amount_cents) from payments p where p.invoice_id = i.id), 0) as paid_cents
  from invoices i
), taxed as (
  select *, cast(round((subtotal_cents - discount_cents) * tax_basis_points / 10000.0) as integer) as tax_cents from sums
)
select id as invoice_id, subtotal_cents, tax_cents, subtotal_cents - discount_cents + tax_cents as total_cents, paid_cents,
  subtotal_cents - discount_cents + tax_cents - paid_cents as balance_cents
from taxed;

-- Hours count as billed once their invoice is issued, and stop when it is voided.
create view billed_time as
select l.time_entry_id from invoice_lines l join invoices i on i.id = l.invoice_id
where l.time_entry_id is not null and i.issued_at is not null and i.voided_at is null;
create view billed_prices as
select l.price_of as project_id from invoice_lines l join invoices i on i.id = l.invoice_id
where l.price_of is not null and i.issued_at is not null and i.voided_at is null;

create trigger invoice_starts_as_draft before insert on invoices
when new.issued_at is not null begin
  select raise(abort, 'An invoice starts as a draft.');
end;
create trigger issued_comes_to_something before update of issued_at on invoices
when old.issued_at is null and new.issued_at is not null
  and (select total_cents from invoice_totals where invoice_id = old.id) <= 0
begin
  select raise(abort, 'This invoice comes to nothing. Add a line before you send it.');
end;
create trigger issued_invoice_stays before update on invoices
when old.issued_at is not null and (
  new.id, new.client_id, new.number, new.currency, new.terms_days, new.issue_date, new.due_date, new.discount_cents,
  new.tax_basis_points, new.note, new.from_name, new.from_address, new.to_name, new.to_address, new.pay_to, new.pay_note,
  new.issued_at, new.created_at
) is not (
  old.id, old.client_id, old.number, old.currency, old.terms_days, old.issue_date, old.due_date, old.discount_cents,
  old.tax_basis_points, old.note, old.from_name, old.from_address, old.to_name, old.to_address, old.pay_to, old.pay_note,
  old.issued_at, old.created_at
)
begin
  select raise(abort, 'This invoice has its number, so it can''t change. Cancel it and make a new one.');
end;
create trigger issued_invoice_is_kept before delete on invoices
when old.issued_at is not null begin
  select raise(abort, 'This invoice has its number, so it stays. Cancel it instead.');
end;
create trigger void_is_for_good before update of voided_at on invoices
when old.voided_at is not null and new.voided_at is not old.voided_at begin
  select raise(abort, 'This invoice was canceled for good. Make a new one.');
end;
create trigger void_only_unpaid before update of voided_at on invoices
when old.voided_at is null and new.voided_at is not null
  and exists (select 1 from payments where invoice_id = old.id)
begin
  select raise(abort, 'This invoice has a payment on it. Take the payment off before you cancel it.');
end;

create trigger line_only_on_draft before insert on invoice_lines
when (select issued_at from invoices where id = new.invoice_id) is not null begin
  select raise(abort, 'This invoice has its number, so it can''t change. Cancel it and make a new one.');
end;
create trigger issued_line_stays before update of invoice_id, position, heading, work_date, description, minutes, rate_cents, amount_cents
on invoice_lines
when (select issued_at from invoices where id = old.invoice_id) is not null begin
  select raise(abort, 'This invoice has its number, so it can''t change. Cancel it and make a new one.');
end;
create trigger issued_line_is_kept before delete on invoice_lines
when (select issued_at from invoices where id = old.invoice_id) is not null begin
  select raise(abort, 'This invoice has its number, so it can''t change. Cancel it and make a new one.');
end;
create trigger line_keeps_its_work before update of invoice_id, time_entry_id, price_of on invoice_lines
when new.invoice_id <> old.invoice_id
  or (new.time_entry_id is not null and new.time_entry_id is not old.time_entry_id)
  or (new.price_of is not null and new.price_of is not old.price_of)
begin
  select raise(abort, 'A line bills one thing. Take it off and add another.');
end;
create trigger time_billed_once before insert on invoice_lines
when new.time_entry_id is not null and exists (
  select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
  where l.time_entry_id = new.time_entry_id and i.voided_at is null
)
begin
  select raise(abort, 'That time is on an invoice already.');
end;
create trigger time_that_can_be_billed before insert on invoice_lines
when new.time_entry_id is not null and not exists (
  select 1 from time_entries t join projects p on p.id = t.project_id join invoices i on i.client_id = p.client_id
  where t.id = new.time_entry_id and i.id = new.invoice_id and t.billable and t.minutes is not null
)
begin
  select raise(abort, 'Only finished, billable time for this client can go on their invoice.');
end;
create trigger price_billed_once before insert on invoice_lines
when new.price_of is not null and exists (
  select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
  where l.price_of = new.price_of and i.voided_at is null
)
begin
  select raise(abort, 'That price is on an invoice already.');
end;
create trigger price_that_can_be_billed before insert on invoice_lines
when new.price_of is not null and not exists (
  select 1 from projects p join invoices i on i.client_id = p.client_id
  where p.id = new.price_of and i.id = new.invoice_id and p.fixed_cents is not null
)
begin
  select raise(abort, 'Only a fixed price agreed with this client can go on their invoice.');
end;

create trigger payment_fits before insert on payments
when not exists (
  select 1 from invoices i join invoice_totals t on t.invoice_id = i.id
  where i.id = new.invoice_id and i.issued_at is not null and i.voided_at is null and new.amount_cents <= t.balance_cents
)
begin
  select raise(abort, 'That is more than is left to pay on this invoice.');
end;
create trigger payment_stays before update on payments begin
  select raise(abort, 'Take this payment off and add it again.');
end;

-- What time on an invoice may still do ------------------------------------------------------

create trigger billed_time_stays before update of project_id, work_date, started_at, ended_at, minutes, charge_minutes, rate_cents, billable, note
on time_entries
when old.id in (select time_entry_id from billed_time) and (
  new.project_id, new.work_date, new.started_at, new.ended_at, new.minutes, new.charge_minutes, new.rate_cents, new.billable, new.note
) is not (
  old.project_id, old.work_date, old.started_at, old.ended_at, old.minutes, old.charge_minutes, old.rate_cents, old.billable, old.note
)
begin
  select raise(abort, 'This time is on an invoice, so it can''t change.');
end;
create trigger billed_time_is_kept before delete on time_entries
when old.id in (select time_entry_id from billed_time) begin
  select raise(abort, 'This time is on an invoice, so it can''t be deleted.');
end;

-- A draft follows its hours. Each of these reads the row as it is now, because the price of an hour is
-- worked out by other triggers of the same change.
create trigger draft_follows_time after update of project_id, work_date, minutes, charge_minutes, rate_cents, billable, note on time_entries
when exists (
  select 1 from invoice_lines l join invoices i on i.id = l.invoice_id where l.time_entry_id = new.id and i.issued_at is null
)
begin
  delete from invoice_lines where time_entry_id = new.id
    and invoice_id in (select id from invoices where issued_at is null)
    and not exists (
      select 1 from time_entries t join projects p on p.id = t.project_id join invoices i on i.client_id = p.client_id
      where t.id = new.id and i.id = invoice_lines.invoice_id and t.billable and t.minutes is not null
    );
  update invoice_lines set (heading, work_date, minutes, rate_cents, amount_cents, description) = (
    select p.name, t.work_date, t.charge_minutes, t.rate_cents, cast(round(t.charge_minutes * t.rate_cents / 60.0) as integer),
      case when invoice_lines.description = old.note then t.note else invoice_lines.description end
    from time_entries t join projects p on p.id = t.project_id where t.id = new.id
  )
  where time_entry_id = new.id and invoice_id in (select id from invoices where issued_at is null);
end;
create trigger draft_lets_time_go before delete on time_entries begin
  delete from invoice_lines where time_entry_id = old.id and invoice_id in (select id from invoices where issued_at is null);
end;
create trigger draft_follows_price after update of fixed_cents on projects
when new.fixed_cents is not old.fixed_cents begin
  delete from invoice_lines where new.fixed_cents is null and price_of = new.id
    and invoice_id in (select id from invoices where issued_at is null);
  update invoice_lines set amount_cents = new.fixed_cents where price_of = new.id and amount_cents = old.fixed_cents
    and invoice_id in (select id from invoices where issued_at is null);
end;
create trigger draft_follows_name after update of name on projects
when new.name <> old.name begin
  update invoice_lines set heading = new.name
  where (price_of = new.id or time_entry_id in (select id from time_entries where project_id = new.id))
    and invoice_id in (select id from invoices where issued_at is null);
end;
create trigger draft_lets_price_go before delete on projects begin
  select raise(abort, 'This project''s price is on an invoice, so it stays.')
  where old.id in (select project_id from billed_prices);
  delete from invoice_lines where price_of = old.id and invoice_id in (select id from invoices where issued_at is null);
end;

-- The same three rules as before, now leaving alone what is on an invoice.
drop trigger first_rate_of_all;
create trigger first_rate_of_all after update of rate_cents on business
when old.rate_cents is null and new.rate_cents > 0 begin
  update time_entries set rate_cents = (select rate_cents from project_terms t where t.project_id = time_entries.project_id)
  where rate_cents = 0 and id not in (select time_entry_id from billed_time);
end;
drop trigger first_rate_of_client;
create trigger first_rate_of_client after update of rate_cents on clients
when old.rate_cents is null and new.rate_cents > 0 begin
  update time_entries set rate_cents = (select rate_cents from project_terms t where t.project_id = time_entries.project_id)
  where rate_cents = 0 and project_id in (select id from projects where client_id = new.id)
    and id not in (select time_entry_id from billed_time);
end;
drop trigger first_rate_of_project;
create trigger first_rate_of_project after update of rate_cents on projects
when old.rate_cents is null and new.rate_cents > 0 begin
  update time_entries set rate_cents = new.rate_cents where rate_cents = 0 and project_id = new.id
    and id not in (select time_entry_id from billed_time);
end;

-- The tools ----------------------------------------------------------------------------------

-- A project folder on this computer. Its commits and Claude Code sessions go to its project.
create table folders (
  id text primary key not null,
  path text not null unique check (length(path) between 1 and 1000),
  name text not null check (length(trim(name)) between 1 and 160),
  -- Empty until the person says who it is for.
  project_id text references projects (id) on delete set null,
  -- The person's own, so nothing in it is ever suggested.
  not_for_a_client integer not null default 0 check (not_for_a_client in (0, 1)),
  read_at text,
  -- Why it couldn't be read last time.
  problem text not null default '',
  created_at text not null,
  constraint one_answer check (project_id is null or not_for_a_client = 0)
) strict;

-- The address is a secret: whoever has it can read the calendar.
create table calendars (
  id text primary key not null,
  name text not null check (length(trim(name)) between 1 and 160),
  address text not null unique check (address like 'https://%' and length(address) <= 2000),
  read_at text,
  problem text not null default '',
  created_at text not null
) strict;

-- Where something was seen, so it goes when the folder or the calendar does.
alter table activity add column folder_id text references folders (id) on delete cascade;
alter table activity add column calendar_id text references calendars (id) on delete cascade;
create index activity_folder on activity (folder_id) where folder_id is not null;
