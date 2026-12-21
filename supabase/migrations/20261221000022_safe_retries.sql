-- Safe retries (21 Dec). On a weak connection the server can save something while its reply never reaches the
-- phone; the person taps again and it was saved twice. The app now sends a key with each of these actions,
-- and the same key only ever does the work once: a retry gets the first answer back.

create table app.request_keys (
  user_id    uuid not null references auth.users (id) on delete cascade,
  key        text not null,
  fn         text not null,
  result     jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table app.request_keys enable row level security;
revoke all on app.request_keys from public, anon, authenticated;

create function public.once(p_key text, p_fn text, p_args jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); a jsonb := coalesce(p_args, '{}'::jsonb); r jsonb; k app.request_keys; good boolean;
begin
  if p_key is null or p_key !~ '^[A-Za-z0-9-]{8,80}$' then raise exception 'bad_key' using errcode = 'P0001'; end if;
  delete from app.request_keys x where x.user_id = u and x.created_at < now() - interval '7 days';

  -- A second request with the same key waits here until the first one has finished.
  insert into app.request_keys (user_id, key, fn) values (u, p_key, p_fn) on conflict do nothing;
  if not found then
    select * into k from app.request_keys x where x.user_id = u and x.key = p_key;
    if k.fn is distinct from p_fn or k.result is null then raise exception 'bad_key' using errcode = 'P0001'; end if;
    return k.result;
  end if;

  -- Only these actions; each does its own permission checks as the signed-in person.
  case p_fn
    when 'create_chama' then
      r := to_jsonb(public.create_chama(a ->> 'p_name', (a ->> 'p_country')::char(2), (a ->> 'p_currency')::char(3), (a ->> 'p_contribution_minor')::bigint,
             (a ->> 'p_frequency')::public.frequency, (a ->> 'p_first_due')::timestamptz,
             coalesce(a ->> 'p_approval', 'auto')::public.approval_policy, coalesce((a ->> 'p_penalty_minor')::bigint, 0)));
      good := r is not null;
    when 'create_goal' then
      r := to_jsonb(public.create_goal(a ->> 'p_name', (a ->> 'p_currency')::char(3), (a ->> 'p_target_minor')::bigint, (a ->> 'p_date')::date));
      good := r = '"created"'::jsonb;
    when 'create_chama_goal' then
      r := to_jsonb(public.create_chama_goal((a ->> 'p_chama')::uuid, a ->> 'p_name', (a ->> 'p_target_minor')::bigint, (a ->> 'p_date')::date));
      good := r = '"created"'::jsonb;
    when 'add_to_goal' then
      r := to_jsonb(public.add_to_goal((a ->> 'p_goal')::uuid, (a ->> 'p_amount_minor')::bigint, a ->> 'p_note'));
      good := r = '"added"'::jsonb;
    when 'raise_dispute' then
      r := to_jsonb(public.raise_dispute((a ->> 'p_chama')::uuid, (a ->> 'p_contribution')::uuid, (a ->> 'p_payout')::uuid, a ->> 'p_reason'));
      good := r is not null;
    when 'submit_support_request' then
      r := public.submit_support_request(a ->> 'p_category', a ->> 'p_message', (a ->> 'p_chama')::uuid, a ->> 'p_reference');
      good := (r ->> 'ok')::boolean;
    else raise exception 'bad_function' using errcode = 'P0001';
  end case;

  -- Remember successes only, so a rejected form can be corrected and sent again.
  if coalesce(good, false) then update app.request_keys x set result = r where x.user_id = u and x.key = p_key;
  else delete from app.request_keys x where x.user_id = u and x.key = p_key; end if;
  return r;
end $$;
revoke all on function public.once(text, text, jsonb) from public, anon;
grant execute on function public.once(text, text, jsonb) to authenticated;
