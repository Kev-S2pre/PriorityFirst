-- PriorityFirst: enforce size and format limits in the database, not just in the browser.
-- Without these, a signed-in user could call the API directly and store oversized rows.
-- Additive and safe to run more than once. NOT VALID: existing rows are left untouched and
-- only new inserts/updates are checked (limits are deliberately a bit above the app's own).
-- Backup first (Supabase Dashboard > Database > Backups), then run in the SQL Editor.

alter table public.tasks drop constraint if exists tasks_text_limits;
alter table public.tasks add constraint tasks_text_limits check (
  char_length(title) <= 200
  and char_length(description) <= 1000
  and char_length(notes) <= 5000
  and char_length(category) <= 60
) not valid;

alter table public.profiles drop constraint if exists profiles_text_limits;
alter table public.profiles add constraint profiles_text_limits check (
  char_length(display_name) <= 100
  and char_length(other_description) <= 200
  and char_length(institution) <= 200
  and char_length(department) <= 150
) not valid;

-- Profile picture: empty, or a small image data URL (the app stores ~10-25 KB JPEGs)
alter table public.profiles drop constraint if exists profiles_avatar_valid;
alter table public.profiles add constraint profiles_avatar_valid check (
  avatar = ''
  or (char_length(avatar) <= 150000 and avatar ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')
) not valid;

notify pgrst, 'reload schema';
