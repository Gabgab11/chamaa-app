-- Steps 18 and 19 (30 Nov 2026): contribution records, payout rotation, swaps and approvals.
--
-- The money rule, agreed with the client:
--   * A rotation ("round") is fixed when it starts: who is in it, their turn order, and the contribution.
--   * Every round member pays the round's contribution every cycle, including that cycle's receiver.
--   * The receiver of a cycle gets exactly contribution x round size. Over a full round each member
--     pays in exactly what they get back. No rounding: integers in minor units only.
--   * A payout waits until every member has paid their full share and the money is confirmed.
--   * New members and rule changes (contribution) take effect from the next round, so the sums
--     inside a round can never drift.
--   * Two members can swap turns: A asks, B accepts, then the treasurer or chair approves.

-- ---------- 1. Rounds and the fixed turn order ----------
create table public.rounds (
  id                 uuid primary key default gen_random_uuid(),
  chama_id           uuid not null references public.chamas (id),
  number             int not null check (number >= 1),
  contribution_minor bigint not null check (contribution_minor > 0),
  size               int not null check (size >= 2),
  started_at         timestamptz not null default now(),
  ended_at           timestamptz,
  unique (chama_id, number)
);
create unique index one_open_round on public.rounds (chama_id) where ended_at is null;

create table public.round_members (
  round_id uuid not null references public.rounds (id),
  user_id  uuid not null references public.profiles (id),
  turn     int not null check (turn >= 1),
  primary key (round_id, user_id),
  constraint round_turn_unique unique (round_id, turn) deferrable initially immediate
);

-- Rounds: only ended_at may be set (once). Turn order: only the turn may change (swaps).
create function app.guard_round() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'append_only: rounds cannot be deleted' using errcode = 'P0001'; end if;
  if (new.chama_id, new.number, new.contribution_minor, new.size, new.started_at)
     is distinct from (old.chama_id, old.number, old.contribution_minor, old.size, old.started_at)
     or (old.ended_at is not null and new.ended_at is distinct from old.ended_at) then
    raise exception 'round_immutable' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger rounds_guard before update or delete on public.rounds for each row execute function app.guard_round();

create function app.guard_round_member() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'append_only: round members cannot be deleted' using errcode = 'P0001'; end if;
  if (new.round_id, new.user_id) is distinct from (old.round_id, old.user_id) then
    raise exception 'round_member_immutable' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger round_members_guard before update or delete on public.round_members for each row execute function app.guard_round_member();

alter table public.cycles add column round_id uuid references public.rounds (id), add column turn int check (turn >= 1);
create unique index one_cycle_per_turn on public.cycles (round_id, turn) where round_id is not null;

-- ---------- 2. What each member owes in a cycle (fixed when the cycle opens) ----------
create table public.cycle_dues (
  cycle_id   uuid not null references public.cycles (id),
  chama_id   uuid not null references public.chamas (id),
  member_id  uuid not null references public.profiles (id),
  owed_minor bigint not null check (owed_minor > 0),
  primary key (cycle_id, member_id)
);
create trigger cycle_dues_append_only before update or delete on public.cycle_dues for each row execute function app.forbid_change();

-- A reversed payment's reference (M-Pesa code) may be recorded again correctly; a live one never twice.
alter table public.contributions drop constraint if exists contributions_chama_id_reference_key;
create unique index contributions_live_reference on public.contributions (chama_id, reference) where status <> 'reversed';

-- ---------- 3. Swaps ----------
create table public.payout_swaps (
  id          uuid primary key default gen_random_uuid(),
  chama_id    uuid not null references public.chamas (id),
  round_id    uuid not null references public.rounds (id),
  requester   uuid not null references public.profiles (id),
  partner     uuid not null references public.profiles (id),
  status      text not null default 'asked' check (status in ('asked', 'accepted', 'swapped', 'declined', 'rejected', 'cancelled', 'expired')),
  decided_by  uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (requester <> partner)
);
create unique index one_open_swap_each on public.payout_swaps (round_id, requester) where status in ('asked', 'accepted');
create index on public.payout_swaps (chama_id, created_at desc);

alter table public.chama_changes drop constraint if exists chama_changes_kind_check;
alter table public.chama_changes add constraint chama_changes_kind_check check (kind in ('rules', 'role', 'swap'));

-- ---------- 4. Payout accounts: the full number is kept out of reach of the API ----------
create table app.payout_account_numbers (
  account_id uuid primary key references public.payout_accounts (id),
  number     text not null,
  bank_name  text
);
alter table app.payout_account_numbers enable row level security;
alter table app.payout_account_numbers force row level security;
revoke all on app.payout_account_numbers from public, anon, authenticated;

-- ---------- 5. RLS and grants for the new tables ----------
alter table public.rounds enable row level security;
alter table public.round_members enable row level security;
alter table public.cycle_dues enable row level security;
alter table public.payout_swaps enable row level security;
create policy member_rounds on public.rounds for select to authenticated using (app.is_member(chama_id));
create policy member_round_members on public.round_members for select to authenticated
  using (exists (select 1 from public.rounds r where r.id = round_id and app.is_member(r.chama_id)));
create policy member_dues on public.cycle_dues for select to authenticated using (app.is_member(chama_id));
create policy member_swaps on public.payout_swaps for select to authenticated using (app.is_member(chama_id));
revoke all on public.rounds, public.round_members, public.cycle_dues, public.payout_swaps from anon, authenticated;
grant select on public.rounds, public.round_members, public.cycle_dues, public.payout_swaps to authenticated;

-- ---------- 6. Helpers ----------
-- Amount as people read it: "KSh 3,000" / "NGN 2,500.50".
create function app.fmt(p_minor bigint, p_currency char(3)) returns text language sql immutable set search_path = '' as $$
  select case when p_currency = 'KES' then 'KSh' else p_currency::text end || ' ' ||
         regexp_replace(to_char(p_minor / 100.0, 'FM999,999,999,999,990.00'), '\.00$', '');
$$;

-- Paid so far by one member in one cycle (reversed and failed payments never count).
create function app.paid_minor(p_cycle uuid, p_member uuid, p_settled_only boolean default false) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(c.amount_minor), 0)::bigint from public.contributions c
   where c.cycle_id = p_cycle and c.member_id = p_member
     and c.status = any (case when p_settled_only then array['settled', 'available']::public.payment_status[]
                              else array['successful', 'settled', 'available']::public.payment_status[] end);
$$;

create function app.first_name(p_user uuid) returns text language sql stable set search_path = '' as $$
  select coalesce(nullif(trim(p.first_name), ''), 'A member') from public.profiles p where p.id = p_user;
$$;

create function app.step(p_frequency public.frequency) returns interval language sql immutable set search_path = '' as $$
  select case p_frequency when 'weekly' then interval '7 days' when 'fortnightly' then interval '14 days' else interval '1 month' end;
$$;

-- ---------- 7. Open the next cycle (starts a new round when the last one is complete) ----------
drop function public.open_cycle(uuid, timestamptz);
create function public.open_cycle(p_chama uuid, p_due timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); ch public.chamas; rd public.rounds; n int; t int; rec uuid; cyc uuid;
        m record; cnt int; gross bigint;
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  select * into ch from public.chamas c where c.id = p_chama for update;
  if exists (select 1 from public.cycles c where c.chama_id = p_chama and c.closed_at is null) then
    raise exception 'cycle_already_open' using errcode = 'P0001';
  end if;
  if p_due is null or p_due <= now() then raise exception 'due_in_past' using errcode = 'P0001'; end if;
  if p_due > now() + interval '400 days' then raise exception 'due_too_far' using errcode = 'P0001'; end if;

  select * into rd from public.rounds r where r.chama_id = p_chama and r.ended_at is null;
  if rd.id is not null and (select count(*) from public.cycles c where c.round_id = rd.id) >= rd.size then
    update public.rounds r set ended_at = now() where r.id = rd.id;
    rd := null;
  end if;

  if rd.id is null then
    select count(*) into cnt from public.chama_members cm where cm.chama_id = p_chama and cm.state = 'active';
    if cnt < 2 then raise exception 'need_two_members' using errcode = 'P0001'; end if;
    insert into public.rounds (chama_id, number, contribution_minor, size)
      values (p_chama, (select coalesce(max(r.number), 0) + 1 from public.rounds r where r.chama_id = p_chama), ch.contribution_minor, cnt)
      returning * into rd;
    insert into public.round_members (round_id, user_id, turn)
      select rd.id, cm.user_id, row_number() over (order by cm.rotation_pos)
        from public.chama_members cm where cm.chama_id = p_chama and cm.state = 'active';
  end if;

  -- every round member must still be in the chama, or the pot would be short
  if exists (select 1 from public.round_members rm
               left join public.chama_members cm on cm.chama_id = p_chama and cm.user_id = rm.user_id
              where rm.round_id = rd.id and coalesce(cm.state, 'left') not in ('active', 'suspended')) then
    raise exception 'round_member_left' using errcode = 'P0001';
  end if;

  t := (select count(*) from public.cycles c where c.round_id = rd.id) + 1;
  select rm.user_id into rec from public.round_members rm where rm.round_id = rd.id and rm.turn = t;
  if rec is null then raise exception 'no_recipient' using errcode = 'P0001'; end if;
  -- any swap still waiting that involves this turn's receiver can't happen any more
  update public.payout_swaps s set status = 'expired', updated_at = now()
   where s.round_id = rd.id and s.status in ('asked', 'accepted') and rec in (s.requester, s.partner);

  select coalesce(max(c.number), 0) + 1 into n from public.cycles c where c.chama_id = p_chama;
  insert into public.cycles (chama_id, number, due_at, recipient_id, round_id, turn)
    values (p_chama, n, p_due, rec, rd.id, t) returning id into cyc;

  for m in select rm.user_id from public.round_members rm where rm.round_id = rd.id loop
    insert into public.cycle_dues (cycle_id, chama_id, member_id, owed_minor) values (cyc, p_chama, m.user_id, rd.contribution_minor);
    perform app.post(p_chama, 'cycle_open', 'open:' || cyc || ':' || m.user_id,
                     app.account(p_chama, 'member_receivable', m.user_id), app.account(p_chama, 'pool_commitments'),
                     rd.contribution_minor, 'cycles', cyc, u);
  end loop;

  gross := rd.contribution_minor * rd.size;   -- exact: everyone in the round pays the same amount
  insert into public.payouts (chama_id, cycle_id, recipient_id, gross_minor, reference)
    values (p_chama, cyc, rec, gross,
            'PO-' || upper(left(regexp_replace(ch.name, '[^A-Za-z]', '', 'g') || 'XXX', 3)) || '-' || to_char(now(), 'YYYY') || '-'
              || lpad(n::text, 2, '0') || '-' || upper(substr(encode(extensions.gen_random_bytes(2), 'hex'), 1, 4)));

  insert into public.notices (user_id, kind, body)
    select rm.user_id, 'remind',
           left(ch.name || ': pay ' || app.fmt(rd.contribution_minor, ch.currency) || ' by ' || to_char(p_due, 'DD Mon') || '. '
                || case when rm.user_id = rec then 'This turn''s payout of ' || app.fmt(gross, ch.currency) || ' is yours.'
                        else 'This turn''s payout goes to ' || app.first_name(rec) || '.' end, 240)
      from public.round_members rm where rm.round_id = rd.id;
  return cyc;
end $$;

-- Same, with an answer the app can show instead of an error.
create function public.start_cycle(p_chama uuid, p_due timestamptz) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform public.open_cycle(p_chama, p_due);
  return 'opened';
exception when sqlstate 'P0001' then
  return case when sqlerrm in ('cycle_already_open', 'due_in_past', 'due_too_far', 'need_two_members', 'round_member_left', 'no_recipient')
              then sqlerrm else 'failed' end;
end $$;

-- ---------- 8. Record a payment (record-only: the treasurer or chair saw the money arrive) ----------
drop function public.record_contribution(uuid, uuid, bigint, text, text, text);
create function public.record_contribution(p_cycle uuid, p_member uuid, p_amount_minor bigint, p_method text, p_reference text, p_idempotency_key text)
returns text language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); cy public.cycles; ch public.chamas; owed bigint; paid bigint; v uuid; ref text;
begin
  select * into cy from public.cycles c where c.id = p_cycle;
  if cy.id is null then return 'no_cycle'; end if;
  if not app.is_official(cy.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 2 and 80 then return 'failed'; end if;
  if exists (select 1 from public.contributions c where c.idempotency_key = p_idempotency_key) then return 'duplicate'; end if;
  if cy.closed_at is not null then return 'cycle_closed'; end if;
  -- lock this member's line so two quick taps can't both pass the "not more than owed" check
  select d.owed_minor into owed from public.cycle_dues d where d.cycle_id = p_cycle and d.member_id = p_member for update;
  if owed is null then return 'not_due'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 then return 'bad_amount'; end if;
  if p_method is null or p_method not in ('mpesa', 'card', 'bank', 'cash', 'other') then return 'bad_method'; end if;
  ref := upper(regexp_replace(trim(coalesce(p_reference, '')), '\s+', ' ', 'g'));
  if char_length(ref) not between 4 and 40 or ref !~ '^[A-Z0-9][A-Z0-9 ./_-]*$' then return 'bad_reference'; end if;
  if exists (select 1 from public.contributions c where c.chama_id = cy.chama_id and c.reference = ref and c.status <> 'reversed') then
    return 'reference_used';
  end if;
  paid := app.paid_minor(p_cycle, p_member);
  if paid + p_amount_minor > owed then return 'over_amount'; end if;

  select * into ch from public.chamas c where c.id = cy.chama_id;
  insert into public.contributions (chama_id, cycle_id, member_id, amount_minor, currency, method, reference, status, recorded_by, idempotency_key)
    values (cy.chama_id, p_cycle, p_member, p_amount_minor, ch.currency, p_method, ref, 'successful', u, p_idempotency_key)
    returning id into v;
  perform app.post(cy.chama_id, 'contribution', 'contrib:' || v, app.account(cy.chama_id, 'treasurer_held'),
                   app.account(cy.chama_id, 'member_receivable', p_member), p_amount_minor, 'contributions', v, u);
  insert into public.notices (user_id, kind, body) values (p_member, 'pay', left(
    ch.name || ': your payment of ' || app.fmt(p_amount_minor, ch.currency) || ' was recorded. '
    || case when paid + p_amount_minor = owed then 'You''ve paid in full for this turn.'
            else app.fmt(owed - paid - p_amount_minor, ch.currency) || ' left to pay.' end, 240));
  return 'recorded';
end $$;

-- Confirm every recorded payment of a cycle is in the group's account, in one tap.
create function public.confirm_cycle_settled(p_cycle uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare cy public.cycles; c record; n int := 0;
begin
  select * into cy from public.cycles x where x.id = p_cycle;
  if cy.id is null or not app.is_official(cy.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  for c in select x.id from public.contributions x where x.cycle_id = p_cycle and x.status = 'successful' order by x.created_at loop
    perform public.confirm_settled(c.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- 9. Eligibility: exact amounts, per member ----------
create or replace function public.payout_eligibility(p_payout uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare po public.payouts; ch public.chamas; cy public.cycles; acc public.payout_accounts; k public.kyc_records; pr public.profiles;
        rd public.rounds; due_n int; short_paid int; short_settled int; owed_total bigint; disputes int; done int;
        entitled uuid; checks jsonb; ok boolean;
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
    jsonb_build_object('key', 'within_entitlement', 'ok', rd.id is not null and po.gross_minor = owed_total and owed_total = rd.contribution_minor * rd.size)
  );
  select bool_and((x ->> 'ok')::boolean) into ok from jsonb_array_elements(checks) x;
  return jsonb_build_object('ok', coalesce(ok, false), 'checked_at', now(), 'checks', checks);
end $$;

-- ---------- 10. Recipient confirms: close the cycle, and the round on its last turn ----------
create or replace function public.confirm_payout_received(p_payout uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); po public.payouts; cy public.cycles; rd public.rounds; ch public.chamas;
begin
  select * into po from public.payouts p where p.id = p_payout for update;
  if po.id is null then raise exception 'no_payout' using errcode = 'P0001'; end if;
  if po.recipient_id <> u then raise exception 'recipient_only' using errcode = '42501'; end if;
  if po.state = 'successful' then return; end if;
  if po.state <> 'awaiting_recipient' then raise exception 'not_sent_yet' using errcode = 'P0001'; end if;
  select * into ch from public.chamas c where c.id = po.chama_id;
  perform app.post(po.chama_id, 'payout_completed', 'done:' || po.id, app.account(po.chama_id, 'payout_payable', po.recipient_id),
                   app.account(po.chama_id, 'pool_settled'), po.net_minor, 'payouts', po.id, u);
  if po.fee_minor > 0 then
    perform app.post(po.chama_id, 'payout_fee', 'fee:' || po.id, app.account(po.chama_id, 'payout_payable', po.recipient_id),
                     app.account(po.chama_id, 'fees'), po.fee_minor, 'payouts', po.id, u);
  end if;
  perform app.set_actor(u, 'recipient confirmed');
  update public.payouts p set state = 'successful' where p.id = po.id;
  update public.cycles c set closed_at = now() where c.id = po.cycle_id returning * into cy;
  select * into rd from public.rounds r where r.id = cy.round_id;
  if rd.id is not null and cy.turn >= rd.size then
    update public.rounds r set ended_at = now() where r.id = rd.id and r.ended_at is null;
  end if;
  insert into public.notices (user_id, kind, body)
    select m.user_id, 'payout', left(case when m.user_id = po.recipient_id
             then ch.name || ': you confirmed your payout of ' || app.fmt(po.net_minor, ch.currency) || '.'
             else ch.name || ': this turn''s payout to ' || app.first_name(po.recipient_id) || ' is complete.' end, 240)
      from public.chama_members m where m.chama_id = po.chama_id and m.state = 'active';
end $$;

-- ---------- 11. Payout accounts (M-Pesa or bank), always in the member's own verified name ----------
create function app.norm_name(p text) returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'));
$$;

create function public.add_payout_account(p_kind text, p_country char(2), p_holder text, p_number text, p_bank text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); pr public.profiles; k public.kyc_records; num text; holder text := trim(coalesce(p_holder, ''));
        bank text := nullif(trim(coalesce(p_bank, '')), ''); masked text; v uuid; full_name text; rev_name text;
begin
  select * into pr from public.profiles x where x.id = u;
  select * into k from public.kyc_records x where x.user_id = u;
  if coalesce(k.status, 'none') <> 'verified' then return 'verify_identity_first'; end if;
  if (select count(*) from public.payout_accounts a where a.user_id = u) >= 5 then return 'too_many'; end if;
  if (select count(*) from public.payout_accounts a where a.user_id = u and a.added_at > now() - interval '1 day') >= 2 then return 'too_many'; end if;
  full_name := app.norm_name(pr.first_name || ' ' || pr.last_name);
  rev_name := app.norm_name(pr.last_name || ' ' || pr.first_name);
  if app.norm_name(holder) not in (full_name, rev_name) then return 'name_mismatch'; end if;

  if p_kind = 'mpesa' then
    if upper(p_country) <> 'KE' then return 'bad_country'; end if;
    num := regexp_replace(coalesce(p_number, ''), '\D', '', 'g');
    if num ~ '^0[17]\d{8}$' then num := '254' || substr(num, 2); end if;
    if num ~ '^[17]\d{8}$' then num := '254' || num; end if;
    if num !~ '^254[17]\d{8}$' then return 'bad_number'; end if;
    masked := 'M-Pesa •••• ' || right(num, 4);
  elsif p_kind = 'bank' then
    num := upper(regexp_replace(coalesce(p_number, ''), '[\s-]', '', 'g'));
    if num !~ '^[A-Z0-9]{6,34}$' then return 'bad_number'; end if;
    if bank is null or char_length(bank) not between 2 and 60 then return 'bad_bank'; end if;
    masked := left(bank, 24) || ' •••• ' || right(num, 4);
  else
    return 'bad_kind';
  end if;
  if upper(p_country) !~ '^[A-Z]{2}$' then return 'bad_country'; end if;
  if exists (select 1 from public.payout_accounts a join app.payout_account_numbers n on n.account_id = a.id
              where a.user_id = u and a.kind = p_kind and n.number = num) then return 'already_added'; end if;

  update public.payout_accounts a set is_default = false where a.user_id = u and a.is_default;
  insert into public.payout_accounts (user_id, country, kind, holder_name, masked, verified, is_default)
    values (u, upper(p_country), p_kind, holder, masked, true, true) returning id into v;
  insert into app.payout_account_numbers (account_id, number, bank_name) values (v, num, bank);
  insert into public.notices (user_id, kind, body)
    values (u, 'alert', left('A payout account (' || masked || ') was added to your MyChamaa account. For your safety it can receive payouts after 48 hours.', 240));
  return 'added';
end $$;

create function public.my_payout_accounts()
returns table (id uuid, kind text, masked text, holder_name text, country char(2), is_default boolean, available_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.kind, a.masked, a.holder_name, a.country, a.is_default, a.changed_at + interval '48 hours'
    from public.payout_accounts a where a.user_id = auth.uid() order by a.added_at desc;
$$;

create function public.set_default_payout_account(p_account uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin
  if not exists (select 1 from public.payout_accounts a where a.id = p_account and a.user_id = u) then return 'not_found'; end if;
  update public.payout_accounts a set is_default = false where a.user_id = u and a.is_default and a.id <> p_account;
  update public.payout_accounts a set is_default = true where a.id = p_account;
  -- a payout that hasn't been authorised yet follows the member's new choice
  update public.payouts p set payout_account_id = p_account
   where p.recipient_id = u and p.state in ('scheduled', 'eligibility_check', 'awaiting_contributions', 'awaiting_settlement', 'reconciliation', 'awaiting_authorisation');
  return 'updated';
end $$;

-- Where to send an authorised payout (treasurer or chair, or the recipient). Nobody else sees the number.
create function public.payout_destination(p_payout uuid)
returns table (kind text, masked text, holder_name text, number text, bank_name text)
language plpgsql stable security definer set search_path = '' as $$
declare po public.payouts;
begin
  select * into po from public.payouts p where p.id = p_payout;
  if po.id is null or not (app.is_official(po.chama_id) or po.recipient_id = auth.uid()) then
    raise exception 'officials_only' using errcode = '42501';
  end if;
  if po.state not in ('authorised', 'processing', 'awaiting_recipient') then return; end if;
  return query select a.kind, a.masked, a.holder_name, n.number, n.bank_name
    from public.payout_accounts a join app.payout_account_numbers n on n.account_id = a.id where a.id = po.payout_account_id;
end $$;

-- ---------- 12. Swaps: A asks B, B accepts, an official approves ----------
create function app.open_round(p_chama uuid) returns public.rounds language sql stable set search_path = '' as $$
  select r.* from public.rounds r where r.chama_id = p_chama and r.ended_at is null;
$$;
-- Turns already opened in a round can't move.
create function app.turns_opened(p_round uuid) returns int language sql stable set search_path = '' as $$
  select count(*)::int from public.cycles c where c.round_id = p_round;
$$;

create function public.request_swap(p_chama uuid, p_partner uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); rd public.rounds; mine int; theirs int; opened int; ch public.chamas;
begin
  if not exists (select 1 from public.chama_members m where m.chama_id = p_chama and m.user_id = u and m.state = 'active') then
    raise exception 'members_only' using errcode = '42501';
  end if;
  if p_partner = u then return 'same_person'; end if;
  rd := app.open_round(p_chama);
  if rd.id is null then return 'no_round'; end if;
  select rm.turn into mine from public.round_members rm where rm.round_id = rd.id and rm.user_id = u;
  select rm.turn into theirs from public.round_members rm where rm.round_id = rd.id and rm.user_id = p_partner;
  if mine is null or theirs is null then return 'not_in_round'; end if;
  opened := app.turns_opened(rd.id);
  if mine <= opened or theirs <= opened then return 'turn_taken'; end if;
  if exists (select 1 from public.payout_swaps s where s.round_id = rd.id and s.status in ('asked', 'accepted')
               and (u in (s.requester, s.partner) or p_partner in (s.requester, s.partner))) then
    return 'pending_exists';
  end if;
  insert into public.payout_swaps (chama_id, round_id, requester, partner) values (p_chama, rd.id, u, p_partner);
  select * into ch from public.chamas c where c.id = p_chama;
  insert into public.notices (user_id, kind, body)
    values (p_partner, 'swap', left(ch.name || ': ' || app.first_name(u) || ' asks to swap payout turns with you (turn ' || mine || ' for your turn ' || theirs || ').', 240));
  return 'asked';
end $$;

create function app.do_swap(s public.payout_swaps, p_actor uuid) returns text language plpgsql set search_path = '' as $$
declare a int; b int; opened int; ch public.chamas;
begin
  select rm.turn into a from public.round_members rm where rm.round_id = s.round_id and rm.user_id = s.requester for update;
  select rm.turn into b from public.round_members rm where rm.round_id = s.round_id and rm.user_id = s.partner for update;
  opened := app.turns_opened(s.round_id);
  if a is null or b is null or a <= opened or b <= opened
     or exists (select 1 from public.rounds r where r.id = s.round_id and r.ended_at is not null) then
    update public.payout_swaps x set status = 'expired', decided_by = p_actor, updated_at = now() where x.id = s.id;
    return 'expired';
  end if;
  set constraints public.round_turn_unique deferred;
  update public.round_members rm set turn = b where rm.round_id = s.round_id and rm.user_id = s.requester;
  update public.round_members rm set turn = a where rm.round_id = s.round_id and rm.user_id = s.partner;
  set constraints public.round_turn_unique immediate;
  update public.payout_swaps x set status = 'swapped', decided_by = p_actor, updated_at = now() where x.id = s.id;
  select * into ch from public.chamas c where c.id = s.chama_id;
  insert into public.chama_changes (chama_id, actor, kind, detail)
    values (s.chama_id, p_actor, 'swap', jsonb_build_object( 'user', s.requester, 'partner', s.partner, 'turns', jsonb_build_array(a, b)));
  insert into public.notices (user_id, kind, body)
    select x, 'swap', left(ch.name || ': payout turns swapped. ' || app.first_name(s.requester) || ' is now turn ' || b || ', '
                            || app.first_name(s.partner) || ' is now turn ' || a || '.', 240)
      from unnest(array[s.requester, s.partner]) x;
  return 'swapped';
end $$;

-- The partner answers.
create function public.answer_swap(p_swap uuid, p_accept boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); s public.payout_swaps; ch public.chamas;
begin
  select * into s from public.payout_swaps x where x.id = p_swap for update;
  if s.id is null or s.partner <> u then raise exception 'partner_only' using errcode = '42501'; end if;
  if s.status <> 'asked' then return 'not_waiting'; end if;
  select * into ch from public.chamas c where c.id = s.chama_id;
  if not p_accept then
    update public.payout_swaps x set status = 'declined', decided_by = u, updated_at = now() where x.id = s.id;
    insert into public.notices (user_id, kind, body) values (s.requester, 'swap', left(ch.name || ': ' || app.first_name(u) || ' declined the turn swap.', 240));
    return 'declined';
  end if;
  update public.payout_swaps x set status = 'accepted', updated_at = now() where x.id = s.id;
  insert into public.notices (user_id, kind, body)
    select m.user_id, 'swap', left(ch.name || ': ' || app.first_name(s.requester) || ' and ' || app.first_name(u) || ' agreed to swap payout turns. Please approve or reject.', 240)
      from public.chama_members m where m.chama_id = s.chama_id and m.state = 'active' and m.role in ('treasurer', 'chair')
       and m.user_id not in (s.requester, s.partner);
  return 'accepted';
end $$;

-- An official approves. Someone in the swap can only approve it when no other official exists.
create function public.decide_swap(p_swap uuid, p_approve boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); s public.payout_swaps; others int; ch public.chamas;
begin
  select * into s from public.payout_swaps x where x.id = p_swap for update;
  if s.id is null or not app.is_official(s.chama_id) then raise exception 'officials_only' using errcode = '42501'; end if;
  if s.status <> 'accepted' then return 'not_waiting'; end if;
  if u in (s.requester, s.partner) then
    select count(*) into others from public.chama_members m
     where m.chama_id = s.chama_id and m.state = 'active' and m.role in ('treasurer', 'chair') and m.user_id not in (s.requester, s.partner);
    if others > 0 then return 'other_official'; end if;
  end if;
  if not p_approve then
    update public.payout_swaps x set status = 'rejected', decided_by = u, updated_at = now() where x.id = s.id;
    select * into ch from public.chamas c where c.id = s.chama_id;
    insert into public.notices (user_id, kind, body)
      select x, 'swap', left(ch.name || ': the turn swap was not approved.', 240) from unnest(array[s.requester, s.partner]) x;
    return 'rejected';
  end if;
  return app.do_swap(s, u);
end $$;

-- The requester can take it back while it's waiting.
create function public.cancel_swap(p_swap uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); s public.payout_swaps;
begin
  select * into s from public.payout_swaps x where x.id = p_swap for update;
  if s.id is null or s.requester <> u then raise exception 'requester_only' using errcode = '42501'; end if;
  if s.status not in ('asked', 'accepted') then return 'not_waiting'; end if;
  update public.payout_swaps x set status = 'cancelled', decided_by = u, updated_at = now() where x.id = s.id;
  return 'cancelled';
end $$;

create function public.chama_swaps(p_chama uuid)
returns table (id uuid, requester uuid, requester_first text, partner uuid, partner_first text, requester_turn int, partner_turn int,
               status text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.requester, app.first_name(s.requester), s.partner, app.first_name(s.partner),
         (select rm.turn from public.round_members rm where rm.round_id = s.round_id and rm.user_id = s.requester),
         (select rm.turn from public.round_members rm where rm.round_id = s.round_id and rm.user_id = s.partner),
         s.status, s.created_at
    from public.payout_swaps s
   where s.chama_id = p_chama and app.is_member(p_chama)
     and (s.status in ('asked', 'accepted') or s.updated_at > now() - interval '14 days')
   order by s.created_at desc limit 30;
$$;

-- ---------- 13. What members see ----------
-- The payout order with exact amounts. Opened turns show their real date; later turns an estimate.
create function public.payout_schedule(p_chama uuid)
returns table (round int, turn int, user_id uuid, first_name text, last_name text, amount_minor bigint,
               due_at timestamptz, estimated boolean, status text, payout_id uuid, payout_state public.payout_state)
language plpgsql stable security definer set search_path = '' as $$
declare rd public.rounds; ch public.chamas; last_c public.cycles;
begin
  if not app.is_member(p_chama) then raise exception 'members_only' using errcode = '42501'; end if;
  select * into ch from public.chamas c where c.id = p_chama;
  select * into rd from public.rounds r where r.chama_id = p_chama order by (r.ended_at is null) desc, r.number desc limit 1;
  if rd.id is null or (rd.ended_at is not null) then
    -- no round running: the next one as it would start now
    return query
      select coalesce(rd.number, 0) + 1, (row_number() over (order by m.rotation_pos))::int, m.user_id, p.first_name, p.last_name,
             ch.contribution_minor * (count(*) over ())::bigint, null::timestamptz, true, 'planned'::text, null::uuid, null::public.payout_state
        from public.chama_members m join public.profiles p on p.id = m.user_id
       where m.chama_id = p_chama and m.state = 'active'
       order by m.rotation_pos;
    return;
  end if;
  select * into last_c from public.cycles c where c.round_id = rd.id order by c.turn desc limit 1;
  return query
    select rd.number, rm.turn, rm.user_id, p.first_name, p.last_name, rd.contribution_minor * rd.size,
           coalesce(c.due_at, case when last_c.id is not null then last_c.due_at + app.step(ch.frequency) * (rm.turn - last_c.turn) end),
           c.id is null,
           case when po.state = 'successful' then 'paid' when c.id is not null then 'current' else 'upcoming' end,
           po.id, po.state
      from public.round_members rm
      join public.profiles p on p.id = rm.user_id
      left join public.cycles c on c.round_id = rd.id and c.turn = rm.turn
      left join public.payouts po on po.cycle_id = c.id
     where rm.round_id = rd.id
     order by rm.turn;
end $$;

-- The open cycle: who owes what, who has paid, and where the payout stands.
create function public.cycle_status(p_chama uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cy public.cycles; rd public.rounds; po public.payouts; ch public.chamas; dues jsonb; need int; have int;
begin
  if not app.is_member(p_chama) then raise exception 'members_only' using errcode = '42501'; end if;
  select * into ch from public.chamas c where c.id = p_chama;
  select * into cy from public.cycles c where c.chama_id = p_chama order by (c.closed_at is null) desc, c.number desc limit 1;
  if cy.id is null then return jsonb_build_object('cycle', null); end if;
  select * into rd from public.rounds r where r.id = cy.round_id;
  select * into po from public.payouts p where p.cycle_id = cy.id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', d.member_id, 'first_name', p.first_name, 'last_name', p.last_name, 'owed', d.owed_minor,
           'paid', app.paid_minor(d.cycle_id, d.member_id), 'settled', app.paid_minor(d.cycle_id, d.member_id, true),
           'status', case when app.paid_minor(d.cycle_id, d.member_id) >= d.owed_minor then 'paid'
                          when now() > cy.due_at then 'late'
                          when app.paid_minor(d.cycle_id, d.member_id) > 0 then 'part'
                          else 'due' end)
         order by rm.turn), '[]'::jsonb) into dues
    from public.cycle_dues d join public.profiles p on p.id = d.member_id
    left join public.round_members rm on rm.round_id = cy.round_id and rm.user_id = d.member_id
   where d.cycle_id = cy.id;
  need := case ch.approval_policy when 'two' then 2 when 'one' then 1 else 0 end;
  select count(*) into have from public.payout_approvals a where a.payout_id = po.id;
  return jsonb_build_object(
    'cycle', jsonb_build_object('id', cy.id, 'number', cy.number, 'round', rd.number, 'turn', cy.turn, 'size', rd.size,
                                'due_at', cy.due_at, 'closed', cy.closed_at is not null, 'contribution', rd.contribution_minor,
                                'recipient_id', cy.recipient_id, 'recipient_first', app.first_name(cy.recipient_id)),
    'dues', dues,
    'payout', case when po.id is null then null else jsonb_build_object(
      'id', po.id, 'state', po.state, 'gross', po.gross_minor, 'fee', po.fee_minor, 'net', po.net_minor, 'reference', po.reference,
      'eligibility', po.eligibility, 'approvals', have, 'needed', need,
      'approved_by_me', exists (select 1 from public.payout_approvals a where a.payout_id = po.id and a.approver_id = auth.uid())) end);
end $$;

-- Every payment recorded in a cycle (everyone in the chama can see them: nothing is hidden).
create function public.cycle_payments(p_cycle uuid)
returns table (id uuid, member_id uuid, first_name text, last_name text, amount_minor bigint, method text, reference text,
               status public.payment_status, recorded_by_first text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.member_id, p.first_name, p.last_name, c.amount_minor, c.method, c.reference, c.status, app.first_name(c.recorded_by), c.created_at
    from public.contributions c join public.profiles p on p.id = c.member_id join public.cycles cy on cy.id = c.cycle_id
   where c.cycle_id = p_cycle and app.is_member(cy.chama_id)
   order by c.created_at desc;
$$;

-- My own money in one chama: paid in, received, and this round in exact numbers.
create function public.my_money(p_chama uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.require_user(); rd public.rounds; paid_all bigint; got_all bigint; owed_round bigint; paid_round bigint; my_turn int; got_round bigint;
begin
  if not app.is_member(p_chama) then raise exception 'members_only' using errcode = '42501'; end if;
  select coalesce(sum(c.amount_minor), 0) into paid_all from public.contributions c
   where c.chama_id = p_chama and c.member_id = u and c.status in ('successful', 'settled', 'available');
  select coalesce(sum(p.net_minor), 0) into got_all from public.payouts p where p.chama_id = p_chama and p.recipient_id = u and p.state = 'successful';
  rd := app.open_round(p_chama);
  if rd.id is null then
    return jsonb_build_object('paid_all', paid_all, 'received_all', got_all, 'round', null);
  end if;
  select rm.turn into my_turn from public.round_members rm where rm.round_id = rd.id and rm.user_id = u;
  select coalesce(sum(d.owed_minor), 0) into owed_round from public.cycle_dues d join public.cycles c on c.id = d.cycle_id
   where c.round_id = rd.id and d.member_id = u;
  select coalesce(sum(c.amount_minor), 0) into paid_round from public.contributions c join public.cycles cy on cy.id = c.cycle_id
   where cy.round_id = rd.id and c.member_id = u and c.status in ('successful', 'settled', 'available');
  select coalesce(sum(p.net_minor), 0) into got_round from public.payouts p join public.cycles cy on cy.id = p.cycle_id
   where cy.round_id = rd.id and p.recipient_id = u and p.state = 'successful';
  return jsonb_build_object('paid_all', paid_all, 'received_all', got_all, 'round', jsonb_build_object(
    'number', rd.number, 'size', rd.size, 'contribution', rd.contribution_minor, 'my_turn', my_turn,
    'pot', rd.contribution_minor * rd.size,
    -- over the whole round each member pays contribution x size and receives the same once
    'round_total_to_pay', case when my_turn is null then 0 else rd.contribution_minor * rd.size end,
    'owed_so_far', owed_round, 'paid_so_far', paid_round, 'received', got_round, 'in_round', my_turn is not null));
end $$;

-- ---------- 14. Rule changes now say when they apply ----------
create or replace function public.update_rules(p_chama uuid, p_name text, p_contribution_minor bigint, p_frequency public.frequency,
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
    select m.user_id, 'alert', left('The rules of ' || nm || ' were updated.'
             || case when changed ? 'contribution_minor' and (app.open_round(p_chama)).id is not null
                     then ' The new contribution starts with the next rotation; this one stays at ' || app.fmt(ch.contribution_minor, ch.currency) || '.'
                     else ' Open the chama to see what changed.' end, 240)
      from public.chama_members m where m.chama_id = p_chama and m.state = 'active' and m.user_id <> u;
  return 'updated';
end $$;

-- ---------- grants ----------
revoke all on function app.guard_round(), app.guard_round_member(), app.fmt(bigint, char), app.paid_minor(uuid, uuid, boolean),
                       app.first_name(uuid), app.step(public.frequency), app.norm_name(text), app.open_round(uuid),
                       app.turns_opened(uuid), app.do_swap(public.payout_swaps, uuid) from public, anon, authenticated;
revoke all on function public.open_cycle(uuid, timestamptz), public.start_cycle(uuid, timestamptz),
                       public.record_contribution(uuid, uuid, bigint, text, text, text), public.confirm_cycle_settled(uuid),
                       public.add_payout_account(text, char, text, text, text), public.my_payout_accounts(),
                       public.set_default_payout_account(uuid), public.payout_destination(uuid),
                       public.request_swap(uuid, uuid), public.answer_swap(uuid, boolean), public.decide_swap(uuid, boolean),
                       public.cancel_swap(uuid), public.chama_swaps(uuid), public.payout_schedule(uuid), public.cycle_status(uuid),
                       public.cycle_payments(uuid), public.my_money(uuid), public.payout_eligibility(uuid),
                       public.confirm_payout_received(uuid), public.update_rules(uuid, text, bigint, public.frequency, bigint, public.approval_policy)
                  from public, anon;
grant execute on function public.open_cycle(uuid, timestamptz), public.start_cycle(uuid, timestamptz),
                          public.record_contribution(uuid, uuid, bigint, text, text, text), public.confirm_cycle_settled(uuid),
                          public.add_payout_account(text, char, text, text, text), public.my_payout_accounts(),
                          public.set_default_payout_account(uuid), public.payout_destination(uuid),
                          public.request_swap(uuid, uuid), public.answer_swap(uuid, boolean), public.decide_swap(uuid, boolean),
                          public.cancel_swap(uuid), public.chama_swaps(uuid), public.payout_schedule(uuid), public.cycle_status(uuid),
                          public.cycle_payments(uuid), public.my_money(uuid), public.payout_eligibility(uuid),
                          public.confirm_payout_received(uuid), public.update_rules(uuid, text, bigint, public.frequency, bigint, public.approval_policy)
                     to authenticated;
