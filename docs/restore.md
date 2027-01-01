# Getting your data back when Trackitari can't open

Trackitari keeps everything in one file, and makes a copy of it every day. If the app opens, go to
Settings, then Copies of your data, and go back to a copy there. This page is for when it doesn't open.

Nothing here deletes anything. You move the file that won't open aside, and put a copy in its place.

## Before you start

1. Quit Trackitari. Look for it among the small icons by the clock, right-click it and choose Quit.
   Closing the window isn't enough.
2. Open Trackitari once more. If it says its data couldn't be opened, close the window and carry on here.

## Find your data

1. Press the Windows key and R together. A small window opens.
2. Type `%APPDATA%\tech.arynbht.trackitari` and press Enter.

You see a folder with these in it:

- `trackitari.db` is your data.
- `trackitari.db-wal` and `trackitari.db-shm` belong to it. They aren't always there.
- `backups` is a folder with your copies.

Windows may hide the ends of names, so `trackitari.db` may look like `trackitari`.

## Put a copy in its place

1. Make a new folder next to them and call it `not opening`.
2. Move `trackitari.db` into it, and `trackitari.db-wal` and `trackitari.db-shm` too if they are there. Move
   all of them: one left behind can spoil the copy.
3. Open `backups` and sort by date. The newest file is the one you most likely want.
4. Copy that file, go back one folder, and paste it there. Copy it, don't move it.
5. Rename what you pasted to `trackitari.db`.
6. Open Trackitari. It is as it was when that copy was made.

If that copy doesn't open either, do the same again with the next one.

## What the names of the copies mean

- `day` was made by itself, once a day.
- `asked` was made when you pressed the button.
- `update` was made just before a new version changed how the data is kept.
- `restore` was made just before you went back to another copy.

## If the whole computer is gone

This works if you had chosen a second place for your copies, such as a USB drive or a OneDrive folder.

1. Install Trackitari on the new computer, open it once, then quit it as above.
2. In your second place, open the folder `Trackitari`. Each computer has its own folder in it, with the
   computer's name. Copies from before that are in `Trackitari` itself.
3. Follow "Put a copy in its place" above, with the newest copy from there.

## Afterwards

- Look at the next invoice number in Settings. If you numbered an invoice after the copy was made, type the
  next number that isn't used yet. Going back inside the app does this for you. Doing it by hand doesn't.
- The same goes for estimates. Their next number can't be typed, so a number may come a second time.
- Time you logged after the copy was made isn't in it. Commits and meetings from the last 14 days are
  suggested again once the app has read your tools.
- If you see that the copy was made by a newer Trackitari, install the newest version and open it again.
- Keep the folder `not opening` until you are sure you have everything.
