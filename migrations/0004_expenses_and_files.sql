-- What the person spends, the drives they make, and the files they keep: receipts, and papers about a client.

-- What each mile or kilometer comes to, in tenths of a cent, because official rates have half cents.
alter table business add column distance_unit text not null default 'mi' check (distance_unit in ('mi', 'km'));
alter table business add column distance_rate integer check (distance_rate between 1 and 100000);

-- Expenses ---------------------------------------------------------------------------------

create table expenses (
  id text primary key not null,
  -- Empty for a cost of the person's own.
  client_id text references clients (id),
  project_id text references projects (id),
  spent_on text not null check (spent_on glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  description text not null check (length(trim(description)) between 1 and 500),
  -- One from the app's list. The list may grow, so it isn't repeated here.
  category text not null check (length(category) between 1 and 40),
  amount_cents integer not null default 0 check (amount_cents >= 0),
  -- A drive, in tenths of a mile or a kilometer, with the unit and the rate it was priced at.
  distance_tenths integer check (distance_tenths between 1 and 999999),
  distance_unit text check (distance_unit in ('mi', 'km')),
  distance_rate integer check (distance_rate between 1 and 100000),
  -- The client pays it back, with this much on top in hundredths of a percent.
  billable integer not null default 0 check (billable in (0, 1)),
  markup_basis_points integer not null default 0 check (markup_basis_points between 0 and 10000),
  created_at text not null,
  constraint a_project_has_a_client check (project_id is null or client_id is not null),
  constraint someone_pays_it_back check (billable = 0 or client_id is not null),
  constraint a_rate_has_a_drive check (
    (distance_rate is null) = (distance_unit is null) and (distance_rate is null or distance_tenths is not null)
  ),
  -- A drive can't say one thing and cost another.
  constraint drive_amount check (
    distance_rate is null or amount_cents = cast(round(distance_tenths * distance_rate / 100.0) as integer)
  ),
  -- Only a drive that is about to be priced, below, is at nothing.
  constraint comes_to_something check (amount_cents > 0 or (distance_tenths is not null and distance_rate is null))
) strict;
create index expenses_day on expenses (spent_on);
create index expenses_client on expenses (client_id) where client_id is not null;
create index expenses_project on expenses (project_id) where project_id is not null;

create trigger expense_of_same_client before insert on expenses
when new.project_id is not null
  and not exists (select 1 from projects p where p.id = new.project_id and p.client_id = new.client_id)
begin
  select raise(abort, 'That project belongs to another client.');
end;
create trigger expense_stays_with_same_client before update of client_id, project_id on expenses
when new.project_id is not null
  and not exists (select 1 from projects p where p.id = new.project_id and p.client_id = new.client_id)
begin
  select raise(abort, 'That project belongs to another client.');
end;

-- Priced when it is logged, whatever was sent, so a later change of the rate leaves it alone.
create trigger drive_priced_when_logged after insert on expenses
when new.distance_tenths is not null begin
  select raise(abort, 'Say what each mile or kilometer comes to first.')
  from business where distance_rate is null;
  select raise(abort, 'That drive comes to nothing. Check the distance and the rate.')
  from business where round(new.distance_tenths * distance_rate / 100.0) = 0;
  update expenses set (distance_unit, distance_rate, amount_cents) = (
    select b.distance_unit, b.distance_rate, cast(round(new.distance_tenths * b.distance_rate / 100.0) as integer) from business b
  ) where id = new.id;
end;
-- A drive whose price was taken off gets one again: the rate it had, or today's when it was no drive before.
create trigger drive_priced_when_changed after update of distance_tenths, distance_rate on expenses
when new.distance_tenths is not null and new.distance_rate is null begin
  select raise(abort, 'Say what each mile or kilometer comes to first.')
  from business where coalesce(old.distance_rate, distance_rate) is null;
  select raise(abort, 'That drive comes to nothing. Check the distance and the rate.')
  from business where round(new.distance_tenths * coalesce(old.distance_rate, distance_rate) / 100.0) = 0;
  update expenses set (distance_unit, distance_rate, amount_cents) = (
    select coalesce(old.distance_unit, b.distance_unit), coalesce(old.distance_rate, b.distance_rate),
      cast(round(new.distance_tenths * coalesce(old.distance_rate, b.distance_rate) / 100.0) as integer)
    from business b
  ) where id = new.id;
end;

-- What an expense says and charges on an invoice. Worked out here and nowhere else, and never stored.
create view expense_lines as
select e.id as expense_id, coalesce(p.name, 'Expenses') as heading,
  e.description || case
    when e.distance_tenths is null then ''
    else printf(', %g ', e.distance_tenths / 10.0) || case
      when e.distance_unit = 'km' then 'km' when e.distance_tenths = 10 then 'mile' else 'miles' end
  end as description,
  e.amount_cents + cast(round(e.amount_cents * e.markup_basis_points / 10000.0) as integer) as charge_cents
from expenses e left join projects p on p.id = e.project_id;

-- On an invoice ------------------------------------------------------------------------------

-- The expense a line bills, beside the hours or the price it could bill instead.
alter table invoice_lines add column expense_id text references expenses (id) on delete set null;
create index invoice_lines_expense on invoice_lines (expense_id) where expense_id is not null;

-- An expense counts as billed once its invoice is issued, and stops when it is voided.
create view billed_expenses as
select l.expense_id from invoice_lines l join invoices i on i.id = l.invoice_id
where l.expense_id is not null and i.issued_at is not null and i.voided_at is null;

create trigger expense_line_bills_one_thing before insert on invoice_lines
when new.expense_id is not null and (new.time_entry_id is not null or new.price_of is not null) begin
  select raise(abort, 'A line bills one thing. Take it off and add another.');
end;
-- An expense that is gone leaves its line behind, on an invoice that was canceled.
create trigger line_keeps_its_expense before update of expense_id on invoice_lines
when new.expense_id is not old.expense_id
  and not (new.expense_id is null and not exists (select 1 from expenses where id = old.expense_id))
begin
  select raise(abort, 'A line bills one thing. Take it off and add another.');
end;
create trigger expense_billed_once before insert on invoice_lines
when new.expense_id is not null and exists (
  select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
  where l.expense_id = new.expense_id and i.voided_at is null
)
begin
  select raise(abort, 'That expense is on an invoice already.');
end;
create trigger expense_that_can_be_billed before insert on invoice_lines
when new.expense_id is not null and not exists (
  select 1 from expenses e join invoices i on i.client_id = e.client_id
  where e.id = new.expense_id and i.id = new.invoice_id and e.billable
)
begin
  select raise(abort, 'Only an expense this client pays back can go on their invoice.');
end;

-- Its category is only for the person's own sums, so that one may still change.
create trigger billed_expense_stays before update of client_id, project_id, spent_on, description, amount_cents,
  distance_tenths, distance_unit, distance_rate, billable, markup_basis_points on expenses
when old.id in (select expense_id from billed_expenses) and (
  new.client_id, new.project_id, new.spent_on, new.description, new.amount_cents,
  new.distance_tenths, new.distance_unit, new.distance_rate, new.billable, new.markup_basis_points
) is not (
  old.client_id, old.project_id, old.spent_on, old.description, old.amount_cents,
  old.distance_tenths, old.distance_unit, old.distance_rate, old.billable, old.markup_basis_points
)
begin
  select raise(abort, 'This expense is on an invoice, so it can''t change.');
end;
create trigger billed_expense_is_kept before delete on expenses
when old.id in (select expense_id from billed_expenses) begin
  select raise(abort, 'This expense is on an invoice, so it can''t be deleted.');
end;

-- A draft follows its expenses, and keeps words and amounts the person typed over them. It reads the row as it
-- is now, because a drive is priced by another trigger of the same change.
create trigger draft_follows_expense after update of client_id, project_id, spent_on, description, amount_cents,
  distance_tenths, distance_unit, billable, markup_basis_points on expenses
when exists (
  select 1 from invoice_lines l join invoices i on i.id = l.invoice_id where l.expense_id = new.id and i.issued_at is null
)
begin
  delete from invoice_lines where expense_id = new.id
    and invoice_id in (select id from invoices where issued_at is null)
    and not exists (
      select 1 from expenses e join invoices i on i.client_id = e.client_id
      where e.id = new.id and i.id = invoice_lines.invoice_id and e.billable
    );
  update invoice_lines set (heading, work_date, description, amount_cents) = (
    select x.heading, e.spent_on,
      case when invoice_lines.description = old.description || case
        when old.distance_tenths is null then ''
        else printf(', %g ', old.distance_tenths / 10.0) || case
          when old.distance_unit = 'km' then 'km' when old.distance_tenths = 10 then 'mile' else 'miles' end
      end then x.description else invoice_lines.description end,
      case when invoice_lines.amount_cents
        = old.amount_cents + cast(round(old.amount_cents * old.markup_basis_points / 10000.0) as integer)
      then x.charge_cents else invoice_lines.amount_cents end
    from expenses e join expense_lines x on x.expense_id = e.id where e.id = new.id
  )
  where expense_id = new.id and invoice_id in (select id from invoices where issued_at is null);
end;
create trigger draft_lets_expense_go before delete on expenses begin
  delete from invoice_lines where expense_id = old.id and invoice_id in (select id from invoices where issued_at is null);
end;
create trigger draft_follows_name_of_expense after update of name on projects
when new.name <> old.name begin
  update invoice_lines set heading = new.name
  where expense_id in (select id from expenses where project_id = new.id)
    and invoice_id in (select id from invoices where issued_at is null);
end;

-- Files ------------------------------------------------------------------------------------

-- Kept in here and not beside it, so that every copy of the data has them too. A file is about a client, about
-- one of their projects, or the receipt of an expense.
create table files (
  id text primary key not null,
  client_id text references clients (id) on delete cascade,
  project_id text references projects (id) on delete cascade,
  expense_id text references expenses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  content blob not null check (length(content) between 1 and 10485760),
  created_at text not null,
  constraint about_one_thing check ((client_id is null) <> (expense_id is null)),
  constraint a_project_has_a_client check (project_id is null or client_id is not null)
) strict;
create index files_client on files (client_id, created_at) where client_id is not null;
create unique index one_receipt on files (expense_id) where expense_id is not null;

create trigger file_of_same_client before insert on files
when new.project_id is not null
  and not exists (select 1 from projects p where p.id = new.project_id and p.client_id = new.client_id)
begin
  select raise(abort, 'That project belongs to another client.');
end;
-- Every copy of the data holds every file, so there is an end to it.
create trigger room_for_file before insert on files
when (select coalesce(sum(length(content)), 0) from files) + length(new.content) > 524288000 begin
  select raise(abort, 'Your files have reached 500 MB, which is the most. Save some somewhere else and delete them here first.');
end;
create trigger file_stays before update on files begin
  select raise(abort, 'Delete this file and add the new one.');
end;
