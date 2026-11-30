-- Steps 18-19: contribution records, payout rotation, swaps, payout accounts. Exact amounts throughout.
\set ON_ERROR_STOP 1
create schema t;
create table t.results (n serial, name text, ok boolean, detail text);
create function t.ok(c boolean, name text, detail text default null) returns void language sql as $$ insert into t.results (name, ok, detail) values (name, coalesce(c, false), detail) $$;
create function t.as_user(uid uuid, q text) returns text language plpgsql as $$
declare st text;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then
    get stacked diagnostics st = returned_sqlstate;
    execute 'reset role';
    return st || ':' || sqlerrm;
  end;
  execute 'reset role';
  return '';
end $$;
create function t.val(uid uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  execute 'set local role authenticated';
  execute q into r;
  execute 'reset role';
  return r;
end $$;
grant usage on schema t to authenticated;
grant all on t.results to authenticated; grant usage on sequence t.results_n_seq to authenticated;

begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'amina@x.co', '{"first_name":"Amina","last_name":"Otieno","phone":"+254712000001","city":"Kisumu","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000b', 'brian@x.co', '{"first_name":"Brian","last_name":"Mwangi","phone":"+254712000002","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000c', 'chao@x.co',  '{"first_name":"Chao","last_name":"Wekesa","phone":"+254712000003","city":"Nakuru","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000d', 'dina@x.co',  '{"first_name":"Dina","last_name":"Achieng","phone":"+254712000004","city":"Mombasa","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000e', 'eli@x.co',   '{"first_name":"Eli","last_name":"Kamau","phone":"+254712000005","city":"Thika","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000f', 'faith@x.co', '{"first_name":"Faith","last_name":"Outsider","phone":"+254712000006","city":"Embu","country":"KE"}');
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set D '''00000000-0000-0000-0000-00000000000d'''
\set E '''00000000-0000-0000-0000-00000000000e'''
\set F '''00000000-0000-0000-0000-00000000000f'''

-- A makes a chama: KSh 3,000 (300000 minor units) weekly, auto approval
select t.as_user(:A, $$select public.create_chama('Umoja Savers','KE','KES',300000,'weekly',now()+interval '7 days')$$);
create temp table ids as select id as chama from public.chamas;
grant select on ids to authenticated;

select t.ok(t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '7 days')$$) = 'need_two_members', 'a one-person chama cannot start a rotation');
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :B::uuid, 2 from ids;
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :C::uuid, 3 from ids;
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :D::uuid, 4 from ids;

-- ---------- payout accounts ----------
select t.ok(t.val(:B, $$select public.add_payout_account('mpesa','KE','Brian Mwangi','0712000002')$$) = 'verify_identity_first', 'payout account needs a verified identity first');
update public.kyc_records set status = 'verified' where user_id in (:A::uuid, :B::uuid, :C::uuid, :D::uuid, :E::uuid);
select t.ok(t.val(:B, $$select public.add_payout_account('mpesa','KE','Someone Else','0712000002')$$) = 'name_mismatch', 'payout account must be in the member''s own name');
select t.ok(t.val(:B, $$select public.add_payout_account('mpesa','KE','Brian Mwangi','12345')$$) = 'bad_number', 'bad M-Pesa number refused');
select t.ok(t.val(:B, $$select public.add_payout_account('mpesa','UG','Brian Mwangi','0712000002')$$) = 'bad_country', 'M-Pesa only for Kenya');
select t.ok(t.val(:B, $$select public.add_payout_account('bank','KE','Brian Mwangi','0123456789', '')$$) = 'bad_bank', 'bank account needs the bank name');
select t.ok(t.val(:A, $$select public.add_payout_account('mpesa','KE','amina  OTIENO','0712 000 001')$$) = 'added', 'name match ignores case and spaces');
select t.ok(t.val(:B, $$select public.add_payout_account('mpesa','KE','Mwangi Brian','+254 712 000 002')$$) = 'added', 'name in either order is fine');
select t.ok(t.val(:B, $$select public.add_payout_account('mpesa','KE','Brian Mwangi','0712000002')$$) = 'already_added', 'same number twice refused');
select t.ok(t.val(:C, $$select public.add_payout_account('bank','KE','Chao Wekesa','0123-4567-89', 'Equity Bank')$$) = 'added', 'bank account added');
select t.ok(t.val(:D, $$select public.add_payout_account('mpesa','KE','Dina Achieng','0712000004')$$) = 'added', 'D adds M-Pesa');
select t.ok(t.val(:B, $$select masked from public.my_payout_accounts()$$) = 'M-Pesa •••• 0002', 'only the masked number is shown');
select t.ok(t.val(:C, $$select masked from public.my_payout_accounts()$$) = 'Equity Bank •••• 6789', 'bank shown masked');
select t.ok(t.val(:B, $$select count(*) from public.my_payout_accounts()$$) = '1', 'members only see their own accounts');
select t.ok(t.as_user(:B, $$select * from app.payout_account_numbers$$) like '42501%', 'full numbers are out of reach of the app');
select t.ok((select number from app.payout_account_numbers n join public.payout_accounts a on a.id = n.account_id where a.user_id = :B::uuid) = '254712000002', 'M-Pesa number stored in one standard form');
-- the 48-hour safety hold is tested in 01; here the accounts are old enough
update public.payout_accounts set changed_at = now() - interval '3 days', added_at = now() - interval '3 days';

-- ---------- round 1 starts ----------
select t.ok(t.as_user(:B, $$select public.start_cycle((select chama from ids), now() + interval '7 days')$$) like '42501%', 'ordinary member cannot start a cycle');
select t.ok(t.val(:A, $$select public.start_cycle((select chama from ids), now() - interval '1 hour')$$) = 'due_in_past', 'due date in the past refused');
select t.ok(t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '7 days')$$) = 'opened', 'treasurer starts the first cycle');
select t.ok(t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '8 days')$$) = 'cycle_already_open', 'only one open cycle at a time');
select t.ok((select size = 4 and contribution_minor = 300000 and number = 1 from public.rounds), 'round 1: 4 members at KSh 3,000');
select t.ok((select string_agg(p.first_name, ',' order by rm.turn) from public.round_members rm join public.profiles p on p.id = rm.user_id) = 'Amina,Brian,Chao,Dina', 'turn order follows the join order');
select t.ok((select gross_minor from public.payouts) = 1200000, 'payout = 4 x 3,000 = 12,000 exactly');
select t.ok((select count(*) = 4 and sum(owed_minor) = 1200000 from public.cycle_dues), 'each of the 4 owes 3,000 (including the receiver)');
select t.ok((select count(*) from public.notices where kind = 'remind' and body like 'Umoja Savers: pay KSh 3,000 by%') = 4, 'everyone is told what to pay');
select t.ok((select count(*) from public.notices where kind = 'remind' and body like '%payout of KSh 12,000 is yours.') = 1, 'the receiver is told the exact amount');
create temp table c1 as select c.id as cycle, p.id as payout from public.cycles c join public.payouts p on p.cycle_id = c.id;
grant select on c1 to authenticated;

-- ---------- recording payments ----------
select t.ok(t.as_user(:B, $$select public.record_contribution((select cycle from c1), auth.uid(), 300000, 'mpesa', 'QA1BBBBB', 'k1')$$) like '42501%', 'members cannot mark themselves as paid');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000b', 100000, 'mpesa', 'QA1B0001', 'k-b-1')$$) = 'recorded', 'part payment recorded');
select t.ok(t.val(:B, $$select d->>'status' from jsonb_array_elements(public.cycle_status((select chama from ids))->'dues') d where d->>'first_name' = 'Brian'$$) = 'part', 'shows as part-paid');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000b', 250000, 'mpesa', 'QA1B0002', 'k-b-2')$$) = 'over_amount', 'cannot pay more than owed (1,000 + 2,500 > 3,000)');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000b', 200000, 'mpesa', 'QA1B0001', 'k-b-3')$$) = 'reference_used', 'an M-Pesa code is used once');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000b', 200000, 'mpesa', 'ab', 'k-b-4')$$) = 'bad_reference', 'short reference refused');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000b', 0, 'mpesa', 'QA1B0009', 'k-b-5')$$) = 'bad_amount', 'zero refused');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000b', -5, 'mpesa', 'QA1B0009', 'k-b-5')$$) = 'bad_amount', 'negative refused');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000b', 1000, 'paypal', 'QA1B0009', 'k-b-6')$$) = 'bad_method', 'unknown method refused');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000e', 300000, 'mpesa', 'QA1E0001', 'k-e-1')$$) = 'not_due', 'someone not in the rotation owes nothing');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000b', 200000, 'mpesa', ' qa1b 0002 ', 'k-b-7')$$) = 'recorded', 'balance recorded (reference cleaned up)');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000b', 200000, 'mpesa', 'QA1B0002', 'k-b-7')$$) = 'duplicate', 'the same tap twice records once');
select t.ok((select sum(amount_minor) from public.contributions where member_id = :B::uuid) = 300000, 'B has paid exactly 3,000');
select t.ok((select body from public.notices where user_id = :B::uuid and kind = 'pay' order by created_at desc, id limit 1) like '%paid in full%'
         or exists (select 1 from public.notices where user_id = :B::uuid and body like '%You''ve paid in full for this turn.'), 'B is told they''ve paid in full');
select t.ok(exists (select 1 from public.notices where user_id = :B::uuid and body like '%KSh 2,000 left to pay.'), 'after the part payment B was told 2,000 is left');
select t.ok(t.val(:A, $$select public.advance_payout((select payout from c1))$$) = 'awaiting_contributions', 'payout waits for the others');
select t.ok((select eligibility->'checks'->5->>'detail' from public.payouts) = 'waiting:3', 'three members still to pay');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000a', 300000, 'cash', 'CASH-A-1', 'k-a-1')$$) = 'recorded', 'A pays (the receiver pays too)');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000c', 300000, 'bank', 'EQ-778812', 'k-c-1')$$) = 'recorded', 'C pays by bank');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000d', 299999, 'mpesa', 'QA1D0001', 'k-d-1')$$) = 'recorded', 'D pays 1 cent short');
select t.ok(t.val(:A, $$select public.advance_payout((select payout from c1))$$) = 'awaiting_contributions', 'one cent short still holds the payout');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000d', 1, 'mpesa', 'QA1D0002', 'k-d-2')$$) = 'recorded', 'D pays the last cent');
select t.ok(t.val(:A, $$select public.advance_payout((select payout from c1))$$) = 'awaiting_settlement', 'all paid: waits for the money to be confirmed in the account');
-- a mistake: reverse D's last cent, then the same code can be recorded again properly
select t.ok(t.as_user(:A, $$select public.reverse_contribution((select id from public.contributions where reference = 'QA1D0002'), 'typo')$$) = '', 'a payment can be reversed');
select t.ok(t.val(:D, $$select d->>'paid' from jsonb_array_elements(public.cycle_status((select chama from ids))->'dues') d where d->>'first_name' = 'Dina'$$) = '299999', 'reversed payment no longer counts');
select t.ok(t.val(:A, $$select public.record_contribution((select cycle from c1), '00000000-0000-0000-0000-00000000000d', 1, 'mpesa', 'QA1D0002', 'k-d-3')$$) = 'recorded', 'a reversed code can be recorded again');
select t.ok(t.val(:A, $$select public.confirm_cycle_settled((select cycle from c1))$$) = '6', 'one tap confirms the 6 live payments in the account');
select t.ok(t.val(:A, $$select public.confirm_cycle_settled((select cycle from c1))$$) = '0', 'confirming again changes nothing');

-- ---------- a rule change mid-round does not touch this round ----------
select t.ok(t.val(:A, $$select public.update_rules((select chama from ids), 'Umoja Savers', 500000, 'weekly', 0, 'auto')$$) = 'updated', 'contribution raised to 5,000');
select t.ok(exists (select 1 from public.notices where user_id = :B::uuid and body like '%new contribution starts with the next rotation; this one stays at KSh 3,000.'), 'members are told it starts next rotation');
select t.ok(t.val(:B, $$select string_agg(distinct amount_minor::text, ',') from public.payout_schedule((select chama from ids))$$) = '1200000', 'every turn in this round is still exactly 12,000');

-- ---------- a member who joins mid-round starts next round ----------
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :E::uuid, 5 from ids;
select t.ok(t.val(:E, $$select count(*) from public.payout_schedule((select chama from ids)) where user_id = auth.uid()$$) = '0', 'new member is not in the running round');
select t.ok(t.val(:E, $$select (public.my_money((select chama from ids))->'round'->>'in_round')$$) = 'false', 'new member sees they are not in this round yet');

-- ---------- pay out turn 1 ----------
select t.ok(t.val(:A, $$select public.advance_payout((select payout from c1))$$) = 'authorised', 'all checks pass: authorised');
select t.ok(t.as_user(:C, $$select * from public.payout_destination((select payout from c1))$$) like '42501%', 'other members cannot see where the money goes');
select t.ok(t.val(:A, $$select number from public.payout_destination((select payout from c1))$$) = '254712000001', 'treasurer sees the receiver''s M-Pesa number');
select t.as_user(:A, $$select public.mark_payout_sent((select payout from c1), 'QOUT0001')$$);
select t.ok(t.as_user(:A, $$select public.confirm_payout_received((select payout from c1))$$) = '', 'receiver confirms');
select t.ok((select net_minor from public.payouts where id = (select payout from c1)) = 1200000, 'receiver got exactly 12,000');
select t.ok(not exists (select 1 from public.account_balances where kind in ('member_receivable', 'payout_payable', 'pool_settled', 'treasurer_held', 'pool_commitments') and balance_minor <> 0), 'after turn 1 every balance is back to zero');

-- ---------- swaps ----------
select t.ok(t.val(:C, $$select public.request_swap((select chama from ids), '00000000-0000-0000-0000-00000000000c')$$) = 'same_person', 'cannot swap with yourself');
select t.ok(t.val(:C, $$select public.request_swap((select chama from ids), '00000000-0000-0000-0000-00000000000a')$$) = 'turn_taken', 'cannot swap with someone already paid');
select t.ok(t.val(:C, $$select public.request_swap((select chama from ids), '00000000-0000-0000-0000-00000000000e')$$) = 'not_in_round', 'cannot swap with someone not in this round');
select t.ok(t.val(:C, $$select public.request_swap((select chama from ids), '00000000-0000-0000-0000-00000000000d')$$) = 'asked', 'C (turn 3) asks D (turn 4) to swap');
create temp table sw as select id from public.payout_swaps;
grant select on sw to authenticated;
select t.ok(t.val(:D, $$select public.request_swap((select chama from ids), '00000000-0000-0000-0000-00000000000b')$$) = 'pending_exists', 'one open swap per person');
select t.ok(t.as_user(:B, $$select public.answer_swap((select id from sw), true)$$) like '42501%', 'only the person asked can answer');
select t.ok(t.val(:D, $$select public.answer_swap((select id from sw), true)$$) = 'accepted', 'D agrees');
select t.ok(t.as_user(:C, $$select public.decide_swap((select id from sw), true)$$) like '42501%', 'members cannot approve swaps');
select t.ok((select string_agg(p.first_name, ',' order by rm.turn) from public.round_members rm join public.profiles p on p.id = rm.user_id) = 'Amina,Brian,Chao,Dina', 'nothing moves before approval');
select t.ok(t.val(:A, $$select public.decide_swap((select id from sw), true)$$) = 'swapped', 'treasurer approves');
select t.ok((select string_agg(p.first_name, ',' order by rm.turn) from public.round_members rm join public.profiles p on p.id = rm.user_id) = 'Amina,Brian,Dina,Chao', 'turns swapped: Dina 3, Chao 4');
select t.ok(t.val(:A, $$select public.decide_swap((select id from sw), true)$$) = 'not_waiting', 'approving twice does nothing');
select t.ok((select count(*) from public.chama_changes where kind = 'swap') = 1, 'the swap is in the chama history');

-- helper: run one full turn (everyone pays, confirmed, paid out, receiver confirms)
create function t.run_turn(p_due interval) returns uuid language plpgsql as $$
declare ch uuid := (select chama from ids); cy uuid; po uuid; d record; r text; rec uuid;
begin
  r := t.val('00000000-0000-0000-0000-00000000000a', format($q$select public.start_cycle(%L, now() + %L::interval)$q$, ch, p_due));
  if r <> 'opened' then raise exception 'start failed: %', r; end if;
  select c.id, c.recipient_id into cy, rec from public.cycles c where c.chama_id = ch and c.closed_at is null;
  select p.id into po from public.payouts p where p.cycle_id = cy;
  for d in select member_id, owed_minor from public.cycle_dues where cycle_id = cy loop
    r := t.val('00000000-0000-0000-0000-00000000000a', format($q$select public.record_contribution(%L, %L, %s, 'mpesa', %L, %L)$q$,
              cy, d.member_id, d.owed_minor, 'R' || substr(md5(cy::text || d.member_id::text), 1, 9), md5(cy::text || d.member_id::text)));
    if r <> 'recorded' then raise exception 'record failed: %', r; end if;
  end loop;
  perform t.val('00000000-0000-0000-0000-00000000000a', format('select public.confirm_cycle_settled(%L)', cy));
  r := t.val('00000000-0000-0000-0000-00000000000a', format('select public.advance_payout(%L)', po));
  if r = 'awaiting_authorisation' then
    r := t.val('00000000-0000-0000-0000-00000000000d', format('select public.approve_payout(%L)', po));
  end if;
  if r <> 'authorised' then raise exception 'not authorised: %', r; end if;
  perform t.as_user('00000000-0000-0000-0000-00000000000a', format($q$select public.mark_payout_sent(%L, 'OUT')$q$, po));
  r := t.as_user(rec, format('select public.confirm_payout_received(%L)', po));
  if r <> '' then raise exception 'confirm failed: %', r; end if;
  return rec;
end $$;

select t.ok(t.run_turn('7 days') = :B::uuid, 'turn 2 pays Brian');
select t.ok((select p.gross_minor from public.payouts p join public.cycles c on c.id = p.cycle_id where c.turn = 2 and c.round_id = (select id from public.rounds where number = 1)) = 1200000, 'turn 2 is still 12,000 (not the new 5,000 rate)');
-- once a turn is open it can't be swapped
select t.ok(t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '21 days')$$) = 'opened', 'turn 3 opens');
select t.ok((select recipient_id from public.cycles where closed_at is null) = :D::uuid, 'turn 3 goes to Dina (after the swap)');
select t.ok(t.val(:C, $$select public.request_swap((select chama from ids), '00000000-0000-0000-0000-00000000000d')$$) = 'turn_taken', 'an opened turn cannot be swapped');
-- finish turn 3 by hand
create temp table c3 as select c.id as cycle, p.id as payout from public.cycles c join public.payouts p on p.cycle_id = c.id where c.closed_at is null;
grant select on c3 to authenticated;
select t.val(:A, format($q$select public.record_contribution((select cycle from c3), %L, 300000, 'mpesa', %L, %L)$q$, m, 'T3X' || right(m::text, 4), 't3' || m)) from (values (:A::uuid), (:B::uuid), (:C::uuid), (:D::uuid)) v(m);
select t.val(:A, $$select public.confirm_cycle_settled((select cycle from c3))$$);
select t.ok(t.val(:A, $$select public.advance_payout((select payout from c3))$$) = 'authorised', 'turn 3 authorised');
select t.as_user(:A, $$select public.mark_payout_sent((select payout from c3), 'OUT3')$$);
select t.ok(t.as_user(:B, $$select public.confirm_payout_received((select payout from c3))$$) like '42501%', 'only Dina can confirm her payout');
select t.as_user(:D, $$select public.confirm_payout_received((select payout from c3))$$);
select t.ok(t.run_turn('28 days') = :C::uuid, 'turn 4 pays Chao');
select t.ok((select ended_at is not null from public.rounds where number = 1), 'round 1 ends after its 4th turn');

-- ---------- the whole point: everyone comes out exactly even ----------
select t.ok(t.val(:A, $$select (m->>'paid_all') || '/' || (m->>'received_all') from public.my_money((select chama from ids)) m$$) = '1200000/1200000', 'Amina paid 12,000 and received 12,000');
select t.ok(t.val(:B, $$select (m->>'paid_all') || '/' || (m->>'received_all') from public.my_money((select chama from ids)) m$$) = '1200000/1200000', 'Brian paid 12,000 and received 12,000');
select t.ok(t.val(:C, $$select (m->>'paid_all') || '/' || (m->>'received_all') from public.my_money((select chama from ids)) m$$) = '1200000/1200000', 'Chao paid 12,000 and received 12,000');
select t.ok(t.val(:D, $$select (m->>'paid_all') || '/' || (m->>'received_all') from public.my_money((select chama from ids)) m$$) = '1200000/1200000', 'Dina paid 12,000 and received 12,000');
select t.ok(t.val(:E, $$select (m->>'paid_all') || '/' || (m->>'received_all') from public.my_money((select chama from ids)) m$$) = '0/0', 'Eli (joined mid-round) paid nothing and received nothing');
select t.ok((select sum(amount_minor) from public.contributions where status <> 'reversed') = (select sum(net_minor) from public.payouts where state = 'successful'), 'money in = money out for the whole round');
select t.ok(not exists (select 1 from public.account_balances where kind in ('member_receivable', 'payout_payable', 'pool_settled', 'treasurer_held', 'pool_commitments') and balance_minor <> 0), 'every ledger balance is zero after the round');
select t.ok((select sum(debit_minor) = sum(credit_minor) from public.ledger_lines), 'ledger: debits = credits');
select t.ok(t.val(:A, $$select (o->>'held_now') || '/' || (o->>'collected_all') || '/' || (o->>'paid_out_all') from public.treasurer_overview((select chama from ids)) o$$) = '0/4800000/4800000', 'treasurer view: 48,000 in, 48,000 out, nothing held');
select t.ok(t.as_user(:B, $$select public.treasurer_overview((select chama from ids))$$) like '42501%', 'members cannot open the treasurer view');
select t.ok(t.val(:E, $$select count(*) || ':' || min(amount_minor) from public.payout_schedule((select chama from ids)) where status = 'planned'$$) = '5:2500000', 'next round preview: 5 people at 5,000 = 25,000 each turn');

-- ---------- round 2: new size, new rate, new member at the end ----------
select t.ok(t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '35 days')$$) = 'opened', 'round 2 starts');
select t.ok((select size = 5 and contribution_minor = 500000 from public.rounds where number = 2), 'round 2: 5 members at 5,000');
select t.ok((select p.gross_minor from public.payouts p join public.cycles c on c.id = p.cycle_id where c.closed_at is null) = 2500000, 'round 2 payout = 5 x 5,000 = 25,000');
select t.ok((select rm.turn from public.round_members rm join public.rounds r on r.id = rm.round_id where r.number = 2 and rm.user_id = :E::uuid) = 5, 'Eli joins at the end of the order');
select t.ok(t.val(:E, $$select (m->'round'->>'round_total_to_pay') || '/' || (m->'round'->>'pot') from public.my_money((select chama from ids)) m$$) = '2500000/2500000', 'Eli pays 25,000 over the round and receives 25,000');
select t.ok(t.val(:E, $$select string_agg(estimated::text, ',' order by turn) from public.payout_schedule((select chama from ids))$$) = 'false,true,true,true,true', 'later turns show an estimated date');
select t.ok(t.val(:E, $$select (max(due_at) - min(due_at))::text from public.payout_schedule((select chama from ids))$$) = '28 days', 'weekly: turn 5 is estimated 4 weeks after turn 1');

-- ---------- approvals: someone in the swap can't approve it when another official exists ----------
select t.as_user(:A, $$select public.set_role((select chama from ids), '00000000-0000-0000-0000-00000000000d', 'chair')$$);
select t.ok(t.val(:B, $$select public.request_swap((select chama from ids), '00000000-0000-0000-0000-00000000000c')$$) in ('asked', 'turn_taken'), 'B asks C to swap');
update public.payout_swaps set status = 'cancelled' where status in ('asked', 'accepted');
select t.ok(t.val(:C, $$select public.request_swap((select chama from ids), '00000000-0000-0000-0000-00000000000d')$$) = 'asked', 'C asks Dina (the chair) to swap');
create temp table sw2 as select id from public.payout_swaps where status = 'asked';
grant select on sw2 to authenticated;
select t.ok(t.val(:D, $$select public.answer_swap((select id from sw2), true)$$) = 'accepted', 'Dina accepts');
select t.ok(t.val(:D, $$select public.decide_swap((select id from sw2), true)$$) = 'other_official', 'Dina cannot approve her own swap while Amina can');
select t.ok(t.val(:A, $$select public.decide_swap((select id from sw2), false)$$) = 'rejected', 'Amina rejects it');
select t.ok(t.val(:C, $$select public.cancel_swap((select id from sw2))$$) = 'not_waiting', 'a rejected swap cannot be cancelled');

-- ---------- policy "two": two different officials approve; never the receiver ----------
select t.ok(t.val(:A, $$select public.update_rules((select chama from ids), 'Umoja Savers', 500000, 'weekly', 0, 'two')$$) = 'updated', 'approval set to two officials');
create temp table c6 as select c.id as cycle, p.id as payout, c.recipient_id from public.cycles c join public.payouts p on p.cycle_id = c.id where c.closed_at is null;
grant select on c6 to authenticated;
select t.val(:A, format($q$select public.record_contribution((select cycle from c6), %L, 500000, 'mpesa', %L, %L)$q$, member_id, 'S6Z' || right(member_id::text, 4), 's6' || member_id)) from public.cycle_dues where cycle_id = (select cycle from c6);
select t.val(:A, $$select public.confirm_cycle_settled((select cycle from c6))$$);
select t.ok(t.val(:A, $$select public.advance_payout((select payout from c6))$$) = 'awaiting_authorisation', 'two-official policy waits');
select t.ok(t.val(:D, $$select (public.cycle_status((select chama from ids))->'payout'->>'needed')$$) = '2', 'status shows 2 approvals needed');
select t.ok(t.as_user(:A, $$select public.approve_payout((select payout from c6))$$) like '%self_approval%', 'Amina receives this turn so cannot approve it');
select t.ok(t.val(:D, $$select public.approve_payout((select payout from c6))$$) = 'awaiting_authorisation', 'one approval is not enough');

-- ---------- privacy ----------
select t.ok(t.val(:F, $$select count(*) from public.cycle_payments((select cycle from c1))$$) = '0', 'outsiders see no payments');
select t.ok(t.val(:B, $$select count(*) from public.cycle_payments((select cycle from c1))$$) = '7', 'members see every payment, reversed ones included');
select t.ok(t.as_user(:F, $$select public.cycle_status((select chama from ids))$$) like '42501%', 'outsiders cannot see the cycle');
select t.ok(t.as_user(:F, $$select public.payout_schedule((select chama from ids))$$) like '42501%', 'outsiders cannot see the order');
select t.ok(t.as_user(:B, $$update public.round_members set turn = 1$$) like '42501%', 'members cannot change the order directly');
select t.ok(t.as_user(:B, $$insert into public.cycle_dues values ((select cycle from c1), (select chama from ids), auth.uid(), 1)$$) like '42501%', 'members cannot change what is owed');
do $$ begin update public.cycle_dues set owed_minor = 1; perform t.ok(false, 'amounts owed can never be edited');
exception when others then perform t.ok(sqlerrm like 'append_only%', 'amounts owed can never be edited'); end $$;
do $$ begin update public.rounds set contribution_minor = 1; perform t.ok(false, 'a round''s amount can never be edited');
exception when others then perform t.ok(sqlerrm like 'round_immutable%', 'a round''s amount can never be edited'); end $$;
select t.ok(app.fmt(123456789, 'NGN') = 'NGN 1,234,567.89' and app.fmt(300000, 'KES') = 'KSh 3,000', 'amounts are written correctly');

select n, 'FAIL', name, detail from t.results where not ok;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
