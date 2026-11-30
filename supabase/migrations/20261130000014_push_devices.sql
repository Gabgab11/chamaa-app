-- Phone notifications for the real app (30 Nov 2026).
-- Each member can turn them on for their phones. When a bell message is created for them, the database
-- asks the app's server to send a notification. The notification itself says only what kind of update it
-- is ("Payment update"); amounts and names stay inside the app, so nothing private shows on a locked screen.
-- The server call carries only the message id; the server checks it with its own key, and each message
-- is sent at most once, so a stranger calling it can't send anything new.

do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'pg_net not available here (local tests): notifications are skipped';
end $$;

alter table public.notices add column pushed_at timestamptz;

create table public.push_devices (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  endpoint     text not null unique check (
                 char_length(endpoint) between 20 and 1000
                 and endpoint ~ '^https://(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/'),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
create index on public.push_devices (user_id);
alter table public.push_devices enable row level security;
alter table public.push_devices force row level security;
create policy own_devices on public.push_devices for select to authenticated using (user_id = auth.uid());
revoke all on public.push_devices from anon, authenticated;
grant select on public.push_devices to authenticated;

-- Turn notifications on for this phone. If someone else signed in on this phone before, it moves to the new person.
create function public.register_push_device(p_endpoint text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); e text := trim(coalesce(p_endpoint, ''));
begin
  if char_length(e) not between 20 and 1000
     or e !~ '^https://(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/' then
    return 'bad_endpoint';
  end if;
  insert into public.push_devices (user_id, endpoint) values (u, e)
    on conflict (endpoint) do update set user_id = excluded.user_id, last_used_at = now();
  -- keep the 10 most recent phones per person
  delete from public.push_devices d where d.user_id = u and d.id not in
    (select x.id from public.push_devices x where x.user_id = u order by x.last_used_at desc limit 10);
  return 'on';
end $$;

create function public.remove_push_device(p_endpoint text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin
  delete from public.push_devices d where d.endpoint = p_endpoint and d.user_id = u;
  return 'off';
end $$;

-- ---------- for the app's server only (secret key) ----------
-- Claim one new message for sending: only once, only while fresh. Returns where to send it.
create function public.push_claim(p_notice uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n record;
begin
  update public.notices x set pushed_at = now()
   where x.id = p_notice and x.pushed_at is null and x.created_at > now() - interval '15 minutes'
   returning x.user_id, x.kind into n;
  if n.user_id is null then return jsonb_build_object('send', false); end if;
  return jsonb_build_object('send', true, 'kind', n.kind,
    'endpoints', coalesce((select jsonb_agg(d.endpoint) from public.push_devices d where d.user_id = n.user_id), '[]'::jsonb));
end $$;

-- What a phone's notification should say: the newest message kind for that phone's owner, and how many are unread.
create function public.push_latest(p_endpoint text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('kind', n.kind,
             'unread', (select count(*) from public.notices y where y.user_id = d.user_id and y.read_at is null))
      from public.push_devices d
      join public.notices n on n.user_id = d.user_id and n.created_at > now() - interval '1 day'
     where d.endpoint = p_endpoint
     order by n.created_at desc limit 1), '{}'::jsonb);
$$;

-- The push service said this phone is gone (app removed or notifications turned off).
create function public.push_forget(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_devices d where d.endpoint = p_endpoint;
$$;

-- ---------- send when a bell message is created ----------
create function app.push_notice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.push_devices d where d.user_id = new.user_id) then
    perform net.http_post(
      url := 'https://app.mychamaa.com/api/push/notice',
      body := jsonb_build_object('id', new.id),
      headers := '{"content-type": "application/json"}'::jsonb);
  end if;
  return new;
exception when others then
  return new;   -- a notification problem must never stop the real work
end $$;
create trigger notices_push after insert on public.notices for each row execute function app.push_notice();

revoke all on function app.push_notice() from public, anon, authenticated;
revoke all on function public.register_push_device(text), public.remove_push_device(text) from public, anon;
grant execute on function public.register_push_device(text), public.remove_push_device(text) to authenticated;
revoke all on function public.push_claim(uuid), public.push_latest(text), public.push_forget(text) from public, anon, authenticated;
grant execute on function public.push_claim(uuid), public.push_latest(text), public.push_forget(text) to service_role;
