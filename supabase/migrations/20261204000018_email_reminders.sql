-- Step 25 (4 Dec 2026): payment reminders by email too.
--   * Reminder and late-payment messages (bell kinds 'remind' and 'late') are also emailed, once each.
--   * Members can turn reminder emails off in the app or with the link in every email.
--   * The free email plan allows 100 emails a day, so the app stops at 90 a day; the rest still arrive in
--     the app and on the phone. Every email is logged.
-- The database only decides and records; the app's server sends the email.

alter table public.profiles add column email_reminders boolean not null default true;

create table public.email_log (
  notice_id   uuid primary key references public.notices (id),
  user_id     uuid not null references public.profiles (id),
  kind        text not null,
  status      text not null check (status in ('claimed', 'sent', 'failed', 'skipped_quota', 'skipped_off')),
  provider_id text check (char_length(provider_id) <= 100),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.email_log (created_at);
alter table public.email_log enable row level security;
alter table public.email_log force row level security;
revoke all on public.email_log from anon, authenticated;

-- Server only: may this message be emailed? Claims it exactly once.
create function public.email_claim(p_notice uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.notices; pr public.profiles; addr text; today int;
begin
  select * into n from public.notices x where x.id = p_notice;
  if n.id is null or n.kind not in ('remind', 'late') or n.created_at < now() - interval '15 minutes' then
    return jsonb_build_object('send', false);
  end if;
  select * into pr from public.profiles x where x.id = n.user_id;
  select u.email into addr from auth.users u where u.id = n.user_id and u.email_confirmed_at is not null;
  if not pr.email_reminders or addr is null then
    insert into public.email_log (notice_id, user_id, kind, status) values (n.id, n.user_id, n.kind, 'skipped_off') on conflict do nothing;
    return jsonb_build_object('send', false);
  end if;
  select count(*) into today from public.email_log l
   where l.status in ('claimed', 'sent') and l.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  if today >= 90 then
    insert into public.email_log (notice_id, user_id, kind, status) values (n.id, n.user_id, n.kind, 'skipped_quota') on conflict do nothing;
    return jsonb_build_object('send', false, 'reason', 'quota');
  end if;
  insert into public.email_log (notice_id, user_id, kind, status) values (n.id, n.user_id, n.kind, 'claimed') on conflict do nothing;
  if not found then return jsonb_build_object('send', false); end if;
  return jsonb_build_object('send', true, 'to', addr, 'user', n.user_id, 'first_name', pr.first_name, 'kind', n.kind, 'body', n.body);
end $$;

create function public.email_done(p_notice uuid, p_ok boolean, p_provider_id text) returns void
language sql security definer set search_path = '' as $$
  update public.email_log l set status = case when p_ok then 'sent' else 'failed' end, provider_id = left(p_provider_id, 100), updated_at = now()
   where l.notice_id = p_notice and l.status = 'claimed';
$$;

-- Server only: the "stop these emails" link.
create function public.email_opt_out(p_user uuid) returns text
language sql security definer set search_path = '' as $$
  update public.profiles p set email_reminders = false where p.id = p_user returning 'off';
$$;

-- In the app (Me): turn reminder emails on or off.
create function public.set_email_reminders(p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin
  update public.profiles p set email_reminders = p_on where p.id = u;
  return p_on;
end $$;
create function public.my_email_reminders() returns boolean
language sql stable security definer set search_path = '' as $$
  select p.email_reminders from public.profiles p where p.id = auth.uid();
$$;

-- Hand reminder messages to the server for emailing (same pattern as phone notifications).
create function app.email_notice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('remind', 'late') and exists (select 1 from public.profiles p where p.id = new.user_id and p.email_reminders) then
    perform net.http_post(
      url := 'https://app.mychamaa.com/api/email/notice',
      body := jsonb_build_object('id', new.id),
      headers := '{"content-type": "application/json"}'::jsonb);
  end if;
  return new;
exception when others then
  return new;   -- an email problem must never stop the real work
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_net') then
    create trigger notices_email after insert on public.notices for each row execute function app.email_notice();
  end if;
end $$;

revoke all on function app.email_notice() from public, anon, authenticated;
revoke all on function public.email_claim(uuid), public.email_done(uuid, boolean, text), public.email_opt_out(uuid) from public, anon, authenticated;
grant execute on function public.email_claim(uuid), public.email_done(uuid, boolean, text), public.email_opt_out(uuid) to service_role;
revoke all on function public.set_email_reminders(boolean), public.my_email_reminders() from public, anon;
grant execute on function public.set_email_reminders(boolean), public.my_email_reminders() to authenticated;
