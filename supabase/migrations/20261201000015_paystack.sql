-- Step 23 (1 Dec 2026): members pay their contribution with M-Pesa or card through Paystack.
--
-- Agreed with the user:
--   * The money goes straight to the chama's OWN account (a Paystack subaccount). The platform never holds it.
--   * The member pays the Paystack fee on top, shown before paying, so the chama receives the exact contribution
--     and the rotation maths stays exact.
--   * A paid charge becomes a normal contribution record (method mpesa/card, the Paystack reference as its
--     reference), matched to the member and turn automatically.
--   * Changing where a chama's money goes is risky, so every member is told and a new account only receives
--     money after 48 hours.
-- Everything that touches Paystack runs on the app's server with the secret key; these functions check and record.

-- ---------- where each chama's money goes ----------
create table public.chama_settlements (
  id              uuid primary key default gen_random_uuid(),
  chama_id        uuid not null references public.chamas (id),
  subaccount_code text not null check (subaccount_code ~ '^ACCT_[A-Za-z0-9]{6,40}$'),
  bank_name       text not null check (char_length(bank_name) between 2 and 80),
  account_masked  text not null check (char_length(account_masked) between 4 and 40),
  account_name    text check (char_length(account_name) <= 120),
  added_by        uuid not null references public.profiles (id),
  added_at        timestamptz not null default now(),
  active_from     timestamptz not null default now() + interval '48 hours',
  replaced_at     timestamptz
);
create unique index one_current_settlement on public.chama_settlements (chama_id) where replaced_at is null;
create trigger chama_settlements_guard before delete on public.chama_settlements for each row execute function app.forbid_change();
alter table public.chama_settlements enable row level security;
alter table public.chama_settlements force row level security;
create policy member_settlements on public.chama_settlements for select to authenticated using (app.is_member(chama_id));
revoke all on public.chama_settlements from anon, authenticated;
grant select (id, chama_id, bank_name, account_masked, account_name, added_at, active_from, replaced_at) on public.chama_settlements to authenticated;

-- ---------- one row per payment attempt ----------
create table public.payment_intents (
  id              uuid primary key default gen_random_uuid(),
  reference       text not null unique check (reference ~ '^MC-[A-Z0-9-]{10,40}$'),
  chama_id        uuid not null references public.chamas (id),
  cycle_id        uuid not null references public.cycles (id),
  member_id       uuid not null references public.profiles (id),
  channel         text not null check (channel in ('mpesa', 'card')),
  amount_minor    bigint not null check (amount_minor > 0),
  fee_minor       bigint not null check (fee_minor >= 0),
  total_minor     bigint not null check (total_minor = amount_minor + fee_minor),
  currency        char(3) not null,
  subaccount_code text not null,
  status          text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refund_needed')),
  contribution_id uuid references public.contributions (id),
  provider_id     text,
  created_at      timestamptz not null default now(),
  decided_at      timestamptz
);
create index on public.payment_intents (member_id, created_at desc);
create trigger payment_intents_guard before delete on public.payment_intents for each row execute function app.forbid_change();
alter table public.payment_intents enable row level security;
alter table public.payment_intents force row level security;
create policy own_intents on public.payment_intents for select to authenticated using (member_id = auth.uid());
revoke all on public.payment_intents from anon, authenticated;
grant select (id, reference, chama_id, cycle_id, channel, amount_minor, fee_minor, total_minor, currency, status, created_at, decided_at)
  on public.payment_intents to authenticated;

-- ---------- the fee the member pays on top ----------
-- Paystack Kenya: M-Pesa 1.5%, cards up to 3.8% (international). Fee is set so that after Paystack takes its
-- percentage of the total, the chama still receives the full contribution: fee = ceil(c * r / (1 - r)).
-- Rates are in basis points; integer maths only.
create function app.pay_fee(p_amount bigint, p_channel text) returns bigint language sql immutable set search_path = '' as $$
  select case p_channel
    when 'mpesa' then ((p_amount * 150) + (10000 - 150) - 1) / (10000 - 150)
    when 'card'  then ((p_amount * 380) + (10000 - 380) - 1) / (10000 - 380)
  end;
$$;

-- What's left to pay for a member in a cycle, and whether the chama can take payments yet.
create function app.pay_check(p_user uuid, p_cycle uuid) returns jsonb language plpgsql stable set search_path = '' as $$
declare cy public.cycles; owed bigint; ch public.chamas; s public.chama_settlements; k text;
begin
  select * into cy from public.cycles c where c.id = p_cycle;
  if cy.id is null then return jsonb_build_object('ok', false, 'reason', 'no_cycle'); end if;
  if not exists (select 1 from public.chama_members m where m.chama_id = cy.chama_id and m.user_id = p_user and m.state in ('active', 'suspended')) then
    return jsonb_build_object('ok', false, 'reason', 'not_member');
  end if;
  select * into ch from public.chamas c where c.id = cy.chama_id;
  if cy.closed_at is not null then return jsonb_build_object('ok', false, 'reason', 'cycle_closed'); end if;
  select d.owed_minor into owed from public.cycle_dues d where d.cycle_id = p_cycle and d.member_id = p_user;
  if owed is null then return jsonb_build_object('ok', false, 'reason', 'not_due'); end if;
  owed := owed - app.paid_minor(p_cycle, p_user);
  if owed <= 0 then return jsonb_build_object('ok', false, 'reason', 'paid'); end if;
  select x.status into k from public.kyc_records x where x.user_id = p_user;
  if coalesce(k, 'none') <> 'verified' then return jsonb_build_object('ok', false, 'reason', 'verify_identity_first'); end if;
  if ch.currency <> 'KES' then return jsonb_build_object('ok', false, 'reason', 'currency_not_supported'); end if;
  select * into s from public.chama_settlements x where x.chama_id = cy.chama_id and x.replaced_at is null;
  if s.id is null then return jsonb_build_object('ok', false, 'reason', 'no_group_account'); end if;
  if s.active_from > now() then return jsonb_build_object('ok', false, 'reason', 'group_account_on_hold', 'from', s.active_from); end if;
  return jsonb_build_object('ok', true, 'left', owed, 'currency', ch.currency, 'chama_id', ch.id, 'chama_name', ch.name, 'subaccount', s.subaccount_code);
end $$;

-- ---------- for the signed-in member ----------
-- Everything I still owe across my chamas, with the fee for each way of paying.
create function public.my_dues()
returns table (chama_id uuid, chama_name text, cycle_id uuid, turn int, due_at timestamptz, recipient_first text, currency char(3),
               left_minor bigint, can_pay boolean, reason text, fee_mpesa bigint, fee_card bigint, hold_until timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.require_user(); r record; chk jsonb; lft bigint;
begin
  for r in
    select c.id cy, c.chama_id, ch.name, c.turn, c.due_at, c.recipient_id, ch.currency, d.owed_minor
      from public.cycle_dues d join public.cycles c on c.id = d.cycle_id join public.chamas ch on ch.id = c.chama_id
     where d.member_id = u and c.closed_at is null
     order by c.due_at
  loop
    lft := r.owed_minor - app.paid_minor(r.cy, u);
    continue when lft <= 0;
    chk := app.pay_check(u, r.cy);
    chama_id := r.chama_id; chama_name := r.name; cycle_id := r.cy; turn := r.turn; due_at := r.due_at;
    recipient_first := app.first_name(r.recipient_id); currency := r.currency; left_minor := lft;
    can_pay := (chk ->> 'ok')::boolean; reason := chk ->> 'reason';
    fee_mpesa := app.pay_fee(lft, 'mpesa'); fee_card := app.pay_fee(lft, 'card');
    hold_until := (chk ->> 'from')::timestamptz;
    return next;
  end loop;
end $$;

create function public.pay_status(p_reference text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('status', i.status, 'amount', i.amount_minor, 'total', i.total_minor, 'currency', i.currency, 'chama_id', i.chama_id)
                     from public.payment_intents i where i.reference = p_reference and i.member_id = auth.uid()), jsonb_build_object('status', 'unknown'));
$$;

-- The chama's payment account as members see it (masked).
create function public.chama_settlement(p_chama uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not app.is_member(p_chama) then null else coalesce((
    select jsonb_build_object('bank', s.bank_name, 'masked', s.account_masked, 'name', s.account_name, 'active_from', s.active_from, 'added_at', s.added_at)
      from public.chama_settlements s where s.chama_id = p_chama and s.replaced_at is null), '{}'::jsonb) end;
$$;

-- ---------- for the app's server only (secret key) ----------
-- May this person set the chama's payment account?
create function public.pay_can_set_account(p_user uuid, p_chama uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.chama_members m where m.chama_id = p_chama and m.user_id = p_user and m.state = 'active' and m.role in ('treasurer', 'chair')) then 'officials_only'
    when (select c.currency from public.chamas c where c.id = p_chama) <> 'KES' then 'currency_not_supported'
    when exists (select 1 from public.chama_settlements s where s.chama_id = p_chama and s.added_at > now() - interval '1 day') then 'changed_recently'
    else 'ok' end;
$$;

create function public.pay_save_account(p_user uuid, p_chama uuid, p_code text, p_bank text, p_masked text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare ch public.chamas; first boolean;
begin
  if public.pay_can_set_account(p_user, p_chama) <> 'ok' then return public.pay_can_set_account(p_user, p_chama); end if;
  select * into ch from public.chamas c where c.id = p_chama for update;
  first := not exists (select 1 from public.chama_settlements s where s.chama_id = p_chama);
  update public.chama_settlements s set replaced_at = now() where s.chama_id = p_chama and s.replaced_at is null;
  insert into public.chama_settlements (chama_id, subaccount_code, bank_name, account_masked, account_name, added_by, active_from)
    values (p_chama, p_code, left(p_bank, 80), left(p_masked, 40), left(p_name, 120), p_user,
            case when first then now() else now() + interval '48 hours' end);
  insert into public.chama_changes (chama_id, actor, kind, detail)
    values (p_chama, p_user, 'rules', jsonb_build_object('payment_account', jsonb_build_object('to', p_bank || ' ' || p_masked)));
  insert into public.notices (user_id, kind, body)
    select m.user_id, 'alert', left(ch.name || ': ' || app.first_name(p_user) || ' set the group''s payment account to ' || p_bank || ' ' || p_masked || '.'
             || case when first then '' else ' For safety it receives money from 48 hours from now. If you didn''t expect this, tell your chair.' end, 240)
      from public.chama_members m where m.chama_id = p_chama and m.state = 'active';
  return case when first then 'saved' else 'saved_on_hold' end;
end $$;

-- Start a payment: the amount is decided here (what's left to pay), never by the app.
create function public.pay_open(p_user uuid, p_cycle uuid, p_channel text, p_reference text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare chk jsonb; lft bigint; fee bigint; cy public.cycles;
begin
  if p_channel not in ('mpesa', 'card') then return jsonb_build_object('ok', false, 'reason', 'bad_channel'); end if;
  if (select count(*) from public.payment_intents i where i.member_id = p_user and i.created_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  chk := app.pay_check(p_user, p_cycle);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  lft := (chk ->> 'left')::bigint;
  fee := app.pay_fee(lft, p_channel);
  select * into cy from public.cycles c where c.id = p_cycle;
  insert into public.payment_intents (reference, chama_id, cycle_id, member_id, channel, amount_minor, fee_minor, total_minor, currency, subaccount_code)
    values (p_reference, cy.chama_id, p_cycle, p_user, p_channel, lft, fee, lft + fee, chk ->> 'currency', chk ->> 'subaccount');
  return jsonb_build_object('ok', true, 'reference', p_reference, 'amount', lft, 'fee', fee, 'total', lft + fee,
                            'currency', chk ->> 'currency', 'subaccount', chk ->> 'subaccount', 'chama_name', chk ->> 'chama_name');
end $$;

-- Paystack confirmed the charge (signature checked and the transaction re-verified by the server).
-- Turns it into the member's contribution. Safe to call more than once.
create function public.pay_settle(p_reference text, p_paid_total bigint, p_currency text, p_provider_id text, p_channel text) returns text
language plpgsql security definer set search_path = '' as $$
declare i public.payment_intents; ch public.chamas; owed bigint; paid bigint; v uuid; method text;
begin
  select * into i from public.payment_intents x where x.reference = p_reference for update;
  if i.id is null then return 'unknown'; end if;
  if i.status = 'paid' then return 'already'; end if;
  if i.status = 'refund_needed' then return 'refund_needed'; end if;
  if p_paid_total <> i.total_minor or upper(p_currency) <> i.currency then
    update public.payment_intents x set status = 'refund_needed', provider_id = p_provider_id, decided_at = now() where x.id = i.id;
    insert into public.money_alerts (chama_id, kind, severity, dedupe_key, detail)
      values (i.chama_id, 'payment_mismatch', 'high', 'paystack:' || p_reference, left('Paystack payment ' || p_reference || ' was ' || p_paid_total || ' ' || p_currency || ', expected ' || i.total_minor || ' ' || i.currency || '. Not recorded.', 400));
    return 'mismatch';
  end if;
  select * into ch from public.chamas c where c.id = i.chama_id;
  select d.owed_minor into owed from public.cycle_dues d where d.cycle_id = i.cycle_id and d.member_id = i.member_id for update;
  paid := app.paid_minor(i.cycle_id, i.member_id);
  if owed is null or paid + i.amount_minor > owed
     or exists (select 1 from public.cycles c where c.id = i.cycle_id and c.closed_at is not null) then
    -- e.g. two payments for the same turn, or the treasurer recorded cash meanwhile: never over-record; flag for a refund
    update public.payment_intents x set status = 'refund_needed', provider_id = p_provider_id, decided_at = now() where x.id = i.id;
    insert into public.money_alerts (chama_id, kind, severity, dedupe_key, detail)
      values (i.chama_id, 'overpayment', 'high', 'paystack:' || p_reference, left(app.first_name(i.member_id) || ' paid ' || app.fmt(i.amount_minor, i.currency) || ' by Paystack (' || p_reference || ') but had nothing left to pay for this turn. Refund it from Paystack.', 400));
    insert into public.notices (user_id, kind, body)
      values (i.member_id, 'pay', left(ch.name || ': your payment of ' || app.fmt(i.total_minor, i.currency) || ' arrived after this turn was already paid. Your treasurer will refund it.', 240));
    return 'refund_needed';
  end if;
  method := case when coalesce(p_channel, i.channel) = 'card' then 'card' else 'mpesa' end;
  insert into public.contributions (chama_id, cycle_id, member_id, amount_minor, currency, method, reference, status, recorded_by, idempotency_key)
    values (i.chama_id, i.cycle_id, i.member_id, i.amount_minor, i.currency, method, i.reference, 'successful', i.member_id, 'paystack:' || i.reference)
    returning id into v;
  perform app.post(i.chama_id, 'contribution', 'contrib:' || v, app.account(i.chama_id, 'treasurer_held'),
                   app.account(i.chama_id, 'member_receivable', i.member_id), i.amount_minor, 'contributions', v, i.member_id);
  update public.payment_intents x set status = 'paid', contribution_id = v, provider_id = p_provider_id, decided_at = now() where x.id = i.id;
  insert into public.notices (user_id, kind, body) values (i.member_id, 'pay', left(
    ch.name || ': your payment of ' || app.fmt(i.amount_minor, i.currency) || ' was received. '
    || case when paid + i.amount_minor = owed then 'You''ve paid in full for this turn.'
            else app.fmt(owed - paid - i.amount_minor, i.currency) || ' left to pay.' end, 240));
  insert into public.notices (user_id, kind, body)
    select m.user_id, 'pay', left(ch.name || ': ' || app.first_name(i.member_id) || ' paid ' || app.fmt(i.amount_minor, i.currency) || ' by ' || case when method = 'card' then 'card' else 'M-Pesa' end || ' (recorded automatically).', 240)
      from public.chama_members m where m.chama_id = i.chama_id and m.state = 'active' and m.role in ('treasurer', 'chair') and m.user_id <> i.member_id;
  return 'paid';
end $$;

create function public.pay_failed(p_reference text) returns text
language sql security definer set search_path = '' as $$
  update public.payment_intents x set status = 'failed', decided_at = now() where x.reference = p_reference and x.status = 'pending' returning 'failed';
$$;

-- ---------- grants ----------
revoke all on function app.pay_fee(bigint, text), app.pay_check(uuid, uuid) from public, anon, authenticated;
revoke all on function public.my_dues(), public.pay_status(text), public.chama_settlement(uuid) from public, anon;
grant execute on function public.my_dues(), public.pay_status(text), public.chama_settlement(uuid) to authenticated;
revoke all on function public.pay_can_set_account(uuid, uuid), public.pay_save_account(uuid, uuid, text, text, text, text),
                       public.pay_open(uuid, uuid, text, text), public.pay_settle(text, bigint, text, text, text), public.pay_failed(text)
                  from public, anon, authenticated;
grant execute on function public.pay_can_set_account(uuid, uuid), public.pay_save_account(uuid, uuid, text, text, text, text),
                          public.pay_open(uuid, uuid, text, text), public.pay_settle(text, bigint, text, text, text), public.pay_failed(text)
                     to service_role;
