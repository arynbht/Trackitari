-- Why Claude Code's sessions couldn't be read the last time, in a sentence. Folders and calendars have the same.
alter table business add column claude_code_problem text not null default '';
