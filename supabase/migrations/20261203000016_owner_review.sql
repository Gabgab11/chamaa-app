-- Step 24 (3 Dec 2026): the owner's review of the flows, built into the app.
--
--   * Reminders on a schedule: 2 days before the due date, the day after, and 5 days after, never between
--     9 pm and 7 am local time, plus a manual Remind (once a day per member). Reminders mention the member's
--     on-time streak, to make paying on time a small game.
--   * On-time streaks and badges, worked out from the real payment records.
--   * Members who keep paying late: a grace period, an automatic late penalty (paid to the group, never into
--     the payout pot, so payouts stay exact), "on notice" after a set number of late turns (they receive only
--     after clearing their penalties), and two tools for officials: move a member's turn to the end, and
--     remove a member when the current rotation ends.
--   * Failed payouts: the receiver can say "I didn't get it"; the official resends; after 3 failed attempts
--     the payout goes under review, support is told, and only an official's resume allows 3 more.
--   * Disputes can be resolved with a note; support requests get a reference; terms acceptance is recorded.
--   * Payments made through Paystack can be marked as in the group's account automatically from Paystack's
--     settlement records (server only).

-- ---------- 1. Group rules for late payments ----------
alter table public.chamas
  add column grace_days int not null default 2 check (grace_days between 0 and 14),
  add column late_limit int not null default 2 check (late_limit between 0 and 10);   -- 0 = never "on notice"
-- removal at the end of the current rotation
alter table public.chama_members add column leave_after_round boolean not null default false;

-- Local time for quiet hours.
create function app.chama_tz(p_country char(2)) returns text language sql immutable set search_path = '' as $$
  select case upper(p_country)
    when 'KE' then 'Africa/Nairobi' when 'UG' then 'Africa/Kampala' when 'TZ' then 'Africa/Dar_es_Salaam'
    when 'RW' then 'Africa/Kigali' when 'ET' then 'Africa/Addis_Ababa' when 'NG' then 'Africa/Lagos'
    when 'GH' then 'Africa/Accra' when 'ZA' then 'Africa/Johannesburg' when 'GB' then 'Europe/London'
    when 'US' then 'America/New_York' when 'CA' then 'America/Toronto' when 'AE' then 'Asia/Dubai'
    when 'DE' then 'Europe/Berlin' when 'FR' then 'Europe/Paris' else 'Africa/Nairobi' end;
$$;

-- Paid in full by the end of the grace period?
create function app.paid_on_time(p_cycle uuid, p_member uuid) returns boolean language sql stable set search_path = '' as $$
  select coalesce((select sum(c.amount_minor) from public.contributions c
                    where c.cycle_id = p_cycle and c.member_id = p_member
                      and c.status in ('successful', 'settled', 'available')
                      and c.created_at <= cy.due_at + make_interval(days => ch.grace_days)), 0) >= d.owed_minor
    from public.cycle_dues d join public.cycles cy on cy.id = d.cycle_id join public.chamas ch on ch.id = cy.chama_id
   where d.cycle_id = p_cycle and d.member_id = p_member;
$$;

-- ---------- 2. Late penalties (separate from the pot) ----------
create table public.member_penalties (
  id           uuid primary key default gen_random_uuid(),
  chama_id     uuid not null references public.chamas (id),
  cycle_id     uuid not null references public.cycles (id),
  member_id    uuid not null references public.profiles (id),
  amount_minor bigint not null check (amount_minor > 0),
  currency     char(3) not null,
  status       text not null default 'unpaid' check (status in ('unpaid', 'paid', 'waived')),
  method       text check (method in ('mpesa', 'bank', 'cash', 'card', 'other')),
  reference    text check (char_length(reference) <= 60),
  note         text check (char_length(note) <= 300),
  created_at   timestamptz not null default now(),
  settled_at   timestamptz,
  settled_by   uuid references public.profiles (id),
  unique (cycle_id, member_id)
);
create unique index member_penalties_ref on public.member_penalties (chama_id, upper(reference)) where reference is not null;
create trigger member_penalties_no_delete before delete on public.member_penalties for each row execute function app.forbid_change();
alter table public.member_penalties enable row level security;
alter table public.member_penalties force row level security;
create policy member_penalties_read on public.member_penalties for select to authenticated using (app.is_member(chama_id));
revoke all on public.member_penalties from anon, authenticated;
grant select on public.member_penalties to authenticated;

-- A member's standing in the current rotation.
create function app.member_standing(p_chama uuid, p_member uuid) returns jsonb language plpgsql stable set search_path = '' as $$
declare ch public.chamas; rd public.rounds; lates int := 0; unpaid bigint := 0; streak int := 0; best int := 0; run int := 0; r record;
begin
  select * into ch from public.chamas c where c.id = p_chama;
  select * into rd from public.rounds x where x.chama_id = p_chama order by (x.ended_at is null) desc, x.number desc limit 1;
  -- late turns in this rotation: the grace period is over and the member had not paid in full by then
  select count(*) into lates from public.cycle_dues d join public.cycles cy on cy.id = d.cycle_id
   where d.member_id = p_member and cy.round_id = rd.id
     and now() > cy.due_at + make_interval(days => ch.grace_days) and not app.paid_on_time(cy.id, p_member);
  select coalesce(sum(p.amount_minor), 0) into unpaid from public.member_penalties p
   where p.chama_id = p_chama and p.member_id = p_member and p.status = 'unpaid';
  -- on-time streak across every rotation: newest first; a turn still inside its grace period and not yet
  -- fully paid doesn't count either way
  for r in select cy.id, (now() > cy.due_at + make_interval(days => ch.grace_days)) as over
             from public.cycle_dues d join public.cycles cy on cy.id = d.cycle_id
            where d.member_id = p_member and cy.chama_id = p_chama order by cy.number desc loop
    if app.paid_on_time(r.id, p_member) then run := run + 1;
    elsif r.over then exit;
    end if;
  end loop;
  streak := run;
  run := 0;
  for r in select cy.id, (now() > cy.due_at + make_interval(days => ch.grace_days)) as over
             from public.cycle_dues d join public.cycles cy on cy.id = d.cycle_id
            where d.member_id = p_member and cy.chama_id = p_chama order by cy.number loop
    if app.paid_on_time(r.id, p_member) then run := run + 1; best := greatest(best, run);
    elsif r.over then run := 0;
    end if;
  end loop;
  return jsonb_build_object('lates', lates, 'unpaid_minor', unpaid, 'streak', streak, 'best', greatest(best, streak),
                            'on_notice', ch.late_limit > 0 and lates >= ch.late_limit,
                            'blocked', ch.late_limit > 0 and lates >= ch.late_limit and unpaid > 0);
end $$;

-- ---------- 3. Reminders ----------
create table public.reminder_log (
  dedupe_key text primary key,
  cycle_id   uuid not null references public.cycles (id),
  member_id  uuid not null references public.profiles (id),
  kind       text not null check (kind in ('before', 'after1', 'after5', 'manual', 'late')),
  sent_by    uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
alter table public.reminder_log enable row level security;
alter table public.reminder_log force row level security;
revoke all on public.reminder_log from anon, authenticated;

create function app.remind_text(p_kind text, p_chama public.chamas, p_cycle public.cycles, p_left bigint, p_streak int) returns text
language sql stable set search_path = '' as $$
  select left(p_chama.name || ': ' ||
    case p_kind
      when 'before' then app.fmt(p_left, p_chama.currency) || ' is due ' || to_char(p_cycle.due_at at time zone app.chama_tz(p_chama.country), 'Dy DD Mon') || '.'
      when 'after1' then 'your ' || app.fmt(p_left, p_chama.currency) || ' was due yesterday.'
      when 'after5' then 'your ' || app.fmt(p_left, p_chama.currency) || ' is 5 days late. The payout to ' || app.first_name(p_cycle.recipient_id) || ' waits for you.'
      else 'a reminder from your treasurer: ' || app.fmt(p_left, p_chama.currency) || ' left to pay for this turn.' end
    || case when p_kind = 'before' and p_streak >= 2 then ' Pay on time to make your streak ' || (p_streak + 1) || ' turns.'
            when p_kind = 'before' then ' Paying on time starts your streak.'
            when p_streak >= 2 and p_kind <> 'after5' then ' Pay within the grace period to keep your ' || p_streak || '-turn streak.'
            else '' end, 240);
$$;

-- Run every hour by the scheduler. Sends each automatic reminder once, only in the daytime.
create function app.run_reminders() returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; k text; lft bigint; st jsonb;
begin
  for r in
    select cy.*, ch.id as ch_id, d.member_id, d.owed_minor
      from public.cycles cy join public.chamas ch on ch.id = cy.chama_id join public.cycle_dues d on d.cycle_id = cy.id
     where cy.closed_at is null and ch.active
       and extract(hour from now() at time zone app.chama_tz(ch.country)) between 7 and 20
  loop
    lft := r.owed_minor - app.paid_minor(r.id, r.member_id);
    continue when lft <= 0;
    k := case when now() >= r.due_at + interval '5 days' then 'after5'
              when now() >= r.due_at + interval '1 day' then 'after1'
              when now() >= r.due_at - interval '2 days' then 'before' end;
    continue when k is null;
    insert into public.reminder_log (dedupe_key, cycle_id, member_id, kind) values (k || ':' || r.id || ':' || r.member_id, r.id, r.member_id, k)
      on conflict do nothing;
    continue when not found;
    st := app.member_standing(r.ch_id, r.member_id);
    insert into public.notices (user_id, kind, body)
      select r.member_id, case when k = 'before' then 'remind' else 'late' end,
             app.remind_text(k, ch, (select c from public.cycles c where c.id = r.id), lft, (st ->> 'streak')::int)
        from public.chamas ch where ch.id = r.ch_id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Officials remind one member by hand, once a day.
create function public.remind_member(p_cycle uuid, p_member uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); cy public.cycles; ch public.chamas; lft bigint; owed bigint; st jsonb;
begin
  select * into cy from public.cycles c where c.id = p_cycle;
  if cy.id is null or not app.is_official(cy.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  if cy.closed_at is not null then return 'closed'; end if;
  select * into ch from public.chamas c where c.id = cy.chama_id;
  select d.owed_minor into owed from public.cycle_dues d where d.cycle_id = p_cycle and d.member_id = p_member;
  if owed is null then return 'not_due'; end if;
  lft := owed - app.paid_minor(p_cycle, p_member);
  if lft <= 0 then return 'paid'; end if;
  insert into public.reminder_log (dedupe_key, cycle_id, member_id, kind, sent_by)
    values ('manual:' || p_cycle || ':' || p_member || ':' || to_char(now() at time zone app.chama_tz(ch.country), 'YYYY-MM-DD'), p_cycle, p_member, 'manual', u)
    on conflict do nothing;
  if not found then return 'already_today'; end if;
  st := app.member_standing(ch.id, p_member);
  insert into public.notices (user_id, kind, body) values (p_member, 'remind', app.remind_text('manual', ch, cy, lft, (st ->> 'streak')::int));
  return 'sent';
end $$;

-- ---------- 4. Late penalties, charged by the scheduler when the grace period ends ----------
create function app.run_late_penalties() returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; st jsonb;
begin
  for r in
    select cy.id as cy_id, cy.chama_id, d.member_id, ch.penalty_minor, ch.currency, ch.name, ch.late_limit
      from public.cycles cy join public.chamas ch on ch.id = cy.chama_id join public.cycle_dues d on d.cycle_id = cy.id
     where ch.active and now() > cy.due_at + make_interval(days => ch.grace_days)
       and cy.due_at > now() - interval '60 days'
       and not app.paid_on_time(cy.id, d.member_id)
  loop
    if r.penalty_minor > 0 then
      insert into public.member_penalties (chama_id, cycle_id, member_id, amount_minor, currency)
        values (r.chama_id, r.cy_id, r.member_id, r.penalty_minor, r.currency) on conflict (cycle_id, member_id) do nothing;
      continue when not found;
    else
      insert into public.reminder_log (dedupe_key, cycle_id, member_id, kind) values ('late:' || r.cy_id || ':' || r.member_id, r.cy_id, r.member_id, 'late')
        on conflict do nothing;
      continue when not found;
    end if;
    st := app.member_standing(r.chama_id, r.member_id);
    insert into public.notices (user_id, kind, body) values (r.member_id, 'late', left(r.name || ': this turn''s payment was late.'
      || case when r.penalty_minor > 0 then ' A late penalty of ' || app.fmt(r.penalty_minor, r.currency) || ' was added. It goes to the group, not the payout.' else '' end
      || case when (st ->> 'on_notice')::boolean then ' You are now on notice: ' || (st ->> 'lates') || ' late turns this rotation.' else '' end, 240));
    if (st ->> 'on_notice')::boolean then
      insert into public.notices (user_id, kind, body)
        select m.user_id, 'alert', left(r.name || ': ' || app.first_name(r.member_id) || ' has been late ' || (st ->> 'lates')
               || ' times this rotation. You can move their turn to the end, or remove them when the rotation ends.', 240)
          from public.chama_members m where m.chama_id = r.chama_id and m.state = 'active' and m.role in ('treasurer', 'chair') and m.user_id <> r.member_id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create function public.settle_penalty(p_penalty uuid, p_action text, p_method text, p_reference text, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); p public.member_penalties; ch public.chamas;
begin
  select * into p from public.member_penalties x where x.id = p_penalty for update;
  if p.id is null or not app.is_official(p.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  if p.status <> 'unpaid' then return 'already'; end if;
  select * into ch from public.chamas c where c.id = p.chama_id;
  if p_action = 'paid' then
    if p_method not in ('mpesa', 'bank', 'cash', 'card', 'other') then return 'bad_method'; end if;
    if p_method <> 'cash' and char_length(coalesce(trim(p_reference), '')) < 4 then return 'reference_required'; end if;
    if p_reference is not null and exists (select 1 from public.member_penalties x where x.chama_id = p.chama_id and upper(x.reference) = upper(trim(p_reference))) then
      return 'duplicate_reference';
    end if;
    perform app.post(p.chama_id, 'penalty', 'penalty:' || p.id, app.account(p.chama_id, 'treasurer_held'),
                     app.account(p.chama_id, 'penalties'), p.amount_minor, 'member_penalties', p.id, u);
    update public.member_penalties x set status = 'paid', method = p_method, reference = nullif(upper(trim(p_reference)), ''),
           note = left(p_note, 300), settled_at = now(), settled_by = u where x.id = p.id;
    insert into public.notices (user_id, kind, body) values (p.member_id, 'pay', left(ch.name || ': your late penalty of ' || app.fmt(p.amount_minor, p.currency) || ' was recorded as paid.', 240));
    return 'paid';
  elsif p_action = 'waive' then
    if char_length(coalesce(trim(p_note), '')) < 3 then return 'note_required'; end if;
    update public.member_penalties x set status = 'waived', note = left(trim(p_note), 300), settled_at = now(), settled_by = u where x.id = p.id;
    insert into public.notices (user_id, kind, body) values (p.member_id, 'pay', left(ch.name || ': your late penalty of ' || app.fmt(p.amount_minor, p.currency) || ' was waived.', 240));
    return 'waived';
  end if;
  return 'bad_action';
end $$;

-- What the group sees: everyone's streak and standing (officials also see the penalties to settle).
create function public.chama_standing(p_chama uuid)
returns table (user_id uuid, first_name text, streak int, best int, lates int, unpaid_minor bigint, on_notice boolean,
               blocked boolean, leaving boolean, grace_days int, late_limit int)
language plpgsql stable security definer set search_path = '' as $$
declare r record; st jsonb; ch public.chamas;
begin
  if not app.is_member(p_chama) then raise exception 'members_only' using errcode = '42501'; end if;
  select * into ch from public.chamas c where c.id = p_chama;
  for r in select m.user_id, m.leave_after_round from public.chama_members m where m.chama_id = p_chama and m.state = 'active' order by m.rotation_pos loop
    st := app.member_standing(p_chama, r.user_id);
    user_id := r.user_id; first_name := app.first_name(r.user_id); streak := (st ->> 'streak')::int; best := (st ->> 'best')::int;
    lates := (st ->> 'lates')::int; unpaid_minor := (st ->> 'unpaid_minor')::bigint; on_notice := (st ->> 'on_notice')::boolean;
    blocked := (st ->> 'blocked')::boolean; leaving := r.leave_after_round; grace_days := ch.grace_days; late_limit := ch.late_limit;
    return next;
  end loop;
end $$;

create function public.chama_penalties(p_chama uuid)
returns table (id uuid, member_id uuid, first_name text, turn int, amount_minor bigint, currency char(3), status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.member_id, app.first_name(p.member_id), cy.turn, p.amount_minor, p.currency, p.status, p.created_at
    from public.member_penalties p join public.cycles cy on cy.id = p.cycle_id
   where p.chama_id = p_chama and app.is_member(p_chama)
     and (app.is_official(p_chama) or p.member_id = auth.uid())
     and (p.status = 'unpaid' or p.settled_at > now() - interval '30 days')
   order by (p.status = 'unpaid') desc, p.created_at desc limit 50;
$$;

-- My streaks across all my chamas (Home).
create function public.my_streaks()
returns table (chama_id uuid, chama_name text, streak int, best int, on_notice boolean)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.require_user(); r record; st jsonb;
begin
  for r in select ch.id, ch.name from public.chama_members m join public.chamas ch on ch.id = m.chama_id
            where m.user_id = u and m.state = 'active' order by ch.name loop
    st := app.member_standing(r.id, u);
    chama_id := r.id; chama_name := r.name; streak := (st ->> 'streak')::int; best := (st ->> 'best')::int; on_notice := (st ->> 'on_notice')::boolean;
    return next;
  end loop;
end $$;

-- Late rules (grace period and when a member is put on notice).
create function public.set_late_rules(p_chama uuid, p_grace int, p_limit int) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); ch public.chamas;
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  if p_grace not between 0 and 14 or p_limit not between 0 and 10 then return 'bad_value'; end if;
  select * into ch from public.chamas c where c.id = p_chama for update;
  if ch.grace_days = p_grace and ch.late_limit = p_limit then return 'unchanged'; end if;
  update public.chamas c set grace_days = p_grace, late_limit = p_limit where c.id = p_chama;
  insert into public.chama_changes (chama_id, actor, kind, detail)
    values (p_chama, u, 'rules', jsonb_build_object('from', jsonb_build_object('grace_days', ch.grace_days, 'late_limit', ch.late_limit),
                                                    'to', jsonb_build_object('grace_days', p_grace, 'late_limit', p_limit)));
  insert into public.notices (user_id, kind, body)
    select m.user_id, 'alert', left(ch.name || ': late payment rules changed. Grace period ' || p_grace || ' day' || case when p_grace = 1 then '' else 's' end
           || case when p_limit > 0 then '; on notice after ' || p_limit || ' late turns.' else '; nobody is put on notice.' end, 240)
      from public.chama_members m where m.chama_id = p_chama and m.state = 'active';
  return 'saved';
end $$;

-- ---------- 5. Officials: move a turn to the end, or remove a member when the rotation ends ----------
create function public.move_turn_to_end(p_chama uuid, p_member uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); rd public.rounds; mine int; opened int; ch public.chamas;
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  select * into ch from public.chamas c where c.id = p_chama;
  select * into rd from public.rounds r where r.chama_id = p_chama and r.ended_at is null for update;
  if rd.id is null then return 'no_round'; end if;
  select rm.turn into mine from public.round_members rm where rm.round_id = rd.id and rm.user_id = p_member;
  if mine is null then return 'not_in_round'; end if;
  select coalesce(max(c.turn), 0) into opened from public.cycles c where c.round_id = rd.id;
  if mine <= opened then return 'turn_taken'; end if;
  if mine = rd.size then return 'already_last'; end if;
  -- pending swaps touching the moved turns no longer make sense
  update public.payout_swaps s set status = 'cancelled', updated_at = now()
   where s.round_id = rd.id and s.status in ('asked', 'accepted')
     and (s.requester = p_member or s.partner = p_member
          or exists (select 1 from public.round_members rm where rm.round_id = rd.id and rm.turn > mine and rm.user_id in (s.requester, s.partner)));
  set constraints public.round_turn_unique deferred;
  update public.round_members rm set turn = rm.turn - 1 where rm.round_id = rd.id and rm.turn > mine;
  update public.round_members rm set turn = rd.size where rm.round_id = rd.id and rm.user_id = p_member;
  set constraints public.round_turn_unique immediate;
  insert into public.chama_changes (chama_id, actor, kind, detail)
    values (p_chama, u, 'rules', jsonb_build_object('turn_moved', jsonb_build_object('member', p_member, 'from', mine, 'to', rd.size)));
  insert into public.notices (user_id, kind, body)
    select m.user_id, 'swap', left(ch.name || ': ' || app.first_name(u) || ' moved ' || app.first_name(p_member) || '''s turn from '
           || mine || ' to the end (turn ' || rd.size || '). Everyone after moves up one turn.', 240)
      from public.chama_members m where m.chama_id = p_chama and m.state = 'active';
  return 'moved';
end $$;

create function public.remove_after_round(p_chama uuid, p_member uuid, p_remove boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); ch public.chamas; m public.chama_members; in_round boolean;
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  select * into ch from public.chamas c where c.id = p_chama;
  select * into m from public.chama_members x where x.chama_id = p_chama and x.user_id = p_member for update;
  if m.user_id is null or m.state <> 'active' then return 'not_member'; end if;
  if m.role = 'treasurer' then return 'treasurer'; end if;
  if p_member = u then return 'self'; end if;
  in_round := exists (select 1 from public.round_members rm join public.rounds r on r.id = rm.round_id
                       where r.chama_id = p_chama and r.ended_at is null and rm.user_id = p_member);
  if not p_remove then
    update public.chama_members x set leave_after_round = false where x.chama_id = p_chama and x.user_id = p_member;
    return 'kept';
  end if;
  if not in_round then
    -- not in a running rotation: they leave now (all their records stay)
    update public.chama_members x set state = 'left', leave_after_round = false where x.chama_id = p_chama and x.user_id = p_member;
    insert into public.notices (user_id, kind, body) values (p_member, 'alert', left(ch.name || ': you were removed from the group by ' || app.first_name(u) || '. Your records are kept.', 240));
    insert into public.chama_changes (chama_id, actor, kind, detail) values (p_chama, u, 'role', jsonb_build_object('removed', p_member));
    return 'removed';
  end if;
  update public.chama_members x set leave_after_round = true where x.chama_id = p_chama and x.user_id = p_member;
  insert into public.chama_changes (chama_id, actor, kind, detail) values (p_chama, u, 'role', jsonb_build_object('removing_after_round', p_member));
  insert into public.notices (user_id, kind, body)
    values (p_member, 'alert', left(ch.name || ': ' || app.first_name(u) || ' will remove you when this rotation ends. Keep paying until then; you still receive your turn.', 240));
  return 'after_round';
end $$;

-- When a rotation ends, members marked for removal leave before the next one is set up.
create function app.on_round_end() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.ended_at is null and new.ended_at is not null then
    update public.chama_members m set state = 'left', leave_after_round = false
     where m.chama_id = new.chama_id and m.leave_after_round and m.state = 'active';
  end if;
  return new;
end $$;
create trigger rounds_end_leavers after update of ended_at on public.rounds for each row execute function app.on_round_end();

-- ---------- 6. Failed payouts: "I didn't get it", resend, and a limit of 3 attempts ----------
alter table public.payouts add column review_base int not null default 0;
insert into public.payout_allowed_transitions values ('awaiting_recipient', 'failed'), ('failed', 'under_review'), ('under_review', 'failed') on conflict do nothing;

create function public.payout_not_received(p_payout uuid, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); po public.payouts; ch public.chamas; tries int;
begin
  select * into po from public.payouts p where p.id = p_payout for update;
  if po.id is null then raise exception 'no_payout' using errcode = 'P0001'; end if;
  if po.recipient_id <> u then raise exception 'recipient_only' using errcode = '42501'; end if;
  if po.state <> 'awaiting_recipient' then return 'not_sent'; end if;
  select * into ch from public.chamas c where c.id = po.chama_id;
  tries := po.attempts - po.review_base;
  perform app.set_actor(u, left('not received: ' || coalesce(trim(p_note), ''), 200));
  update public.payouts p set state = 'failed' where p.id = po.id;
  if tries >= 3 then
    perform app.set_actor(u, 'three failed attempts');
    update public.payouts p set state = 'under_review' where p.id = po.id;
    insert into public.money_alerts (chama_id, kind, severity, subject_id, detail, dedupe_key)
      values (po.chama_id, 'payout_failed_3x', 'high', po.id, left('Payout ' || po.reference || ' to ' || app.first_name(po.recipient_id)
              || ' failed 3 times. It is under review: check the payout account, then resume.', 400), 'fail3:' || po.id || ':' || po.attempts)
      on conflict (dedupe_key) do nothing;
    insert into public.support_requests (user_id, chama_id, category, priority, message, reference)
      select m.user_id, po.chama_id, 'payout', 'high', left('Automatic: payout ' || po.reference || ' failed 3 times.', 1000), po.reference
        from public.chama_members m where m.chama_id = po.chama_id and m.state = 'active' and m.role = 'treasurer' limit 1;
    insert into public.notices (user_id, kind, body)
      select m.user_id, 'alert', left(ch.name || ': the payout to ' || app.first_name(po.recipient_id) || ' failed 3 times and is under review. MyChamaa support has been told.', 240)
        from public.chama_members m where m.chama_id = po.chama_id and m.state = 'active' and (m.role in ('treasurer', 'chair') or m.user_id = po.recipient_id);
    return 'under_review';
  end if;
  insert into public.notices (user_id, kind, body)
    select m.user_id, 'alert', left(ch.name || ': ' || app.first_name(u) || ' did not receive the payout of ' || app.fmt(po.net_minor, ch.currency)
           || '. Check the account and send again (attempt ' || tries || ' of 3).', 240)
      from public.chama_members m where m.chama_id = po.chama_id and m.state = 'active' and m.role in ('treasurer', 'chair');
  return 'failed';
end $$;

-- Sending again works from Failed; the attempt is counted.
create or replace function public.mark_payout_sent(p_payout uuid, p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); po public.payouts;
begin
  select * into po from public.payouts where id = p_payout for update;
  if po.id is null or not app.is_official(po.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  if po.state = 'awaiting_recipient' then return; end if;
  if po.state not in ('authorised', 'failed') then raise exception 'not_authorised' using errcode = 'P0001'; end if;
  if po.state = 'failed' and po.attempts - po.review_base >= 3 then raise exception 'under_review' using errcode = 'P0001'; end if;
  perform app.set_actor(u, 'sent:' || coalesce(p_reference, ''));
  update public.payouts set state = 'processing', attempts = attempts + 1 where id = po.id;
  update public.payouts set state = 'awaiting_recipient' where id = po.id;
end $$;

-- After a review, an official resumes: 3 more attempts.
create function public.resume_payout(p_payout uuid, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); po public.payouts;
begin
  select * into po from public.payouts p where p.id = p_payout for update;
  if po.id is null or not app.is_official(po.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  if po.state <> 'under_review' or po.attempts = 0 then return 'not_under_review'; end if;
  if char_length(coalesce(trim(p_note), '')) < 3 then return 'note_required'; end if;
  if exists (select 1 from public.disputes d where d.payout_id = po.id and d.status = 'open') then return 'open_dispute'; end if;
  perform app.set_actor(u, left('resumed: ' || trim(p_note), 200));
  update public.payouts p set state = 'failed', review_base = po.attempts where p.id = po.id;
  update public.money_alerts a set resolved_at = now(), resolved_by = u, resolution = left(trim(p_note), 300)
   where a.subject_id = po.id and a.kind = 'payout_failed_3x' and a.resolved_at is null;
  return 'resumed';
end $$;

-- ---------- 7. Disputes: list and resolve ----------
create function public.chama_disputes(p_chama uuid)
returns table (id uuid, raised_by uuid, raised_first text, reason text, status text, resolution text, created_at timestamptz,
               resolved_at timestamptz, what text, amount_minor bigint)
language sql stable security definer set search_path = '' as $$
  select d.id, d.raised_by, app.first_name(d.raised_by), d.reason, d.status, d.resolution, d.created_at, d.resolved_at,
         case when d.payout_id is not null then 'payout' else 'payment' end,
         coalesce((select p.gross_minor from public.payouts p where p.id = d.payout_id), (select c.amount_minor from public.contributions c where c.id = d.contribution_id))
    from public.disputes d
   where d.chama_id = p_chama and app.is_member(p_chama) and (d.status = 'open' or d.resolved_at > now() - interval '30 days')
   order by (d.status = 'open') desc, d.created_at desc limit 30;
$$;

create function public.resolve_dispute(p_dispute uuid, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); d public.disputes; ch public.chamas;
begin
  select * into d from public.disputes x where x.id = p_dispute for update;
  if d.id is null or not app.is_official(d.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  if d.status <> 'open' then return 'already'; end if;
  if d.raised_by = u and app.officials(d.chama_id) > 1 then return 'other_official'; end if;
  if char_length(coalesce(trim(p_note), '')) < 3 then return 'note_required'; end if;
  select * into ch from public.chamas c where c.id = d.chama_id;
  update public.disputes x set status = 'resolved', resolution = left(trim(p_note), 500), resolved_by = u, resolved_at = now() where x.id = d.id;
  insert into public.notices (user_id, kind, body) values (d.raised_by, 'alert', left(ch.name || ': your reported problem was resolved by ' || app.first_name(u) || ': ' || trim(p_note), 240));
  return 'resolved';
end $$;

-- ---------- 8. Support requests (reference to quote when emailing support) ----------
create table public.support_requests (
  id         uuid primary key default gen_random_uuid(),
  ref        text not null unique default ('SR-' || upper(substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6))),
  user_id    uuid not null references public.profiles (id),
  chama_id   uuid references public.chamas (id),
  category   text not null check (category in ('account', 'payment', 'payout', 'app', 'complaint')),
  priority   text not null check (priority in ('normal', 'high')),
  message    text not null check (char_length(message) between 10 and 1000),
  reference  text check (char_length(reference) <= 60),
  status     text not null default 'open' check (status in ('open', 'answered', 'closed')),
  created_at timestamptz not null default now()
);
alter table public.support_requests enable row level security;
alter table public.support_requests force row level security;
create policy own_support on public.support_requests for select to authenticated using (user_id = auth.uid());
revoke all on public.support_requests from anon, authenticated;
grant select on public.support_requests to authenticated;

create function public.submit_support_request(p_category text, p_message text, p_chama uuid, p_reference text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); r public.support_requests;
begin
  if p_category not in ('account', 'payment', 'payout', 'app', 'complaint') then return jsonb_build_object('ok', false, 'reason', 'bad_category'); end if;
  if char_length(coalesce(trim(p_message), '')) < 10 then return jsonb_build_object('ok', false, 'reason', 'too_short'); end if;
  if p_chama is not null and not app.is_member(p_chama) then return jsonb_build_object('ok', false, 'reason', 'members_only'); end if;
  if (select count(*) from public.support_requests s where s.user_id = u and s.created_at > now() - interval '1 day') >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  insert into public.support_requests (user_id, chama_id, category, priority, message, reference)
    values (u, p_chama, p_category, case when p_category in ('payment', 'payout') then 'high' else 'normal' end,
            left(trim(p_message), 1000), nullif(left(trim(coalesce(p_reference, '')), 60), ''))
    returning * into r;
  return jsonb_build_object('ok', true, 'ref', r.ref, 'priority', r.priority);
end $$;

create function public.my_support_requests()
returns table (ref text, category text, priority text, status text, message text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.ref, s.category, s.priority, s.status, s.message, s.created_at from public.support_requests s
   where s.user_id = auth.uid() order by s.created_at desc limit 20;
$$;

-- ---------- 9. Terms of use and privacy policy acceptance ----------
alter table public.profiles add column terms_version text, add column terms_accepted_at timestamptz;
create function public.accept_terms(p_version text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin
  if p_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return 'bad_version'; end if;
  update public.profiles p set terms_version = p_version, terms_accepted_at = now() where p.id = u;
  return 'accepted';
end $$;
create function public.my_terms() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', p.terms_version, 'accepted_at', p.terms_accepted_at) from public.profiles p where p.id = auth.uid();
$$;

-- ---------- 10. Paystack settlement: mark paid-in-app payments as in the group's account (server only) ----------
create function public.pay_mark_settled(p_refs text[]) returns int
language plpgsql security definer set search_path = '' as $$
declare c public.contributions; n int := 0;
begin
  for c in select * from public.contributions x
            where x.reference = any (p_refs) and x.status = 'successful' and x.idempotency_key like 'paystack:%' for update loop
    update public.contributions x set status = 'settled' where x.id = c.id;
    perform app.post(c.chama_id, 'settled', 'settle:' || c.id, app.account(c.chama_id, 'pool_settled'),
                     app.account(c.chama_id, 'treasurer_held'), c.amount_minor, 'contributions', c.id, c.member_id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Paid in the app but not yet in the account, per chama (for the server's settlement check).
create function public.pay_unsettled(p_user uuid, p_chama uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.chama_members m where m.chama_id = p_chama and m.user_id = p_user and m.state = 'active' and m.role in ('treasurer', 'chair')) then
    return jsonb_build_object('ok', false, 'reason', 'officials_only');
  end if;
  return jsonb_build_object('ok', true,
    'subaccount', (select s.subaccount_code from public.chama_settlements s where s.chama_id = p_chama and s.replaced_at is null),
    'refs', coalesce((select jsonb_agg(c.reference) from public.contributions c
                       where c.chama_id = p_chama and c.status = 'successful' and c.idempotency_key like 'paystack:%'), '[]'::jsonb),
    'since', (select min(c.created_at) from public.contributions c where c.chama_id = p_chama and c.status = 'successful' and c.idempotency_key like 'paystack:%'));
end $$;

-- ---------- 11. Payout eligibility also checks good standing ----------
create or replace function public.payout_eligibility(p_payout uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare po public.payouts; ch public.chamas; cy public.cycles; acc public.payout_accounts; k public.kyc_records; pr public.profiles;
        rd public.rounds; due_n int; short_paid int; short_settled int; owed_total bigint; disputes int; done int;
        entitled uuid; checks jsonb; ok boolean; standing jsonb;
begin
  select * into po from public.payouts p where p.id = p_payout;
  if po.id is null then raise exception 'no_payout' using errcode = 'P0001'; end if;
  if auth.uid() is not null and not app.is_member(po.chama_id) then raise exception 'members_only' using errcode = '42501'; end if;
  select * into ch from public.chamas c where c.id = po.chama_id;
  select * into cy from public.cycles c where c.id = po.cycle_id;
  select * into rd from public.rounds r where r.id = cy.round_id;
  select * into k from public.kyc_records x where x.user_id = po.recipient_id;
  select * into pr from public.profiles x where x.id = po.recipient_id;
  select * into acc from public.payout_accounts a where a.id = po.payout_account_id;
  select rm.user_id into entitled from public.round_members rm where rm.round_id = cy.round_id and rm.turn = cy.turn;

  select count(*), coalesce(sum(d.owed_minor), 0),
         count(*) filter (where app.paid_minor(d.cycle_id, d.member_id) < d.owed_minor),
         count(*) filter (where app.paid_minor(d.cycle_id, d.member_id, true) < d.owed_minor)
    into due_n, owed_total, short_paid, short_settled
    from public.cycle_dues d where d.cycle_id = po.cycle_id;
  select count(*) into disputes from public.disputes d
   where d.status = 'open' and (d.payout_id = po.id or d.contribution_id in (select c.id from public.contributions c where c.cycle_id = po.cycle_id));
  select count(*) into done from public.payouts p where p.cycle_id = po.cycle_id and p.state = 'successful' and p.id <> po.id;

  standing := app.member_standing(po.chama_id, po.recipient_id);
  checks := jsonb_build_array(
    jsonb_build_object('key', 'chama_active', 'ok', ch.active),
    jsonb_build_object('key', 'schedule_valid', 'ok', cy.id is not null and cy.closed_at is null and due_n > 0),
    jsonb_build_object('key', 'recipient_verified', 'ok',
      exists (select 1 from public.chama_members m where m.chama_id = po.chama_id and m.user_id = po.recipient_id and m.state = 'active')
      and coalesce(k.status = 'verified', false)),
    jsonb_build_object('key', 'recipient_entitled', 'ok', entitled is not null and entitled = po.recipient_id and cy.recipient_id = po.recipient_id),
    jsonb_build_object('key', 'account_ok', 'ok',
      acc.id is not null and acc.user_id = po.recipient_id and acc.verified
      and (acc.country = any (coalesce(k.countries, '{}')) or (cardinality(coalesce(k.countries, '{}')) = 0 and acc.country = pr.country))
      and acc.changed_at <= now() - interval '48 hours',
      'detail', case when acc.id is null then 'no_account'
                     when acc.changed_at > now() - interval '48 hours' then 'available_from:' || to_char(acc.changed_at + interval '48 hours', 'YYYY-MM-DD"T"HH24:MI:SSOF') end),
    jsonb_build_object('key', 'contributions_received', 'ok', due_n > 0 and short_paid = 0, 'detail', 'waiting:' || short_paid),
    jsonb_build_object('key', 'funds_settled', 'ok', due_n > 0 and short_settled = 0, 'detail', 'unsettled:' || short_settled),
    jsonb_build_object('key', 'no_open_disputes', 'ok', disputes = 0),
    jsonb_build_object('key', 'not_already_paid', 'ok', done = 0 and po.state <> 'successful'),
    -- the payout must be exactly what the round's members owe this cycle: never more, never less
    -- a member "on notice" for repeated late payments receives only after clearing their late penalties
    jsonb_build_object('key', 'good_standing', 'ok', not coalesce((standing ->> 'blocked')::boolean, false),
      'detail', 'unpaid_penalties:' || coalesce(standing ->> 'unpaid_minor', '0')),
    jsonb_build_object('key', 'within_entitlement', 'ok', rd.id is not null and po.gross_minor = owed_total and owed_total = rd.contribution_minor * rd.size)
  );
  select bool_and((x ->> 'ok')::boolean) into ok from jsonb_array_elements(checks) x;
  return jsonb_build_object('ok', coalesce(ok, false), 'checked_at', now(), 'checks', checks);
end $$;


-- Attempts on the current payout (after the last review), for "attempt x of 3".
create function public.payout_tries(p_payout uuid) returns int
language sql stable security definer set search_path = '' as $$
  select p.attempts - p.review_base from public.payouts p where p.id = p_payout and app.is_member(p.chama_id);
$$;

-- ---------- 12. The hourly job ----------
create function app.run_hourly() returns int language plpgsql security definer set search_path = '' as $$
begin
  return app.run_reminders() + app.run_late_penalties();
end $$;

-- The scheduler (Supabase's free pg_cron). Skipped where it isn't available (local tests).
do $$
begin
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception when others then
    raise notice 'pg_cron not available here: reminders and late penalties are not scheduled';
  end;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('chamaa-hourly', '7 * * * *', 'select app.run_hourly()');
    -- the money monitor from step 5 was waiting for the scheduler too
    if not exists (select 1 from cron.job where jobname = 'chamaa-money-monitor') then
      perform cron.schedule('chamaa-money-monitor', '*/15 * * * *', 'select app.run_money_monitor()');
    end if;
  end if;
end $$;

-- ---------- grants ----------
revoke all on function app.chama_tz(char), app.paid_on_time(uuid, uuid), app.member_standing(uuid, uuid),
                       app.remind_text(text, public.chamas, public.cycles, bigint, int), app.run_reminders(), app.run_late_penalties(),
                       app.on_round_end(), app.run_hourly() from public, anon, authenticated;
revoke all on function public.remind_member(uuid, uuid), public.settle_penalty(uuid, text, text, text, text), public.chama_standing(uuid),
                       public.chama_penalties(uuid), public.my_streaks(), public.set_late_rules(uuid, int, int),
                       public.move_turn_to_end(uuid, uuid), public.remove_after_round(uuid, uuid, boolean),
                       public.payout_not_received(uuid, text), public.resume_payout(uuid, text), public.chama_disputes(uuid),
                       public.resolve_dispute(uuid, text), public.submit_support_request(text, text, uuid, text),
                       public.my_support_requests(), public.accept_terms(text), public.my_terms(),
                       public.pay_mark_settled(text[]), public.pay_unsettled(uuid, uuid), public.payout_tries(uuid) from public, anon;
grant execute on function public.remind_member(uuid, uuid), public.settle_penalty(uuid, text, text, text, text), public.chama_standing(uuid),
                          public.chama_penalties(uuid), public.my_streaks(), public.set_late_rules(uuid, int, int),
                          public.move_turn_to_end(uuid, uuid), public.remove_after_round(uuid, uuid, boolean),
                          public.payout_not_received(uuid, text), public.resume_payout(uuid, text), public.chama_disputes(uuid),
                          public.resolve_dispute(uuid, text), public.submit_support_request(text, text, uuid, text),
                          public.my_support_requests(), public.accept_terms(text), public.my_terms(), public.payout_tries(uuid) to authenticated;
revoke all on function public.pay_mark_settled(text[]), public.pay_unsettled(uuid, uuid) from authenticated;
grant execute on function public.pay_mark_settled(text[]), public.pay_unsettled(uuid, uuid) to service_role;
