-- Step 20 (30 Nov 2026): personal and group goals.
-- Personal goals: each member makes their own and logs what they put aside (only they see them).
-- Group goals: the treasurer or chair sets one for the chama. Any member can add a payment towards it;
-- it counts once the treasurer or chair confirms the money arrived. Nothing is ever edited or deleted:
-- corrections are new lines.

-- ---------- personal goals ----------
alter table public.goals add column archived_at timestamptz;
create table public.goal_entries (
  id           bigint generated always as identity primary key,
  goal_id      uuid not null references public.goals (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  amount_minor bigint not null check (amount_minor <> 0 and abs(amount_minor) <= 100000000000),
  note         text check (char_length(note) <= 80),
  created_at   timestamptz not null default now()
);
create index on public.goal_entries (goal_id);
create trigger goal_entries_append_only before update on public.goal_entries for each row execute function app.forbid_change();
alter table public.goal_entries enable row level security;
create policy own_goal_entries on public.goal_entries for select to authenticated using (user_id = auth.uid());
revoke all on public.goal_entries from anon, authenticated;
grant select on public.goal_entries to authenticated;
-- goals are now changed only through the functions below (they check the amounts)
revoke insert, update, delete on public.goals from authenticated;

-- ---------- group goals ----------
create table public.chama_goals (
  id           uuid primary key default gen_random_uuid(),
  chama_id     uuid not null references public.chamas (id),
  name         text not null check (char_length(name) between 1 and 60),
  target_minor bigint not null check (target_minor > 0 and target_minor <= 100000000000),
  target_date  date not null,
  created_by   uuid not null references public.profiles (id),
  created_at   timestamptz not null default now(),
  closed_at    timestamptz
);
create index on public.chama_goals (chama_id);
create table public.chama_goal_entries (
  id           uuid primary key default gen_random_uuid(),
  goal_id      uuid not null references public.chama_goals (id),
  chama_id     uuid not null references public.chamas (id),
  member_id    uuid not null references public.profiles (id),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 100000000000),
  reference    text not null check (char_length(reference) between 4 and 40),
  status       text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  added_by     uuid not null references public.profiles (id),
  decided_by   uuid references public.profiles (id),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz
);
create index on public.chama_goal_entries (goal_id);
create unique index chama_goal_live_reference on public.chama_goal_entries (chama_id, reference) where status <> 'rejected';

-- Group goals: name/target/date fixed once made; only closed_at may be set (once).
create function app.guard_chama_goal() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'append_only: goals cannot be deleted' using errcode = 'P0001'; end if;
  if (new.chama_id, new.name, new.target_minor, new.target_date, new.created_by, new.created_at)
     is distinct from (old.chama_id, old.name, old.target_minor, old.target_date, old.created_by, old.created_at)
     or (old.closed_at is not null and new.closed_at is distinct from old.closed_at) then
    raise exception 'goal_immutable' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger chama_goals_guard before update or delete on public.chama_goals for each row execute function app.guard_chama_goal();
-- Entries: only pending -> confirmed/rejected, once.
create function app.guard_goal_entry() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'append_only: goal payments cannot be deleted' using errcode = 'P0001'; end if;
  if (new.goal_id, new.chama_id, new.member_id, new.amount_minor, new.reference, new.added_by, new.created_at)
     is distinct from (old.goal_id, old.chama_id, old.member_id, old.amount_minor, old.reference, old.added_by, old.created_at)
     or old.status <> 'pending' or new.status not in ('confirmed', 'rejected') then
    raise exception 'goal_entry_immutable' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger chama_goal_entries_guard before update or delete on public.chama_goal_entries for each row execute function app.guard_goal_entry();

alter table public.chama_goals enable row level security;
alter table public.chama_goal_entries enable row level security;
create policy member_chama_goals on public.chama_goals for select to authenticated using (app.is_member(chama_id));
create policy member_chama_goal_entries on public.chama_goal_entries for select to authenticated using (app.is_member(chama_id));
revoke all on public.chama_goals, public.chama_goal_entries from anon, authenticated;
grant select on public.chama_goals, public.chama_goal_entries to authenticated;

-- ---------- personal goal functions ----------
create function public.create_goal(p_name text, p_currency char(3), p_target_minor bigint, p_date date) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); nm text := trim(coalesce(p_name, ''));
begin
  if char_length(nm) not between 1 and 60 then return 'bad_name'; end if;
  if p_target_minor is null or p_target_minor <= 0 or p_target_minor > 100000000000 then return 'bad_amount'; end if;
  if coalesce(p_currency, '') !~ '^[A-Z]{3}$' then return 'bad_currency'; end if;
  if p_date is null or p_date < current_date or p_date > current_date + 3650 then return 'bad_date'; end if;
  if (select count(*) from public.goals g where g.user_id = u and g.archived_at is null) >= 20 then return 'too_many'; end if;
  insert into public.goals (user_id, name, currency, target_minor, target_date) values (u, nm, p_currency, p_target_minor, p_date);
  return 'created';
end $$;

-- Positive = put aside, negative = took out. The saved total never goes below zero.
create function public.add_to_goal(p_goal uuid, p_amount_minor bigint, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); g public.goals; saved bigint;
begin
  select * into g from public.goals x where x.id = p_goal and x.user_id = u for update;
  if g.id is null then return 'not_found'; end if;
  if g.archived_at is not null then return 'archived'; end if;
  if p_amount_minor is null or p_amount_minor = 0 or abs(p_amount_minor) > 100000000000 then return 'bad_amount'; end if;
  select coalesce(sum(e.amount_minor), 0) into saved from public.goal_entries e where e.goal_id = g.id;
  if saved + p_amount_minor < 0 then return 'below_zero'; end if;
  insert into public.goal_entries (goal_id, user_id, amount_minor, note) values (g.id, u, p_amount_minor, nullif(left(trim(coalesce(p_note, '')), 80), ''));
  if saved < g.target_minor and saved + p_amount_minor >= g.target_minor then
    insert into public.notices (user_id, kind, body) values (u, 'goal', left('Goal reached: ' || g.name || '. Well done!', 240));
  end if;
  return 'added';
end $$;

create function public.archive_goal(p_goal uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin
  update public.goals g set archived_at = now() where g.id = p_goal and g.user_id = u and g.archived_at is null;
  return case when found then 'archived' else 'not_found' end;
end $$;

-- ---------- group goal functions ----------
create function public.create_chama_goal(p_chama uuid, p_name text, p_target_minor bigint, p_date date) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); nm text := trim(coalesce(p_name, '')); ch public.chamas;
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  if char_length(nm) not between 1 and 60 then return 'bad_name'; end if;
  if p_target_minor is null or p_target_minor <= 0 or p_target_minor > 100000000000 then return 'bad_amount'; end if;
  if p_date is null or p_date < current_date or p_date > current_date + 3650 then return 'bad_date'; end if;
  if (select count(*) from public.chama_goals g where g.chama_id = p_chama and g.closed_at is null) >= 10 then return 'too_many'; end if;
  select * into ch from public.chamas c where c.id = p_chama;
  insert into public.chama_goals (chama_id, name, target_minor, target_date, created_by) values (p_chama, nm, p_target_minor, p_date, u);
  insert into public.notices (user_id, kind, body)
    select m.user_id, 'goal', left(ch.name || ' has a new group goal: ' || nm || ' (' || app.fmt(p_target_minor, ch.currency) || ' by ' || to_char(p_date, 'DD Mon YYYY') || ').', 240)
      from public.chama_members m where m.chama_id = p_chama and m.state = 'active' and m.user_id <> u;
  return 'created';
end $$;

-- A member adds their own payment (waits for confirmation); an official adding one confirms it at once.
create function public.add_chama_goal_payment(p_goal uuid, p_member uuid, p_amount_minor bigint, p_reference text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); g public.chama_goals; ref text; official boolean; who uuid := coalesce(p_member, u); ch public.chamas;
begin
  select * into g from public.chama_goals x where x.id = p_goal;
  if g.id is null or not exists (select 1 from public.chama_members m where m.chama_id = g.chama_id and m.user_id = u and m.state = 'active') then
    raise exception 'members_only' using errcode = '42501';
  end if;
  official := app.is_official(g.chama_id);
  if who <> u and not official then raise exception 'officials_only' using errcode = '42501'; end if;
  if not exists (select 1 from public.chama_members m where m.chama_id = g.chama_id and m.user_id = who and m.state = 'active') then return 'not_member'; end if;
  if g.closed_at is not null then return 'closed'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 100000000000 then return 'bad_amount'; end if;
  ref := upper(regexp_replace(trim(coalesce(p_reference, '')), '\s+', ' ', 'g'));
  if char_length(ref) not between 4 and 40 or ref !~ '^[A-Z0-9][A-Z0-9 ./_-]*$' then return 'bad_reference'; end if;
  if exists (select 1 from public.chama_goal_entries e where e.chama_id = g.chama_id and e.reference = ref and e.status <> 'rejected')
     or exists (select 1 from public.contributions c where c.chama_id = g.chama_id and c.reference = ref and c.status <> 'reversed') then
    return 'reference_used';
  end if;
  if (select count(*) from public.chama_goal_entries e where e.added_by = u and e.status = 'pending') >= 20 then return 'too_many'; end if;
  insert into public.chama_goal_entries (goal_id, chama_id, member_id, amount_minor, reference, status, added_by, decided_by, decided_at)
    values (g.id, g.chama_id, who, p_amount_minor, ref, case when official then 'confirmed' else 'pending' end, u,
            case when official then u end, case when official then now() end);
  if not official then
    select * into ch from public.chamas c where c.id = g.chama_id;
    insert into public.notices (user_id, kind, body)
      select m.user_id, 'goal', left(ch.name || ': ' || app.first_name(u) || ' added ' || app.fmt(p_amount_minor, ch.currency) || ' to ' || g.name || '. Please confirm it arrived.', 240)
        from public.chama_members m where m.chama_id = g.chama_id and m.state = 'active' and m.role in ('treasurer', 'chair');
    return 'pending';
  end if;
  if (select coalesce(sum(e.amount_minor), 0) from public.chama_goal_entries e where e.goal_id = g.id and e.status = 'confirmed') >= g.target_minor
     and (select coalesce(sum(e.amount_minor), 0) from public.chama_goal_entries e where e.goal_id = g.id and e.status = 'confirmed') - p_amount_minor < g.target_minor then
    select * into ch from public.chamas c where c.id = g.chama_id;
    insert into public.notices (user_id, kind, body)
      select m.user_id, 'goal', left(ch.name || ' reached its goal: ' || g.name || '!', 240)
        from public.chama_members m where m.chama_id = g.chama_id and m.state = 'active';
  end if;
  return 'confirmed';
end $$;

create function public.decide_chama_goal_payment(p_entry uuid, p_confirm boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); e public.chama_goal_entries; g public.chama_goals; ch public.chamas; before bigint;
begin
  select * into e from public.chama_goal_entries x where x.id = p_entry for update;
  if e.id is null or not app.is_official(e.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  if e.status <> 'pending' then return 'not_waiting'; end if;
  select * into g from public.chama_goals x where x.id = e.goal_id;
  select * into ch from public.chamas c where c.id = e.chama_id;
  select coalesce(sum(x.amount_minor), 0) into before from public.chama_goal_entries x where x.goal_id = g.id and x.status = 'confirmed';
  update public.chama_goal_entries x set status = case when p_confirm then 'confirmed' else 'rejected' end, decided_by = u, decided_at = now() where x.id = e.id;
  insert into public.notices (user_id, kind, body) values (e.member_id, 'goal', left(ch.name || ': your ' || app.fmt(e.amount_minor, ch.currency) || ' towards ' || g.name
    || case when p_confirm then ' was confirmed.' else ' was not confirmed. Talk to your treasurer.' end, 240));
  if p_confirm and before < g.target_minor and before + e.amount_minor >= g.target_minor then
    insert into public.notices (user_id, kind, body)
      select m.user_id, 'goal', left(ch.name || ' reached its goal: ' || g.name || '!', 240)
        from public.chama_members m where m.chama_id = e.chama_id and m.state = 'active';
  end if;
  return case when p_confirm then 'confirmed' else 'rejected' end;
end $$;

create function public.close_chama_goal(p_goal uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare g public.chama_goals;
begin
  select * into g from public.chama_goals x where x.id = p_goal;
  if g.id is null or not app.is_official(g.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  if g.closed_at is not null then return 'closed'; end if;
  if exists (select 1 from public.chama_goal_entries e where e.goal_id = g.id and e.status = 'pending') then return 'has_pending'; end if;
  update public.chama_goals x set closed_at = now() where x.id = g.id;
  return 'closed';
end $$;

-- Personal goals plus the group goals of every chama I'm in, with exact totals.
create function public.my_goals()
returns table (id uuid, kind text, name text, currency char(3), target_minor bigint, saved_minor bigint, mine_minor bigint,
               pending_minor bigint, target_date date, chama_id uuid, chama_name text, closed boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, 'personal', g.name, g.currency, g.target_minor,
         coalesce((select sum(e.amount_minor) from public.goal_entries e where e.goal_id = g.id), 0)::bigint,
         coalesce((select sum(e.amount_minor) from public.goal_entries e where e.goal_id = g.id), 0)::bigint,
         0::bigint, g.target_date, null::uuid, null::text, false
    from public.goals g where g.user_id = auth.uid() and g.archived_at is null
  union all
  select g.id, 'group', g.name, ch.currency, g.target_minor,
         coalesce((select sum(e.amount_minor) from public.chama_goal_entries e where e.goal_id = g.id and e.status = 'confirmed'), 0)::bigint,
         coalesce((select sum(e.amount_minor) from public.chama_goal_entries e where e.goal_id = g.id and e.status = 'confirmed' and e.member_id = auth.uid()), 0)::bigint,
         coalesce((select sum(e.amount_minor) from public.chama_goal_entries e where e.goal_id = g.id and e.status = 'pending'), 0)::bigint,
         g.target_date, ch.id, ch.name, g.closed_at is not null
    from public.chama_goals g join public.chamas ch on ch.id = g.chama_id
   where exists (select 1 from public.chama_members m where m.chama_id = g.chama_id and m.user_id = auth.uid() and m.state in ('active', 'suspended'))
     and (g.closed_at is null or g.closed_at > now() - interval '30 days')
  order by 2 desc, 9;
$$;

-- Payments towards a group goal (members see them all), or my own personal goal's lines.
create function public.goal_lines(p_goal uuid)
returns table (id text, first_name text, amount_minor bigint, reference text, status text, created_at timestamptz, can_decide boolean)
language sql stable security definer set search_path = '' as $$
  select e.id::text, null::text, e.amount_minor, e.note, 'confirmed', e.created_at, false
    from public.goal_entries e where e.goal_id = p_goal and e.user_id = auth.uid()
  union all
  select e.id::text, app.first_name(e.member_id), e.amount_minor, e.reference, e.status, e.created_at,
         e.status = 'pending' and app.is_official(e.chama_id)
    from public.chama_goal_entries e where e.goal_id = p_goal and app.is_member(e.chama_id)
  order by 6 desc
  limit 100;
$$;

-- ---------- grants ----------
revoke all on function app.guard_chama_goal(), app.guard_goal_entry() from public, anon, authenticated;
revoke all on function public.create_goal(text, char, bigint, date), public.add_to_goal(uuid, bigint, text), public.archive_goal(uuid),
                       public.create_chama_goal(uuid, text, bigint, date), public.add_chama_goal_payment(uuid, uuid, bigint, text),
                       public.decide_chama_goal_payment(uuid, boolean), public.close_chama_goal(uuid), public.my_goals(), public.goal_lines(uuid)
                  from public, anon;
grant execute on function public.create_goal(text, char, bigint, date), public.add_to_goal(uuid, bigint, text), public.archive_goal(uuid),
                          public.create_chama_goal(uuid, text, bigint, date), public.add_chama_goal_payment(uuid, uuid, bigint, text),
                          public.decide_chama_goal_payment(uuid, boolean), public.close_chama_goal(uuid), public.my_goals(), public.goal_lines(uuid)
                     to authenticated;

-- ---------- step 21: what needs the treasurer's attention ----------
create function public.treasurer_overview(p_chama uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'join_requests', (select count(*) from public.chama_members m where m.chama_id = p_chama and m.state = 'invited'),
    'swaps_to_approve', (select count(*) from public.payout_swaps s where s.chama_id = p_chama and s.status = 'accepted'),
    'goal_payments', (select count(*) from public.chama_goal_entries e where e.chama_id = p_chama and e.status = 'pending'),
    'unsettled', (select count(*) from public.contributions c join public.cycles cy on cy.id = c.cycle_id
                   where c.chama_id = p_chama and c.status = 'successful' and cy.closed_at is null),
    'open_disputes', (select count(*) from public.disputes d where d.chama_id = p_chama and d.status = 'open'),
    'alerts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'severity', a.severity, 'detail', a.detail, 'created_at', a.created_at)
                                order by a.created_at desc), '[]'::jsonb)
                 from public.money_alerts a where a.chama_id = p_chama and a.resolved_at is null),
    'collected_all', (select coalesce(sum(c.amount_minor), 0) from public.contributions c where c.chama_id = p_chama and c.status in ('successful', 'settled', 'available')),
    'paid_out_all', (select coalesce(sum(p.net_minor), 0) from public.payouts p where p.chama_id = p_chama and p.state = 'successful'),
    'held_now', (select coalesce(sum(l.debit_minor - l.credit_minor), 0) from public.ledger_lines l join public.ledger_accounts a on a.id = l.account_id
                  where a.chama_id = p_chama and a.kind in ('treasurer_held', 'pool_settled'))
  );
end $$;
revoke all on function public.treasurer_overview(uuid) from public, anon;
grant execute on function public.treasurer_overview(uuid) to authenticated;
