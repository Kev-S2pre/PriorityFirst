-- PriorityFirst: READ-ONLY security audit. Changes nothing. Paste into the Supabase SQL Editor
-- and run each block; every block should match the "expected" note above it.

-- 1. Expected: rls_enabled = true for profiles, tasks, user_settings
select c.relname as table_name, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r';

-- 2. Expected: every policy's qual/with_check compares auth.uid() to id / user_id; roles = {public} or {authenticated}
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies where schemaname = 'public' order by tablename, policyname;

-- 3. Expected: NO rows for grantee 'anon'; 'authenticated' only select/insert/update (+delete on tasks, user_settings)
select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as privileges
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated', 'public')
group by table_name, grantee order by table_name, grantee;

-- 4. Expected: no tables in public without RLS (this should return zero rows)
select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- 5. Expected: handle_new_user has no execute grant for anon / authenticated / public
select p.proname, r.rolname as role, has_function_privilege(r.rolname, p.oid, 'execute') as can_execute
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
cross join (select rolname from pg_roles where rolname in ('anon', 'authenticated')) r
where n.nspname = 'public' and p.proname = 'handle_new_user';

-- 6. Expected: the constraints from migrations 20261030, 20261107, 20261108 and 20261201 are listed
select conrelid::regclass as table_name, conname, convalidated
from pg_constraint where connamespace = 'public'::regnamespace and contype = 'c' order by 1, 2;

-- 7. Expected: tasks_user_id_idx exists (keeps per-user task queries fast)
select indexname from pg_indexes where schemaname = 'public' and tablename = 'tasks';
