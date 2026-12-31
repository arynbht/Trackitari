-- An automation that did something is taken off the list, not out of the record: deleting the row would
-- take its past runs with it, and "3 chores done this month" would change after the fact.
alter table public.automations
  add column removed_at timestamptz,
  add constraint a_removed_automation_is_off check (removed_at is null or not enabled);
