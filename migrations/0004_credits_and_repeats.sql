-- The rest of getting paid: credits, money given back, how money came, what a number looks like on paper,
-- bills that repeat, and reminders.

-- Settings ---------------------------------------------------------------------------------

-- What is printed before an invoice's number, and how many digits the number is filled up to with zeros.
alter table business add column invoice_prefix text not null default ''
  check (length(invoice_prefix) <= 16 and invoice_prefix not glob '*[^A-Za-z0-9 ./_#-]*');
alter table business add column invoice_digits integer not null default 0 check (invoice_digits between 0 and 9);
-- Which reminders the person wants to see.
alter table business add column remind_invoices integer not null default 1 check (remind_invoices in (0, 1));
alter table business add column remind_month_end integer not null default 1 check (remind_month_end in (0, 1));
alter table business add column remind_no_time integer not null default 1 check (remind_no_time in (0, 1));
-- The days of the week they work: Monday is 1 and Sunday is 7.
alter table business add column work_days text not null default '12345'
  check (length(work_days) <= 7 and work_days not glob '*[^1-7]*');
-- The last day with no time that they said was a day off.
alter table business add column day_off text check (day_off glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');

-- How the money came. Until now the app only knew of bank transfers.
alter table payments add column method text not null default 'bank' check (method in ('bank', 'cash', 'check', 'other'));

-- The number as it is printed, kept from the moment it is given.
alter table invoices add column printed_number text;
update invoices set printed_number = cast(number as text) where number is not null;
create unique index invoices_printed on invoices (printed_number);

-- Credits and money given back ---------------------------------------------------------------

-- Takes money off an invoice that was sent. It has a number of its own, from the same run as invoices, and
-- is final at once. Who it is from and to, and its currency, are its invoice's, which never change.
create table credits (
  id text primary key not null,
  invoice_id text not null references invoices (id),
  number integer not null unique check (number > 0),
  printed_number text unique,
  issue_date text not null check (issue_date glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  net_cents integer not null check (net_cents > 0),
  -- Its share of the invoice's tax.
  tax_cents integer not null check (tax_cents >= 0),
  -- The client reads it on the credit.
  reason text not null check (length(trim(reason)) between 1 and 2000),
  emailed_at text,
  voided_at text,
  created_at text not null
) strict;
create index credits_invoice on credits (invoice_id);

-- Money the person sent back to a client who had paid more than they owe, which only a credit brings about.
create table given_back (
  id text primary key not null,
  invoice_id text not null references invoices (id),
  amount_cents integer not null check (amount_cents > 0),
  given_on text not null check (given_on glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  method text not null default 'bank' check (method in ('bank', 'cash', 'check', 'other')),
  note text not null default '' check (length(note) <= 500),
  created_at text not null
) strict;
create index given_back_invoice on given_back (invoice_id);

-- The same columns as before, and two more. What is paid is what came in less what was given back.
drop view invoice_totals;
create view invoice_totals as
with sums as (
  select i.id, i.discount_cents, i.tax_basis_points,
    coalesce((select sum(amount_cents) from invoice_lines l where l.invoice_id = i.id), 0) as subtotal_cents,
    coalesce((select sum(amount_cents) from payments p where p.invoice_id = i.id), 0) as came_cents,
    coalesce((select sum(amount_cents) from given_back g where g.invoice_id = i.id), 0) as given_back_cents,
    coalesce((select sum(net_cents + tax_cents) from credits c where c.invoice_id = i.id and c.voided_at is null), 0)
      as credited_cents
  from invoices i
), taxed as (
  select *, cast(round((subtotal_cents - discount_cents) * tax_basis_points / 10000.0) as integer) as tax_cents from sums
)
select id as invoice_id, subtotal_cents, tax_cents, subtotal_cents - discount_cents + tax_cents as total_cents,
  came_cents - given_back_cents as paid_cents,
  subtotal_cents - discount_cents + tax_cents - credited_cents - came_cents + given_back_cents as balance_cents,
  credited_cents, given_back_cents
from taxed;

-- Numbers ------------------------------------------------------------------------------------

-- Invoices and credits share one run of numbers.
create view numbers_used as
select id, number, printed_number from invoices where number is not null
union all select id, number, printed_number from credits;

create trigger invoice_number_is_free before update of number on invoices
when new.number is not old.number and exists (select 1 from credits where number = new.number) begin
  select raise(abort, 'That number is used already. Set a higher next invoice number in Settings.');
end;
create trigger credit_number_is_free before insert on credits
when exists (select 1 from invoices where number = new.number) begin
  select raise(abort, 'That number is used already. Set a higher next invoice number in Settings.');
end;

-- Written out when the number is given, whatever was sent, so a later change in Settings leaves it alone.
create trigger invoice_number_printed after update of issued_at on invoices
when old.issued_at is null and new.issued_at is not null begin
  update invoices set printed_number = (
    select invoice_prefix || substr('000000000', 1, max(0, invoice_digits - length(new.number))) || new.number from business
  ) where id = new.id;
  select raise(abort, 'That number is used already. Change the next number or what goes before it in Settings.')
  from credits c join invoices i on i.printed_number = c.printed_number where i.id = new.id;
end;
create trigger credit_number_printed after insert on credits begin
  update credits set printed_number = (
    select invoice_prefix || substr('000000000', 1, max(0, invoice_digits - length(new.number))) || new.number from business
  ) where id = new.id;
  select raise(abort, 'That number is used already. Change the next number or what goes before it in Settings.')
  from invoices i join credits c on i.printed_number = c.printed_number where c.id = new.id;
end;
create trigger draft_has_no_printed_number before update of printed_number on invoices
when new.issued_at is null and new.printed_number is not null begin
  select raise(abort, 'A draft has no number yet.');
end;
create trigger draft_starts_without_printed_number before insert on invoices
when new.printed_number is not null begin
  select raise(abort, 'A draft has no number yet.');
end;
create trigger printed_number_stays before update of printed_number on invoices
when old.printed_number is not null and new.printed_number is not old.printed_number begin
  select raise(abort, 'This invoice has its number, so it can''t change. Cancel it and make a new one.');
end;

-- What a credit may do -----------------------------------------------------------------------

-- Never more than is left of what it credits, with its own share of the tax. The one that takes the last of
-- it takes the last of the tax too, so an invoice credited in full doesn't go on owing a cent.
create trigger credit_fits before insert on credits
when new.voided_at is not null or not exists (
  select 1 from (
    select i.tax_basis_points,
      t.subtotal_cents - i.discount_cents
        - coalesce((select sum(net_cents) from credits c where c.invoice_id = i.id and c.voided_at is null), 0) as net_left,
      t.tax_cents
        - coalesce((select sum(tax_cents) from credits c where c.invoice_id = i.id and c.voided_at is null), 0) as tax_left
    from invoices i join invoice_totals t on t.invoice_id = i.id
    where i.id = new.invoice_id and i.issued_at is not null and i.voided_at is null
  )
  where new.net_cents <= net_left and new.tax_cents = case
    when new.net_cents = net_left then tax_left
    else min(cast(round(new.net_cents * tax_basis_points / 10000.0) as integer), tax_left)
  end
)
begin
  select raise(abort, 'That is more than is left to credit on this invoice.');
end;
create trigger credit_stays before update on credits
when (new.id, new.invoice_id, new.number, new.issue_date, new.net_cents, new.tax_cents, new.reason, new.created_at)
  is not (old.id, old.invoice_id, old.number, old.issue_date, old.net_cents, old.tax_cents, old.reason, old.created_at)
  or (old.printed_number is not null and new.printed_number is not old.printed_number)
begin
  select raise(abort, 'This credit has its number, so it can''t change. Cancel it and make a new one.');
end;
create trigger credit_is_kept before delete on credits begin
  select raise(abort, 'This credit has its number, so it stays. Cancel it instead.');
end;
create trigger credit_void_is_for_good before update of voided_at on credits
when old.voided_at is not null and new.voided_at is not old.voided_at begin
  select raise(abort, 'This credit was canceled for good. Make a new one.');
end;
create trigger void_only_uncredited before update of voided_at on invoices
when old.voided_at is null and new.voided_at is not null
  and exists (select 1 from credits where invoice_id = old.id and voided_at is null)
begin
  select raise(abort, 'This invoice has a credit on it. Cancel the credit before you cancel the invoice.');
end;

-- What was given back is never more than was paid over what is owed, in whatever order things are undone.
create trigger given_back_fits before insert on given_back
when not exists (
  select 1 from invoices i join invoice_totals t on t.invoice_id = i.id
  where i.id = new.invoice_id and i.issued_at is not null and i.voided_at is null and t.balance_cents + new.amount_cents <= 0
)
begin
  select raise(abort, 'That is more than this client paid over what they owe.');
end;
create trigger given_back_stays before update on given_back begin
  select raise(abort, 'Take this off and add it again.');
end;
create trigger credit_given_back_on before update of voided_at on credits
when old.voided_at is null and new.voided_at is not null and exists (
  select 1 from invoice_totals t where t.invoice_id = old.invoice_id and t.given_back_cents > 0
    and t.balance_cents + old.net_cents + old.tax_cents > 0
)
begin
  select raise(abort, 'Money was given back for this credit. Take that off before you cancel it.');
end;
create trigger payment_given_back before delete on payments
when exists (
  select 1 from invoice_totals t where t.invoice_id = old.invoice_id and t.given_back_cents > 0
    and t.balance_cents + old.amount_cents > 0
)
begin
  select raise(abort, 'Some of this payment was given back. Take that off before you take off the payment.');
end;

-- Bills that repeat --------------------------------------------------------------------------

-- Each time it is due it goes on the client's draft. It never sends anything or gives a number.
create table repeating_bills (
  id text primary key not null,
  client_id text not null references clients (id) on delete cascade,
  every text not null check (every in ('week', 'month', 'quarter', 'year')),
  next_on text not null check (next_on glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  -- The last day a bill may fall on, for one that was agreed until then.
  ends_on text check (ends_on glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  -- Whether the client's hours to bill go on it too.
  with_hours integer not null default 0 check (with_hours in (0, 1)),
  paused_at text,
  created_at text not null,
  constraint a_day_every_month_has check (every = 'week' or cast(substr(next_on, 9) as integer) <= 28)
) strict;
create index repeating_bills_client on repeating_bills (client_id);

create table repeating_lines (
  id text primary key not null,
  bill_id text not null references repeating_bills (id) on delete cascade,
  position integer not null,
  description text not null check (length(trim(description)) between 1 and 500),
  amount_cents integer not null check (amount_cents > 0)
) strict;
create index repeating_lines_bill on repeating_lines (bill_id, position);

-- Every time a bill came due, once. It stays when the draft is deleted, so that time isn't billed again.
create table repeating_runs (
  id text primary key not null,
  -- Empty once the bill was ended. What it put on an invoice can still be canceled and billed again.
  bill_id text references repeating_bills (id) on delete set null,
  due_on text not null check (due_on glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  -- The draft it went on. Empty when there was nothing to bill, or the draft is gone.
  invoice_id text references invoices (id) on delete set null,
  created_at text not null,
  unique (bill_id, due_on)
) strict;
create index repeating_runs_invoice on repeating_runs (invoice_id) where invoice_id is not null;

-- The time a bill was due that a line is for. Empty for any other line.
alter table invoice_lines add column repeating_run_id text references repeating_runs (id) on delete set null;
create index invoice_lines_run on invoice_lines (repeating_run_id) where repeating_run_id is not null;

-- What a canceled invoice let go of. On its next draft it counts as that draft's, so it comes back once.
create view repeats_to_bill as
select r.id as run_id, r.due_on, i.client_id, l.position, l.description, l.amount_cents
from repeating_runs r
join invoices i on i.id = r.invoice_id and i.voided_at is not null
join invoice_lines l on l.invoice_id = i.id and l.repeating_run_id = r.id;

create trigger repeat_billed_once before insert on invoice_lines
when new.repeating_run_id is not null and exists (
  select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
  where l.repeating_run_id = new.repeating_run_id and l.invoice_id <> new.invoice_id and i.voided_at is null
)
begin
  select raise(abort, 'That repeating bill is on an invoice already.');
end;
create trigger line_keeps_its_repeat before update of repeating_run_id on invoice_lines
when new.repeating_run_id is not null and new.repeating_run_id is not old.repeating_run_id begin
  select raise(abort, 'A line bills one thing. Take it off and add another.');
end;
create trigger repeat_goes_with_its_line after insert on invoice_lines
when new.repeating_run_id is not null begin
  update repeating_runs set invoice_id = new.invoice_id where id = new.repeating_run_id;
end;

-- Reminders ----------------------------------------------------------------------------------

-- Each reminder the person opened in their own mail program. Only they know whether it was sent.
create table reminders (
  id text primary key not null,
  invoice_id text not null references invoices (id),
  kind text not null check (kind in ('soon', 'first', 'second', 'last')),
  written_at text not null
) strict;
create index reminders_invoice on reminders (invoice_id, written_at);
create trigger reminder_of_an_invoice before insert on reminders
when not exists (select 1 from invoices where id = new.invoice_id and issued_at is not null and voided_at is null) begin
  select raise(abort, 'Only an invoice that was sent can have a reminder.');
end;
