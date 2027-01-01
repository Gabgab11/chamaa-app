-- Invitation emails (1 Jan 2027). Inviting someone by email now emails them. Each queued message is claimed once,
-- the same person isn't emailed twice about the same chama in a day, and anyone can stop invitation emails.
-- Also: the same payment reminder is never emailed twice in a day, even if it is created twice.

alter table public.invites add column if not exists declined_at timestamptz;
alter table public.invites add column if not exists removed_at timestamptz;

create table app.invite_mail (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.invites (id) on delete cascade,
  chama_id uuid not null,
  email text not null,
  status text not null default 'queued' check (status in ('queued', 'claimed', 'sent', 'failed', 'skipped')),
  provider_id text check (char_length(provider_id) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index invite_mail_email on app.invite_mail (email, created_at desc);
create index invite_mail_invite on app.invite_mail (invite_id);
create table app.invite_mail_blocks (email text primary key, at timestamptz not null default now());
alter table app.invite_mail enable row level security;
alter table app.invite_mail_blocks enable row level security;
revoke all on app.invite_mail, app.invite_mail_blocks from public, anon, authenticated;

-- Everything we emailed today (reminders, welcomes and invitations), against the provider's daily allowance.
create function app.emails_today() returns int language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.email_log l where l.status in ('claimed', 'sent')
             and l.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc')::int
       + (select count(*) from app.invite_mail m where m.status in ('queued', 'claimed', 'sent')
             and m.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc')::int;
$$;
revoke all on function app.emails_today() from public, anon, authenticated;

-- Queue one invitation email, or say why not.
create function app.invite_mail_add(p_invite uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare i public.invites; v_mail text; v_id uuid;
begin
  select * into i from public.invites x where x.id = p_invite;
  if i.id is null then return 'not_found'; end if;
  v_mail := lower(trim(i.contact));
  if v_mail !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then return 'not_email'; end if;
  if i.accepted_by is not null or i.declined_at is not null or i.removed_at is not null
     or not exists (select 1 from public.chamas c where c.id = i.chama_id and c.active) then return 'answered'; end if;
  -- One at a time per address, so two taps or two members can't both send.
  perform pg_advisory_xact_lock(hashtextextended('invite_mail' || v_mail, 0));
  if exists (select 1 from auth.users au join public.chama_members m on m.user_id = au.id
              where lower(au.email) = v_mail and m.chama_id = i.chama_id and m.state in ('active', 'suspended', 'invited')) then return 'answered'; end if;
  if exists (select 1 from app.invite_mail_blocks b where b.email = v_mail) then return 'blocked'; end if;
  if exists (select 1 from app.invite_mail m where m.email = v_mail and m.chama_id = i.chama_id
              and m.status in ('queued', 'claimed', 'sent') and m.created_at > now() - interval '24 hours') then return 'recent'; end if;
  if (select count(*) from app.invite_mail m where m.email = v_mail and m.status in ('queued', 'claimed', 'sent')
              and m.created_at > now() - interval '24 hours') >= 3
     or (select count(*) from app.invite_mail m where m.email = v_mail and m.chama_id = i.chama_id and m.status in ('claimed', 'sent')) >= 3
     then return 'limit'; end if;
  -- Leave room in the day's allowance for sign-in codes and payment reminders.
  if app.emails_today() >= 50 then return 'quota'; end if;
  insert into app.invite_mail (invite_id, chama_id, email) values (i.id, i.chama_id, v_mail) returning id into v_id;
  perform net.http_post(
    url := 'https://app.mychamaa.com/api/email/invite',
    body := jsonb_build_object('id', v_id),
    headers := '{"content-type": "application/json"}'::jsonb);
  return 'sent';
end $$;
revoke all on function app.invite_mail_add(uuid) from public, anon, authenticated;

-- A new invite: email them, and if they already use MyChamaa also tell them in the app.
create function app.invite_created() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_chama public.chamas; v_by text;
begin
  if app.invite_mail_add(new.id) in ('sent', 'quota', 'blocked') then
    select au.id into v_user from auth.users au
     where lower(au.email) = lower(new.contact) and au.email_confirmed_at is not null and exists (select 1 from public.profiles p where p.id = au.id);
    if v_user is not null then
      select * into v_chama from public.chamas c where c.id = new.chama_id;
      select nullif(trim(p.first_name), '') into v_by from public.profiles p where p.id = new.invited_by;
      insert into public.notices (user_id, kind, body)
      values (v_user, 'join', left(coalesce(v_by, 'Someone') || ' invited you to join ' || v_chama.name || '. Go to Chamas, tap Join with a code and enter ' || v_chama.code || '.', 240));
    end if;
  end if;
  return new;
exception when others then
  return new;   -- an email problem must never stop the invite
end $$;
revoke all on function app.invite_created() from public, anon, authenticated;
create trigger invites_email after insert on public.invites for each row execute function app.invite_created();

-- "Send again" on the invite list: the person who invited them, or the treasurer or chair.
create function public.resend_invite(p_invite uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); i public.invites; r text;
begin
  select * into i from public.invites x where x.id = p_invite;
  if i.id is null or not app.is_member(i.chama_id) or not (i.invited_by = u or app.is_official(i.chama_id)) then return 'not_found'; end if;
  r := app.invite_mail_add(p_invite);
  return case when r in ('sent', 'recent', 'answered') then r else 'not_sent' end;  -- never says someone blocked us
end $$;
revoke all on function public.resend_invite(uuid) from public, anon;
grant execute on function public.resend_invite(uuid) to authenticated;

-- Server only: take a queued message (once), then record what happened.
create function public.invite_mail_claim(p_mail uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m app.invite_mail; i public.invites; c public.chamas; v_by text; v_ok boolean;
begin
  update app.invite_mail x set status = 'claimed', updated_at = now()
   where x.id = p_mail and x.status = 'queued' and x.created_at > now() - interval '15 minutes' returning * into m;
  if not found then return jsonb_build_object('send', false); end if;
  select * into i from public.invites x where x.id = m.invite_id;
  select * into c from public.chamas x where x.id = m.chama_id;
  v_ok := i.accepted_by is null and i.declined_at is null and i.removed_at is null and c.active
          and not exists (select 1 from app.invite_mail_blocks b where b.email = m.email);
  if not v_ok then
    update app.invite_mail x set status = 'skipped', updated_at = now() where x.id = m.id;
    return jsonb_build_object('send', false);
  end if;
  select nullif(trim(p.first_name), '') into v_by from public.profiles p where p.id = i.invited_by;
  return jsonb_build_object('send', true, 'to', m.email, 'by', coalesce(v_by, 'A member'), 'chama', c.name, 'code', c.code,
    'has_account', exists (select 1 from auth.users au where lower(au.email) = m.email and au.email_confirmed_at is not null));
end $$;
create function public.invite_mail_done(p_mail uuid, p_ok boolean, p_provider_id text) returns void
language sql security definer set search_path = '' as $$
  update app.invite_mail m set status = case when p_ok then 'sent' else 'failed' end, provider_id = left(p_provider_id, 100), updated_at = now()
   where m.id = p_mail and m.status = 'claimed';
$$;
create function public.invite_mail_stop(p_mail uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.invite_mail_blocks (email) select m.email from app.invite_mail m where m.id = p_mail on conflict do nothing;
  return 'off';
end $$;
revoke all on function public.invite_mail_claim(uuid), public.invite_mail_done(uuid, boolean, text), public.invite_mail_stop(uuid) from public, anon, authenticated;
grant execute on function public.invite_mail_claim(uuid), public.invite_mail_done(uuid, boolean, text), public.invite_mail_stop(uuid) to service_role;

-- Reminder and welcome emails: as before, plus the shared daily count and no repeat of the same message within 20 hours.
alter table public.email_log drop constraint if exists email_log_status_check;
alter table public.email_log add constraint email_log_status_check
  check (status in ('claimed', 'sent', 'failed', 'skipped_quota', 'skipped_off', 'skipped_repeat'));
create or replace function public.email_claim(p_notice uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.notices; pr public.profiles; addr text;
begin
  select * into n from public.notices x where x.id = p_notice;
  if n.id is null or n.kind not in ('remind', 'late', 'welcome') or n.created_at < now() - interval '15 minutes' then
    return jsonb_build_object('send', false);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('email' || n.user_id::text, 0));
  select * into pr from public.profiles x where x.id = n.user_id;
  select u.email into addr from auth.users u where u.id = n.user_id and u.email_confirmed_at is not null;
  if addr is null or (n.kind <> 'welcome' and not pr.email_reminders) then
    insert into public.email_log (notice_id, user_id, kind, status) values (n.id, n.user_id, n.kind, 'skipped_off') on conflict do nothing;
    return jsonb_build_object('send', false);
  end if;
  if exists (select 1 from public.email_log l join public.notices o on o.id = l.notice_id
              where l.user_id = n.user_id and l.notice_id <> n.id and l.kind = n.kind and l.status in ('claimed', 'sent')
                and (n.kind = 'welcome' or (o.body = n.body and l.created_at > now() - interval '20 hours'))) then
    insert into public.email_log (notice_id, user_id, kind, status) values (n.id, n.user_id, n.kind, 'skipped_repeat') on conflict do nothing;
    return jsonb_build_object('send', false, 'reason', 'repeat');
  end if;
  if app.emails_today() >= 90 then
    insert into public.email_log (notice_id, user_id, kind, status) values (n.id, n.user_id, n.kind, 'skipped_quota') on conflict do nothing;
    return jsonb_build_object('send', false, 'reason', 'quota');
  end if;
  insert into public.email_log (notice_id, user_id, kind, status) values (n.id, n.user_id, n.kind, 'claimed') on conflict do nothing;
  if not found then return jsonb_build_object('send', false); end if;
  return jsonb_build_object('send', true, 'to', addr, 'user', n.user_id, 'first_name', pr.first_name, 'kind', n.kind, 'body', n.body);
end $$;
