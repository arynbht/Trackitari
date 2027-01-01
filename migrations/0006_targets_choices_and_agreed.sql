-- A target for the week, estimates with tax, choices and ranges, and what was agreed on a yes.

-- The week -----------------------------------------------------------------------------------

-- How much the person wants to work, and to earn, in a week. Empty for no target.
alter table business add column target_minutes integer check (target_minutes between 1 and 10080);
alter table business add column target_cents integer check (target_cents > 0);

-- Every working day they said they were off. `business.day_off` only has the last one.
create table days_off (
  day text primary key not null check (day glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
) strict;
insert into days_off (day) select day_off from business where day_off is not null;
create trigger day_off_is_kept after update of day_off on business
when new.day_off is not null begin
  insert or ignore into days_off (day) values (new.day_off);
end;

-- Estimates: tax, choices and ranges -----------------------------------------------------------

-- Hundredths of a percent, as on an invoice.
alter table estimates add column tax_basis_points integer not null default 0
  check (tax_basis_points between 0 and 10000);
create trigger numbered_estimate_tax_stays before update of tax_basis_points on estimates
when old.issued_at is not null and new.tax_basis_points <> old.tax_basis_points begin
  select raise(abort, 'This estimate has its number, so it can''t change. Make a new version of it.');
end;

-- The client may take it or leave it, so it is in no total until they do.
alter table estimate_lines add column optional integer not null default 0 check (optional in (0, 1));
-- The high end of a range. What the line had before is the low end.
alter table estimate_lines add column to_minutes integer check (
  to_minutes is null or coalesce(to_minutes > minutes, 0)
);
alter table estimate_lines add column to_amount_cents integer check (
  case when minutes is null then to_minutes is null and coalesce(to_amount_cents > amount_cents, 1)
  when to_minutes is null then to_amount_cents is null
  else to_amount_cents is cast(round(to_minutes * rate_cents / 60.0) as integer) end
);

create trigger numbered_estimate_is_more_than_choices before update of issued_at on estimates
when old.issued_at is null and new.issued_at is not null
  and exists (select 1 from estimate_lines where estimate_id = old.id and optional)
  and (select coalesce(sum(amount_cents), 0) from estimate_lines where estimate_id = old.id and not optional) <= 0
begin
  select raise(abort, 'This estimate comes to nothing without its optional lines. Add a line that isn''t optional.');
end;

-- What was agreed ------------------------------------------------------------------------------

-- A row for every line that counts once the client said yes: all but the choices they left. In a range it
-- says where they ended up.
create table estimate_agreed (
  line_id text primary key not null references estimate_lines (id) on delete cascade,
  minutes integer check (minutes > 0),
  amount_cents integer not null check (amount_cents >= 0),
  -- Its project billed hours when fixed amounts still went on an invoice by hand, so it may be billed already.
  by_hand integer not null default 0 check (by_hand in (0, 1))
) strict;
insert into estimate_agreed (line_id, minutes, amount_cents, by_hand)
select l.id, l.minutes, l.amount_cents, p.id is not null
from estimate_lines l join estimates e on e.id = l.estimate_id
left join projects p on p.id = e.project_id and p.fixed_cents is null
where e.answer = 'accepted';

create trigger agreed_before_the_yes before insert on estimate_agreed
when not exists (
  select 1 from estimate_lines l join estimates e on e.id = l.estimate_id
  where l.id = new.line_id and e.issued_at is not null and e.answer is not 'accepted'
)
begin
  select raise(abort, 'What was agreed stays. Take back the yes to change it.');
end;
create trigger agreed_fits before insert on estimate_agreed
when not exists (
  select 1 from estimate_lines l where l.id = new.line_id and case
    when l.minutes is null then new.minutes is null
      and new.amount_cents between l.amount_cents and coalesce(l.to_amount_cents, l.amount_cents)
    else coalesce(new.minutes between l.minutes and coalesce(l.to_minutes, l.minutes), 0)
      and new.amount_cents = cast(round(new.minutes * l.rate_cents / 60.0) as integer)
  end
)
begin
  select raise(abort, 'What was agreed is not in the range on the estimate. Make a new version of it instead.');
end;
create trigger agreed_stays before update on estimate_agreed begin
  select raise(abort, 'What was agreed stays. Take back the yes to change it.');
end;
create trigger agreed_is_kept before delete on estimate_agreed
when exists (
  select 1 from estimate_lines l join estimates e on e.id = l.estimate_id
  where l.id = old.line_id and e.answer is 'accepted'
)
begin
  select raise(abort, 'What was agreed stays. Take back the yes to change it.');
end;
create trigger yes_to_something before update of answer on estimates
when new.answer is 'accepted' and old.answer is not 'accepted' and (
  exists (
    select 1 from estimate_lines l
    where l.estimate_id = old.id and not l.optional and l.id not in (select line_id from estimate_agreed)
  ) or (
    select coalesce(sum(a.amount_cents), 0) from estimate_agreed a join estimate_lines l on l.id = a.line_id
    where l.estimate_id = old.id
  ) <= 0
)
begin
  select raise(abort, 'Say what was agreed for every line first. It can''t come to nothing.');
end;
create trigger no_yes_nothing_agreed after update of answer on estimates
when new.answer is not 'accepted' begin
  delete from estimate_agreed where line_id in (select id from estimate_lines where estimate_id = new.id);
end;

-- Added up here and nowhere else, and never stored. Choices are only in what was agreed. What was agreed is
-- null until there is a yes.
create view estimate_totals as
with sums as (
  select e.id, e.tax_basis_points,
    coalesce(sum(l.minutes) filter (where not l.optional), 0) as minutes,
    coalesce(sum(coalesce(l.to_minutes, l.minutes)) filter (where not l.optional), 0) as to_minutes,
    coalesce(sum(l.amount_cents) filter (where not l.optional), 0) as net_cents,
    coalesce(sum(coalesce(l.to_amount_cents, l.amount_cents)) filter (where not l.optional), 0) as net_to_cents,
    case when count(a.line_id) then coalesce(sum(a.minutes), 0) end as agreed_minutes,
    sum(a.amount_cents) as agreed_net_cents
  from estimates e
  left join estimate_lines l on l.estimate_id = e.id
  left join estimate_agreed a on a.line_id = l.id and e.answer is 'accepted'
  group by e.id
), taxed as (
  select *, cast(round(net_cents * tax_basis_points / 10000.0) as integer) as tax_cents,
    cast(round(net_to_cents * tax_basis_points / 10000.0) as integer) as tax_to_cents,
    cast(round(agreed_net_cents * tax_basis_points / 10000.0) as integer) as agreed_tax_cents
  from sums
)
select id as estimate_id, minutes, to_minutes, net_cents, net_to_cents, tax_cents, tax_to_cents,
  net_cents + tax_cents as total_cents, net_to_cents + tax_to_cents as total_to_cents,
  agreed_minutes, agreed_net_cents, agreed_tax_cents, agreed_net_cents + agreed_tax_cents as agreed_total_cents
from taxed;

-- Fixed amounts beside hours -------------------------------------------------------------------

-- The line of an estimate that an invoice line bills. Empty for any other line.
alter table invoice_lines add column estimate_line_id text references estimate_lines (id) on delete set null;
create index invoice_lines_estimate on invoice_lines (estimate_line_id) where estimate_line_id is not null;

-- When a project bills its hours, the fixed amounts agreed with them are billed once each, beside the hours.
-- A project with a price has them in the price.
create view agreed_to_bill as
select l.id as line_id, e.project_id, e.client_id, p.name as project_name, e.answered_at, l.position, l.description,
  a.amount_cents
from estimate_agreed a
join estimate_lines l on l.id = a.line_id
join estimates e on e.id = l.estimate_id and e.answer = 'accepted'
join projects p on p.id = e.project_id and p.fixed_cents is null
join business b on b.currency = e.currency
where l.minutes is null and not a.by_hand and a.amount_cents > 0
and e.project_id not in (select project_id from billed_prices) and not exists (
  select 1 from invoice_lines x join invoices i on i.id = x.invoice_id
  where x.estimate_line_id = l.id and i.issued_at is not null and i.voided_at is null
);

create trigger agreed_billed_once before insert on invoice_lines
when new.estimate_line_id is not null and exists (
  select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
  where l.estimate_line_id = new.estimate_line_id and i.voided_at is null
)
begin
  select raise(abort, 'That line of the estimate is on an invoice already.');
end;
create trigger agreed_that_can_be_billed before insert on invoice_lines
when new.estimate_line_id is not null and not exists (
  select 1 from agreed_to_bill a join invoices i on i.client_id = a.client_id
  where a.line_id = new.estimate_line_id and i.id = new.invoice_id
)
begin
  select raise(abort, 'Only a fixed amount agreed with this client can go on their invoice.');
end;
create trigger line_keeps_its_estimate before update of estimate_line_id on invoice_lines
when new.estimate_line_id is not null and new.estimate_line_id is not old.estimate_line_id begin
  select raise(abort, 'A line bills one thing. Take it off and add another.');
end;
-- Off the draft with the project, or when the project gets a price, which has these amounts in it.
create trigger draft_lets_agreed_go after update of project_id on estimates
when old.project_id is not null and new.project_id is null begin
  delete from invoice_lines where estimate_line_id in (select id from estimate_lines where estimate_id = new.id)
    and invoice_id in (select id from invoices where issued_at is null);
end;
create trigger draft_lets_agreed_go_for_price after update of fixed_cents on projects
when old.fixed_cents is null and new.fixed_cents is not null begin
  delete from invoice_lines where estimate_line_id in (
    select l.id from estimate_lines l join estimates e on e.id = l.estimate_id where e.project_id = new.id
  ) and invoice_id in (select id from invoices where issued_at is null);
end;
create trigger draft_follows_name_of_agreed after update of name on projects
when new.name <> old.name begin
  update invoice_lines set heading = new.name where estimate_line_id in (
    select l.id from estimate_lines l join estimates e on e.id = l.estimate_id where e.project_id = new.id
  ) and invoice_id in (select id from invoices where issued_at is null);
end;

-- Discounts ------------------------------------------------------------------------------------

-- A draft is never below zero because of its discount, whatever took its lines away.
create trigger discount_fits_lines_left after delete on invoice_lines begin
  update invoices set discount_cents = max(0, (select subtotal_cents from invoice_totals where invoice_id = invoices.id))
  where id = old.invoice_id and issued_at is null and discount_cents > 0
    and discount_cents > (select subtotal_cents from invoice_totals where invoice_id = invoices.id);
end;
create trigger discount_fits_lines_changed after update of amount_cents on invoice_lines
when new.amount_cents < old.amount_cents begin
  update invoices set discount_cents = max(0, (select subtotal_cents from invoice_totals where invoice_id = invoices.id))
  where id = new.invoice_id and issued_at is null and discount_cents > 0
    and discount_cents > (select subtotal_cents from invoice_totals where invoice_id = invoices.id);
end;
create trigger discount_fits_lines_added after insert on invoice_lines
when new.amount_cents < 0 begin
  update invoices set discount_cents = max(0, (select subtotal_cents from invoice_totals where invoice_id = invoices.id))
  where id = new.invoice_id and issued_at is null and discount_cents > 0
    and discount_cents > (select subtotal_cents from invoice_totals where invoice_id = invoices.id);
end;
update invoices set discount_cents = max(0, (select subtotal_cents from invoice_totals where invoice_id = invoices.id))
where issued_at is null and discount_cents > 0
  and discount_cents > (select subtotal_cents from invoice_totals where invoice_id = invoices.id);
