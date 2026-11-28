-- Pin search_path on internal helpers so they can't be tricked by lookalike objects.
alter function app.alerts_resolve_only() set search_path = '';
alter function app.guard_payout_state() set search_path = '';
alter function app.guard_contribution() set search_path = '';
alter function app.set_actor(uuid, text) set search_path = '';
alter function app.no_self_approval() set search_path = '';
alter function app.account(uuid, public.account_kind, uuid) set search_path = '';
alter function app.post(uuid, text, text, uuid, uuid, bigint, text, uuid, uuid, uuid) set search_path = '';
alter function app.forbid_change() set search_path = '';
alter function app.check_entry_balanced() set search_path = '';
alter function app.reverse(uuid, uuid, text) set search_path = '';
alter function app.require_user() set search_path = '';
alter function app.pool_available(uuid) set search_path = '';
alter function app.authorise(uuid, uuid) set search_path = '';

-- Supabase's auto-RLS helper (created by the dashboard option) is not for API callers.
do $$
begin
  if exists (select 1 from pg_proc where proname = 'rls_auto_enable' and pronamespace = 'public'::regnamespace) then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
