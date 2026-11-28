-- MyChamaa identity checks (Didit).
-- The provider keeps the documents and selfies; we keep only the session id and the result.
-- Only the server (service_role) can start a check or record a result. Members can only read their own row.


alter table public.kyc_records
  add column if not exists session_id      text unique,
  add column if not exists provider_status text,
  add column if not exists last_event_at   timestamptz;

-- Every provider event is applied once (unique event_id).
create table app.kyc_events (
  event_id    text primary key,
  session_id  text not null,
  status      text not null,
  event_at    timestamptz not null,
  outcome     text not null,
  received_at timestamptz not null default now()
);
alter table app.kyc_events enable row level security;
alter table app.kyc_events force row level security;
revoke all on app.kyc_events from public, anon, authenticated;

-- Provider status text -> our status. Unknown values change nothing.
create or replace function app.kyc_map_status(p text)
returns public.kyc_status language sql immutable set search_path = '' as $$
  select case p
    when 'Approved'    then 'verified'::public.kyc_status
    when 'Declined'    then 'rejected'::public.kyc_status
    when 'In Review'   then 'in_review'::public.kyc_status
    when 'Not Started' then 'pending'::public.kyc_status
    when 'In Progress' then 'pending'::public.kyc_status
    when 'Resubmitted' then 'pending'::public.kyc_status
    when 'Abandoned'   then 'none'::public.kyc_status
    when 'Expired'     then 'none'::public.kyc_status
    when 'Kyc Expired' then 'none'::public.kyc_status
    else null end
$$;

-- Server: remember the session that belongs to this member. A verified member cannot be reset.
create or replace function public.kyc_record_session(p_user uuid, p_session text)
returns text language plpgsql security invoker set search_path = '' as $$
declare cur public.kyc_status;
begin
  if p_session is null or char_length(p_session) not between 8 and 100 then
    raise exception 'bad session id';
  end if;
  select status into cur from public.kyc_records where user_id = p_user for update;
  if not found then return 'no_member'; end if;
  if cur = 'verified' then return 'already_verified'; end if;
  update public.kyc_records
     set session_id = p_session,
         status = case when cur = 'in_review' then cur else 'pending' end,
         provider_status = coalesce(provider_status, 'Not Started'),
         updated_at = now()
   where user_id = p_user;
  return 'ok';
end $$;

-- Server: apply one provider event. Returns what happened, for logs and tests.
create or replace function public.kyc_apply_event(
  p_event_id text, p_session text, p_vendor_data text, p_status text, p_event_at timestamptz)
returns text language plpgsql security invoker set search_path = '' as $$
declare rec public.kyc_records; mapped public.kyc_status; uid uuid;
begin
  if p_event_id is null or p_session is null or p_status is null or p_event_at is null then
    return 'bad_event';
  end if;
  begin uid := p_vendor_data::uuid; exception when others then return 'unknown_session'; end;

  -- the session must already belong to this member; an unknown session creates nothing
  select * into rec from public.kyc_records where user_id = uid and session_id = p_session for update;
  if not found then return 'unknown_session'; end if;

  insert into app.kyc_events (event_id, session_id, status, event_at, outcome)
  values (p_event_id, p_session, p_status, p_event_at, 'pending')
  on conflict (event_id) do nothing;
  if not found then return 'duplicate'; end if;

  mapped := app.kyc_map_status(p_status);
  if rec.last_event_at is not null and p_event_at < rec.last_event_at then
    update app.kyc_events set outcome = 'stale' where event_id = p_event_id;
    return 'stale';
  end if;
  if mapped is null then
    update app.kyc_events set outcome = 'ignored' where event_id = p_event_id;
    return 'ignored';
  end if;
  -- once verified, only a later Declined or review from the provider can change it
  if rec.status = 'verified' and mapped in ('pending', 'none') then
    update app.kyc_events set outcome = 'kept_verified' where event_id = p_event_id;
    return 'kept_verified';
  end if;

  update public.kyc_records
     set status = mapped, provider_status = p_status, last_event_at = p_event_at,
         provider_ref = p_session, updated_at = now()
   where user_id = uid;
  update app.kyc_events set outcome = 'applied' where event_id = p_event_id;
  return 'applied';
end $$;

-- Only the server key may call these.
revoke all on function public.kyc_record_session(uuid, text) from public, anon, authenticated;
revoke all on function public.kyc_apply_event(text, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function app.kyc_map_status(text) from public, anon, authenticated;
grant usage on schema app to service_role;
grant execute on function public.kyc_record_session(uuid, text) to service_role;
grant execute on function public.kyc_apply_event(text, text, text, text, timestamptz) to service_role;
grant execute on function app.kyc_map_status(text) to service_role;
grant select, insert, update on app.kyc_events to service_role;
grant select, update on public.kyc_records to service_role;
