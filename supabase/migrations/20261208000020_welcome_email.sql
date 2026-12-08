-- Welcome email (8 Dec 2026): when someone confirms their email, they get a welcome notice in the app and a
-- branded welcome email from hello@mychamaa.com with the first steps. Sent once per person.

alter table public.notices drop constraint if exists notices_kind_check;
alter table public.notices add constraint notices_kind_check
  check (kind in ('pay','remind','payout','join','goal','swap','late','alert','welcome'));

-- The email route now also sends welcome notices. Welcome is a one-off account email, so it is sent even if the
-- member has turned payment reminder emails off; the daily cap still applies.
create or replace function public.email_claim(p_notice uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.notices; pr public.profiles; addr text; today int;
begin
  select * into n from public.notices x where x.id = p_notice;
  if n.id is null or n.kind not in ('remind', 'late', 'welcome') or n.created_at < now() - interval '15 minutes' then
    return jsonb_build_object('send', false);
  end if;
  select * into pr from public.profiles x where x.id = n.user_id;
  select u.email into addr from auth.users u where u.id = n.user_id and u.email_confirmed_at is not null;
  if addr is null or (n.kind <> 'welcome' and not pr.email_reminders) then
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
revoke all on function public.email_claim(uuid) from public, anon, authenticated;
grant execute on function public.email_claim(uuid) to service_role;

create or replace function app.email_notice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'welcome'
     or (new.kind in ('remind', 'late') and exists (select 1 from public.profiles p where p.id = new.user_id and p.email_reminders)) then
    perform net.http_post(
      url := 'https://app.mychamaa.com/api/email/notice',
      body := jsonb_build_object('id', new.id),
      headers := '{"content-type": "application/json"}'::jsonb);
  end if;
  return new;
exception when others then
  return new;   -- an email problem must never stop the real work
end $$;
revoke all on function app.email_notice() from public, anon, authenticated;

-- Once per person, when their email is confirmed (or at sign-up if it is already confirmed).
create or replace function app.welcome_notice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null
     and (tg_op = 'INSERT' or old.email_confirmed_at is null)
     and exists (select 1 from public.profiles p where p.id = new.id)
     and not exists (select 1 from public.notices n where n.user_id = new.id and n.kind = 'welcome') then
    insert into public.notices (user_id, kind, body)
    values (new.id, 'welcome', 'Welcome to MyChamaa! Verify your identity, then create a chama or join one with the invite link you were sent.');
  end if;
  return new;
exception when others then
  return new;   -- never block sign-up
end $$;
revoke all on function app.welcome_notice() from public, anon, authenticated;

drop trigger if exists on_auth_user_welcome on auth.users;
create trigger on_auth_user_welcome after insert or update of email_confirmed_at on auth.users
  for each row execute function app.welcome_notice();
