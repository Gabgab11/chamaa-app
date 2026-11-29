-- Least privilege for the browser roles (security audit, 29 Nov 2026).
-- Browsers (anon / authenticated) only ever need what RLS policies and the RPC functions allow.

-- 1. They never need to empty tables, add triggers or reference columns.
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;

-- 2. account_balances is an internal report; only the money functions (running as owner) read it.
revoke all on public.account_balances from anon, authenticated;

-- 3. Anything created later starts closed. Each migration must grant browser access on purpose
--    (and add RLS policies) for a table or function the app should reach.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;
