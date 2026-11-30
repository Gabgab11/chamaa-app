-- Step 17 (30 Nov 2026): group rules and roles.
-- The treasurer or chair can edit the rules (name, contribution, frequency, penalty, payout approval)
-- and give members roles. Every change is kept in an append-only history and members are told.
-- Country and currency never change after creation (money is recorded in that currency).

-- ---------- 1. One treasurer and at most one chair per chama ----------
create unique index if not exists one_treasurer_per_chama on public.chama_members (chama_id)
  where role = 'treasurer' and state in ('active', 'suspended');
create unique index if not exists one_chair_per_chama on public.chama_members (chama_id)
  where role = 'chair' and state in ('active', 'suspended');

-- ---------- 2. Change history (never edited or deleted) ----------
create table public.chama_changes (
  id       bigint generated always as identity primary key,
  chama_id uuid not null references public.chamas (id),
  actor    uuid not null references public.profiles (id),
  kind     text not null check (kind in ('rules', 'role')),
  detail   jsonb not null,
  at       timestamptz not null default now()
);
create index on public.chama_changes (chama_id, at desc);
alter table public.chama_changes enable row level security;
alter table public.chama_changes force row level security;
create policy member_changes on public.chama_changes for select to authenticated using (app.is_member(chama_id));
revoke all on public.chama_changes from anon, authenticated;
grant select on public.chama_changes to authenticated;

create function app.no_change_edits() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'history_is_append_only' using errcode = '42501';
end $$;
create trigger chama_changes_append_only before update or delete on public.chama_changes
  for each row execute function app.no_change_edits();

create function app.officials(p_chama uuid) returns int language sql stable set search_path = '' as $$
  select count(*)::int from public.chama_members m
   where m.chama_id = p_chama and m.state = 'active' and m.role in ('treasurer', 'chair');
$$;

-- ---------- 3. Edit the rules ----------
create function public.update_rules(p_chama uuid, p_name text, p_contribution_minor bigint, p_frequency public.frequency,
                                    p_penalty_minor bigint, p_approval public.approval_policy) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); ch public.chamas; nm text := trim(coalesce(p_name, '')); before jsonb; after jsonb; changed jsonb;
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  select * into ch from public.chamas c where c.id = p_chama for update;
  if char_length(nm) not between 1 and 40 then return 'bad_name'; end if;
  if p_contribution_minor is null or p_contribution_minor <= 0 or p_contribution_minor > 100000000000 then return 'bad_amount'; end if;
  if coalesce(p_penalty_minor, 0) < 0 or coalesce(p_penalty_minor, 0) > 100000000000 then return 'bad_amount'; end if;
  if p_approval = 'two' and app.officials(p_chama) < 2 then return 'needs_two_officials'; end if;
  before := jsonb_build_object('name', ch.name, 'contribution_minor', ch.contribution_minor, 'frequency', ch.frequency,
                               'penalty_minor', ch.penalty_minor, 'approval_policy', ch.approval_policy);
  after := jsonb_build_object('name', nm, 'contribution_minor', p_contribution_minor, 'frequency', p_frequency,
                              'penalty_minor', coalesce(p_penalty_minor, 0), 'approval_policy', p_approval);
  select coalesce(jsonb_object_agg(k, jsonb_build_object('from', before -> k, 'to', after -> k)), '{}'::jsonb) into changed
    from jsonb_object_keys(after) k where before -> k is distinct from after -> k;
  if changed = '{}'::jsonb then return 'no_change'; end if;
  update public.chamas c set name = nm, contribution_minor = p_contribution_minor, frequency = p_frequency,
                            penalty_minor = coalesce(p_penalty_minor, 0), approval_policy = p_approval
   where c.id = p_chama;
  insert into public.chama_changes (chama_id, actor, kind, detail) values (p_chama, u, 'rules', changed);
  insert into public.notices (user_id, kind, body)
    select m.user_id, 'alert', left('The rules of ' || nm || ' were updated. Open the chama to see what changed.', 240)
      from public.chama_members m where m.chama_id = p_chama and m.state = 'active' and m.user_id <> u;
  return 'updated';
end $$;

-- ---------- 4. Give a member a role ----------
-- Making someone treasurer hands the role over (the old treasurer becomes a member); same for chair.
-- The treasurer role can only move, never disappear. "2 officials" approval needs two officials.
create function public.set_role(p_chama uuid, p_user uuid, p_role public.member_role) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); cur public.member_role; st public.member_state; ch public.chamas;
        prev uuid; officials_after int;
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  select * into ch from public.chamas c where c.id = p_chama for update;
  select m.role, m.state into cur, st from public.chama_members m where m.chama_id = p_chama and m.user_id = p_user for update;
  if st is distinct from 'active' then return 'not_active'; end if;
  if cur = p_role then return 'no_change'; end if;
  if cur = 'treasurer' then return 'needs_treasurer'; end if;   -- make someone else treasurer instead

  if p_role in ('treasurer', 'chair') then
    select m.user_id into prev from public.chama_members m
     where m.chama_id = p_chama and m.role = p_role and m.state in ('active', 'suspended') and m.user_id <> p_user;
  end if;
  -- After the change, would "2 officials" approval still have two officials?
  officials_after := app.officials(p_chama)
    + case when p_role in ('treasurer', 'chair') and cur = 'member' then 1 else 0 end
    - case when p_role = 'member' and cur in ('treasurer', 'chair') then 1 else 0 end
    - case when prev is not null then 1 else 0 end;
  if ch.approval_policy = 'two' and officials_after < 2 then return 'policy_needs_two'; end if;

  if prev is not null then
    update public.chama_members m set role = 'member' where m.chama_id = p_chama and m.user_id = prev;
  end if;
  update public.chama_members m set role = p_role where m.chama_id = p_chama and m.user_id = p_user;

  insert into public.chama_changes (chama_id, actor, kind, detail)
    values (p_chama, u, 'role', jsonb_build_object('user', p_user, 'from', cur, 'to', p_role, 'replaced', prev));
  insert into public.notices (user_id, kind, body) values
    (p_user, 'alert', left(case p_role when 'treasurer' then 'You are now the treasurer of '
                                       when 'chair' then 'You are now the chair of '
                                       else 'You are now a member (no longer an official) of ' end || ch.name || '.', 240));
  if prev is not null and prev <> u then
    insert into public.notices (user_id, kind, body)
      values (prev, 'alert', left('You handed over the ' || p_role::text || ' role in ' || ch.name || '. You are now a member.', 240));
  end if;
  return 'updated';
end $$;

-- ---------- 5. Recent changes with names, for the chama page ----------
create function public.chama_history(p_chama uuid, p_limit int default 20)
returns table (at timestamptz, kind text, actor_first text, detail jsonb, target_first text)
language sql stable security definer set search_path = '' as $$
  select c.at, c.kind, pa.first_name, c.detail, pt.first_name
    from public.chama_changes c
    join public.profiles pa on pa.id = c.actor
    left join public.profiles pt on pt.id = (case when c.kind = 'role' then (c.detail ->> 'user')::uuid end)
   where c.chama_id = p_chama and app.is_member(p_chama)
   order by c.at desc
   limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

-- ---------- 6. my_chamas now also returns the late penalty ----------
drop function public.my_chamas();
create function public.my_chamas()
returns table (id uuid, name text, code text, country char(2), currency char(3), contribution_minor bigint,
               frequency public.frequency, approval_policy public.approval_policy, role public.member_role,
               state public.member_state, members int, pending int, joined_at timestamptz, penalty_minor bigint, officials int)
language sql stable security definer set search_path = '' as $$
  select ch.id, ch.name,
         case when m.state in ('active', 'suspended') then ch.code end,
         ch.country, ch.currency, ch.contribution_minor, ch.frequency, ch.approval_policy, m.role, m.state,
         (select count(*)::int from public.chama_members x where x.chama_id = ch.id and x.state in ('active', 'suspended')),
         case when m.state = 'active' and m.role in ('treasurer', 'chair')
              then (select count(*)::int from public.chama_members x where x.chama_id = ch.id and x.state = 'invited') else 0 end,
         m.joined_at, ch.penalty_minor, app.officials(ch.id)
    from public.chama_members m join public.chamas ch on ch.id = m.chama_id
   where m.user_id = auth.uid() and m.state in ('active', 'suspended', 'invited') and ch.active
   order by m.joined_at desc;
$$;

-- ---------- grants ----------
revoke all on function app.no_change_edits(), app.officials(uuid) from public, anon, authenticated;
revoke all on function public.update_rules(uuid, text, bigint, public.frequency, bigint, public.approval_policy),
                       public.set_role(uuid, uuid, public.member_role), public.chama_history(uuid, int),
                       public.my_chamas() from public, anon;
grant execute on function public.update_rules(uuid, text, bigint, public.frequency, bigint, public.approval_policy),
                          public.set_role(uuid, uuid, public.member_role), public.chama_history(uuid, int),
                          public.my_chamas() to authenticated;
