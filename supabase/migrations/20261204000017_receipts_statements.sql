-- Step 26 (4 Dec 2026): receipts and statements, straight from the records.
--   * A receipt for every payment (contribution) and every payout. A member sees their own; officials see
--     every receipt in their chama.
--   * My statement for any period: payments in, payouts received, late penalties, group goal payments.
--   * A chama statement for officials: every payment and payout in the group for the period.
-- Read-only: nothing here changes money.

create function app.full_name(p_user uuid) returns text language sql stable set search_path = '' as $$
  select coalesce(nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), 'A member') from public.profiles p where p.id = p_user;
$$;

create function app.receipt_no(p_prefix text, p_id uuid) returns text language sql immutable set search_path = '' as $$
  select p_prefix || '-' || upper(substr(replace(p_id::text, '-', ''), 1, 10));
$$;

-- One receipt. p_kind: 'payment' (a contribution) or 'payout'.
create function public.receipt(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.require_user(); c public.contributions; po public.payouts; ch public.chamas; cy public.cycles;
        rd public.rounds; pi public.payment_intents; sent record; got timestamptz;
begin
  if p_kind = 'payment' then
    select * into c from public.contributions x where x.id = p_id;
    if c.id is null or not (c.member_id = u or app.is_official(c.chama_id)) then raise exception 'not_allowed' using errcode = '42501'; end if;
    select * into ch from public.chamas x where x.id = c.chama_id;
    select * into cy from public.cycles x where x.id = c.cycle_id;
    select * into rd from public.rounds x where x.id = cy.round_id;
    select * into pi from public.payment_intents x where x.contribution_id = c.id;
    return jsonb_build_object(
      'kind', 'payment', 'number', app.receipt_no('RC', c.id), 'chama', ch.name, 'chama_code', ch.code, 'currency', c.currency,
      'amount', c.amount_minor, 'fee', pi.fee_minor, 'total', pi.total_minor, 'method', c.method, 'reference', c.reference,
      'status', c.status::text, 'at', c.created_at, 'member', app.full_name(c.member_id),
      'recorded_by', case when c.recorded_by = c.member_id and pi.id is not null then null else app.full_name(c.recorded_by) end,
      'in_app', pi.id is not null, 'turn', cy.turn, 'round', rd.number, 'turn_receiver', app.full_name(cy.recipient_id));
  elsif p_kind = 'payout' then
    select * into po from public.payouts x where x.id = p_id;
    if po.id is null or not (po.recipient_id = u or app.is_official(po.chama_id)) then raise exception 'not_allowed' using errcode = '42501'; end if;
    select * into ch from public.chamas x where x.id = po.chama_id;
    select * into cy from public.cycles x where x.id = po.cycle_id;
    select * into rd from public.rounds x where x.id = cy.round_id;
    select t.at, substr(t.reason, 6) as ref, t.actor_id into sent from public.payout_transitions t
     where t.payout_id = po.id and t.to_state = 'processing' and t.reason like 'sent:%' order by t.at desc limit 1;
    select t.at into got from public.payout_transitions t where t.payout_id = po.id and t.to_state = 'successful' order by t.at desc limit 1;
    return jsonb_build_object(
      'kind', 'payout', 'number', app.receipt_no('PR', po.id), 'chama', ch.name, 'chama_code', ch.code, 'currency', ch.currency,
      'amount', po.net_minor, 'gross', po.gross_minor, 'fee', po.fee_minor, 'payout_ref', po.reference, 'status', po.state::text,
      'member', app.full_name(po.recipient_id), 'turn', cy.turn, 'round', rd.number, 'size', rd.size, 'contribution', rd.contribution_minor,
      'sent_at', sent.at, 'sent_ref', nullif(sent.ref, ''), 'sent_by', case when sent.actor_id is null then null else app.full_name(sent.actor_id) end,
      'received_at', got, 'attempts', po.attempts,
      'approved_by', coalesce((select jsonb_agg(app.full_name(a.approver_id) order by a.at) from public.payout_approvals a where a.payout_id = po.id), '[]'::jsonb),
      'destination', (select a.masked from public.payout_accounts a where a.id = po.payout_account_id));
  end if;
  raise exception 'bad_kind' using errcode = 'P0001';
end $$;

-- Lines of a statement. p_chama null = my statement across my chamas; set = the whole chama (officials only).
create function app.statement_lines(p_user uuid, p_chama uuid, p_from timestamptz, p_to timestamptz)
returns table (at timestamptz, chama_id uuid, chama_name text, currency char(3), kind text, item_id uuid, amount_minor bigint,
               direction text, who text, reference text, status text, turn int, method text)
language sql stable set search_path = '' as $$
  with chamas as (
    select ch.* from public.chamas ch
     where (p_chama is null and exists (select 1 from public.chama_members m where m.chama_id = ch.id and m.user_id = p_user))
        or ch.id = p_chama
  )
  -- contributions paid in
  select c.created_at, ch.id, ch.name, c.currency, 'payment', c.id, c.amount_minor, 'in', app.full_name(c.member_id),
         c.reference, c.status::text, cy.turn, c.method
    from public.contributions c join chamas ch on ch.id = c.chama_id join public.cycles cy on cy.id = c.cycle_id
   where (p_chama is not null or c.member_id = p_user) and c.created_at >= p_from and c.created_at < p_to
  union all
  -- payouts received (completed or on their way)
  select coalesce((select max(t.at) from public.payout_transitions t where t.payout_id = po.id and t.to_state = 'successful'), po.updated_at),
         ch.id, ch.name, ch.currency, 'payout', po.id, po.net_minor, 'out', app.full_name(po.recipient_id), po.reference, po.state::text, cy.turn, null
    from public.payouts po join chamas ch on ch.id = po.chama_id join public.cycles cy on cy.id = po.cycle_id
   where (p_chama is not null or po.recipient_id = p_user)
     and po.state in ('successful', 'awaiting_recipient', 'failed', 'under_review')
     and po.updated_at >= p_from and po.updated_at < p_to
  union all
  -- late penalties paid
  select p.settled_at, ch.id, ch.name, p.currency, 'penalty', p.id, p.amount_minor, 'in', app.full_name(p.member_id), p.reference, p.status, cy.turn, p.method
    from public.member_penalties p join chamas ch on ch.id = p.chama_id join public.cycles cy on cy.id = p.cycle_id
   where (p_chama is not null or p.member_id = p_user) and p.status = 'paid' and p.settled_at >= p_from and p.settled_at < p_to
  union all
  -- group goal payments confirmed
  select e.decided_at, ch.id, ch.name, ch.currency, 'goal', e.id, e.amount_minor, 'in', app.full_name(e.member_id), e.reference, g.name, null, null
    from public.chama_goal_entries e join public.chama_goals g on g.id = e.goal_id join chamas ch on ch.id = e.chama_id
   where (p_chama is not null or e.member_id = p_user) and e.status = 'confirmed' and e.decided_at >= p_from and e.decided_at < p_to;
$$;

create function public.my_statement(p_from date, p_to date)
returns table (at timestamptz, chama_id uuid, chama_name text, currency char(3), kind text, item_id uuid, amount_minor bigint,
               direction text, who text, reference text, status text, turn int, method text)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin
  if p_to < p_from or p_to - p_from > 3700 then raise exception 'bad_period' using errcode = 'P0001'; end if;
  return query select * from app.statement_lines(u, null, p_from::timestamptz, (p_to + 1)::timestamptz) s order by s.at desc limit 2000;
end $$;

create function public.chama_statement(p_chama uuid, p_from date, p_to date)
returns table (at timestamptz, chama_id uuid, chama_name text, currency char(3), kind text, item_id uuid, amount_minor bigint,
               direction text, who text, reference text, status text, turn int, method text)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 3700 then raise exception 'bad_period' using errcode = 'P0001'; end if;
  return query select * from app.statement_lines(u, p_chama, p_from::timestamptz, (p_to + 1)::timestamptz) s order by s.at desc limit 5000;
end $$;

revoke all on function app.full_name(uuid), app.receipt_no(text, uuid),
                       app.statement_lines(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.receipt(text, uuid), public.my_statement(date, date), public.chama_statement(uuid, date, date) from public, anon;
grant execute on function public.receipt(text, uuid), public.my_statement(date, date), public.chama_statement(uuid, date, date) to authenticated;
