-- Keep ID checks affordable (23 Dec). Each finished check costs money, also when it is declined, so:
--  * a check can start only once someone is an active member of an open chama, and
--  * after 3 declined checks the member has to contact support, who can allow more tries.

create table app.kyc_sessions (
  session_id text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index kyc_sessions_user on app.kyc_sessions (user_id);
alter table app.kyc_sessions enable row level security;
revoke all on app.kyc_sessions from public, anon, authenticated;
insert into app.kyc_sessions (session_id, user_id)
  select k.session_id, k.user_id from public.kyc_records k where k.session_id is not null on conflict do nothing;

alter table public.kyc_records add column if not exists tries_from timestamptz not null default '-infinity';

-- Remember every session that belongs to a member, whichever way it is recorded.
create function app.kyc_session_log() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.session_id is not null then
    insert into app.kyc_sessions (session_id, user_id) values (new.session_id, new.user_id) on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function app.kyc_session_log() from public, anon, authenticated;
create trigger kyc_session_log after insert or update of session_id on public.kyc_records for each row execute function app.kyc_session_log();

create function app.kyc_tries_left(p_user uuid) returns int
language sql stable security definer set search_path = '' as $$
  select greatest(0, 3 - count(distinct s.session_id))::int
    from public.kyc_records k join app.kyc_sessions s on s.user_id = k.user_id
    join app.kyc_events e on e.session_id = s.session_id and e.status = 'Declined' and e.outcome = 'applied'
   where k.user_id = p_user and e.received_at > k.tries_from;
$$;
create function app.kyc_gate(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.chama_members m join public.chamas c on c.id = m.chama_id
                      where m.user_id = p_user and m.state = 'active' and c.active) then 'join_first'
    when app.kyc_tries_left(p_user) = 0 then 'no_tries'
    else 'ok' end;
$$;
revoke all on function app.kyc_tries_left(uuid), app.kyc_gate(uuid) from public, anon, authenticated;

-- Server only: may this member start a check now?
create function public.kyc_can_start(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$ select app.kyc_gate(p_user) $$;
-- Server only, for support: give a member 3 new tries.
create function public.kyc_allow_again(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin update public.kyc_records set tries_from = clock_timestamp() where user_id = p_user; return found; end $$;
revoke all on function public.kyc_can_start(uuid), public.kyc_allow_again(uuid) from public, anon, authenticated;
grant execute on function public.kyc_can_start(uuid), public.kyc_allow_again(uuid) to service_role;

-- The signed-in member: what the Verify screen should offer.
create function public.my_kyc() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin return jsonb_build_object('gate', app.kyc_gate(u), 'left', app.kyc_tries_left(u)); end $$;
revoke all on function public.my_kyc() from public, anon;
grant execute on function public.my_kyc() to authenticated;
