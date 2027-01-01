---
name: backups-and-restore
description: Back up what a project can't rebuild, and prove that it comes back. Use on a card that adds or changes a database, file storage, a backup job, an export or a restore.
---

# Backups and restore

A backup is only worth what its last restore proved. Most lost data was "backed up": to the
same account, without the files, or in a format nobody had ever opened.

**Never from a card:** restore over live data, delete a backup, or change how long backups
are kept on a live account. Write the steps, and list them under "For the owner".

## 1. Know what there is to lose

Fill this in for the project before writing any job. One row for each place data lives:

| What | Where | Can it be rebuilt? | How much may be lost | How fast must it be back |
| --- | --- | --- | --- | --- |

- Look past the database: uploaded files, search indexes, queues, settings made by hand in
  a dashboard, sign-in accounts held by another service, and the keys that decrypt any of it.
- The last two columns are the owner's to answer. Propose a value and mark it as proposed.
- What can be rebuilt from code needs no backup. Say so in the table.

## 2. Rules

**Apart from the thing it protects**
- One copy is outside the account that holds the live data. A closed, hacked or unpaid
  account takes its own backups with it.
- The app's key can add a backup. It can't change or delete one.
- Point-in-time recovery from the host is the first line, not the only one.

**Whole**
- The database and the files it points to are taken close together. Say what happens to a
  row whose file is newer than the backup.
- Use the database's own dump or snapshot, not a loop over tables: a loop catches some rows
  before a change and some after.
- The dump carries what is needed to load it: schema, extensions, roles, and the version of
  the tool that made it.

**Private**
- Encrypted, with the key kept somewhere else. A lost key is a lost backup: say who holds it.
- A backup holds everything the live data holds, so the same people may read it, and no more.
- Backups run out. Deleting someone's data (`legal/privacy-in-code`) reaches the backups
  when they do, and a restore deletes that person again before anyone uses the copy.

**Noticed**
- The job reports success with a size and a row count. A backup far smaller than the last
  one counts as a failure.
- What raises the alarm is that **no** good backup has arrived in time. A job that never
  started can't report that it failed.

## 3. The restore

Write it as a script plus a short page, `docs/restore.md`, that someone tired can follow:

1. where the backups are, and who can open them;
2. how to load one into an **empty, separate** database, never over the live one;
3. the checks below, and what they should print;
4. how to point the app at the restored copy, and how to go back.

The script refuses to run against a database that already has rows in it.

## Prove it

Do this for real, on made-up data in a local or throwaway database. Paste the output.

- **It comes back:** fill a database with test rows, back it up, load the backup into an
  empty one, and compare the row count of every table and the contents of a few rows.
- **Damage is caught:** cut a backup file short and restore it. The script stops with an
  error, not with half the data.
- **It won't overwrite:** run the restore against the filled database. It refuses.
- **It can be read:** the newest backup opens with the tool version the project uses.
- **How long it took:** write the time down beside the target from the table.
- **Not checked here:** the live account, its schedule and its alert. Mark them `UNTESTED`,
  and ask the owner to run one restore from a real backup before launch and every three
  months after.
