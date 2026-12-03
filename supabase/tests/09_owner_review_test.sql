-- Step 24: reminders, streaks, late payments, defaulter tools, failed payouts, disputes, support, terms.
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
grant usage on schema t to authenticated, service_role;
grant all on t.results to authenticated, service_role; grant usage on sequence t.results_n_seq to authenticated, service_role;
begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'amina@x.co', '{"first_name":"Amina","last_name":"Otieno","phone":"+254712000001","city":"Kisumu","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000b', 'brian@x.co', '{"first_name":"Brian","last_name":"Mwangi","phone":"+254712000002","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000c', 'chao@x.co',  '{"first_name":"Chao","last_name":"Wekesa","phone":"+254712000003","city":"Nakuru","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000d', 'dina@x.co',  '{"first_name":"Dina","last_name":"Achieng","phone":"+254712000004","city":"Mombasa","country":"KE"}');
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set D '''00000000-0000-0000-0000-00000000000d'''
update public.kyc_records set status = 'verified';
select t.as_user(:A, $$select public.create_chama('Umoja Savers','KE','KES',300000,'weekly',now()+interval '7 days')$$);
create temp table ids as select id as chama from public.chamas; grant select on ids to authenticated, service_role;
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :B::uuid, 2 from ids;
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :C::uuid, 3 from ids;
select t.val(:A, $$select public.add_payout_account('mpesa','KE','Amina Otieno','0712000001')$$);
select t.val(:B, $$select public.add_payout_account('mpesa','KE','Brian Mwangi','0712000002')$$);
select t.val(:C, $$select public.add_payout_account('mpesa','KE','Chao Wekesa','0712000003')$$);
update public.payout_accounts set changed_at = now() - interval '3 days', added_at = now() - interval '3 days';
update public.chamas set penalty_minor = 50000;

-- pays everyone who still owes (except the listed late ones), settles and pays out; returns the final state
create function t.pay(cyc uuid, who uuid, tag text) returns text language sql as $$
  select t.val('00000000-0000-0000-0000-00000000000a', format($q$select public.record_contribution(%L, %L, 300000, 'mpesa', %L, %L)$q$, cyc, who, 'QX' || tag, 'k-' || tag));
$$;
create function t.finish(cyc uuid) returns text language plpgsql as $$
declare po uuid; r text; rec uuid;
begin
  select p.id, p.recipient_id into po, rec from public.payouts p where p.cycle_id = cyc;
  perform t.val('00000000-0000-0000-0000-00000000000a', format('select public.confirm_cycle_settled(%L)', cyc));
  r := t.val('00000000-0000-0000-0000-00000000000a', format('select public.advance_payout(%L)', po));
  if r <> 'authorised' then return r; end if;
  perform t.as_user('00000000-0000-0000-0000-00000000000a', format($q$select public.mark_payout_sent(%L, 'OUT')$q$, po));
  return coalesce(nullif(t.as_user(rec, format('select public.confirm_payout_received(%L)', po)), ''), 'done');
end $$;

-- tests run in one transaction (now() never moves): on-time payments are dated before the due date
create function t.backdate(refs text[]) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update public.contributions set created_at = now() - interval '5 days' where reference = any (refs);
  set local session_replication_role = origin;
end $$;

-- ---------- rules ----------
select t.ok((select grace_days = 2 and late_limit = 2 from public.chamas), 'default: 2-day grace period, on notice after 2 late turns');
select t.ok(t.as_user(:B, $$select public.set_late_rules((select chama from ids), 3, 2)$$) like '42501%', 'members cannot change late rules');
select t.ok(t.val(:A, $$select public.set_late_rules((select chama from ids), 30, 2)$$) = 'bad_value', 'grace over 14 days refused');
select t.ok(t.val(:A, $$select public.set_late_rules((select chama from ids), 1, 2)$$) = 'saved', 'treasurer sets a 1-day grace period');
select t.ok((select count(*) from public.notices where body like 'Umoja Savers: late payment rules changed. Grace period 1 day; on notice after 2 late turns.') = 3, 'all members are told');
select t.val(:A, $$select public.set_late_rules((select chama from ids), 2, 2)$$);

-- ---------- turn 1 (Amina): Brian pays late ----------
select t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '7 days')$$);
create temp table c1 as select id as cycle from public.cycles where turn = 1; grant select on c1 to authenticated;
select t.ok(t.as_user(:B, $$select public.remind_member((select cycle from c1), '00000000-0000-0000-0000-00000000000c')$$) like '42501%', 'members cannot send reminders');
select t.ok(t.val(:A, $$select public.remind_member((select cycle from c1), '00000000-0000-0000-0000-00000000000b')$$) = 'sent', 'treasurer reminds Brian');
select t.ok(t.val(:A, $$select public.remind_member((select cycle from c1), '00000000-0000-0000-0000-00000000000b')$$) = 'already_today', 'once a day per member');
select t.ok((select body from public.notices where user_id = :B::uuid and body like '%a reminder from your treasurer%') = 'Umoja Savers: a reminder from your treasurer: KSh 3,000 left to pay for this turn.', 'the reminder says exactly what is left');
select t.ok(t.pay((select cycle from c1), :A::uuid, 'A1') = 'recorded' and t.pay((select cycle from c1), :C::uuid, 'C1') = 'recorded', 'Amina and Chao pay on time');
select t.ok(t.val(:A, $$select public.remind_member((select cycle from c1), '00000000-0000-0000-0000-00000000000c')$$) = 'paid', 'no reminder for someone who has paid');
-- automatic reminders: 2 days before the due date, only in the daytime (Nairobi)
update public.cycles set due_at = now() + interval '1 day' where id = (select cycle from c1);
select t.ok(app.run_reminders() = case when extract(hour from now() at time zone 'Africa/Nairobi') between 7 and 20 then 1 else 0 end, 'one automatic reminder (Brian), never at night');
select t.ok(app.run_reminders() = 0, 'never sent twice');
select t.ok(app.remind_text('before', (select c from public.chamas c), (select c from public.cycles c where c.id = (select cycle from c1)), 300000, 4) like '%Pay on time to make your streak 5 turns.', 'reminders mention the streak');
-- the grace period passes
update public.cycles set due_at = now() - interval '3 days' where id = (select cycle from c1);
select t.backdate(array['QXA1', 'QXC1']);
select t.ok(app.run_late_penalties() = 1, 'Brian is charged a late penalty');
select t.ok(app.run_late_penalties() = 0, 'charged once');
select t.ok((select amount_minor || '/' || status from public.member_penalties) = '50000/unpaid', 'penalty KSh 500, unpaid');
select t.ok(exists (select 1 from public.notices where user_id = :B::uuid and body = 'Umoja Savers: this turn''s payment was late. A late penalty of KSh 500 was added. It goes to the group, not the payout.'), 'Brian is told the penalty goes to the group, not the payout');
select t.ok(t.val(:B, $$select lates || '/' || on_notice from public.chama_standing((select chama from ids)) where first_name = 'Brian'$$) = '1/false', 'one late turn: not on notice yet');
select t.ok(t.pay((select cycle from c1), :B::uuid, 'B1') = 'recorded', 'Brian pays late');
select t.ok((select gross_minor from public.payouts where cycle_id = (select cycle from c1)) = 900000, 'payout is still exactly 3 x 3,000 (the penalty is separate)');
select t.ok(t.finish((select cycle from c1)) = 'done', 'turn 1 paid out');

-- ---------- defaulter tools ----------
select t.ok(t.as_user(:B, $$select public.move_turn_to_end((select chama from ids), '00000000-0000-0000-0000-00000000000b')$$) like '42501%', 'members cannot move turns');
select t.ok(t.val(:A, $$select public.move_turn_to_end((select chama from ids), '00000000-0000-0000-0000-00000000000a')$$) = 'turn_taken', 'a turn already paid out cannot move');
select t.ok(t.val(:A, $$select public.move_turn_to_end((select chama from ids), '00000000-0000-0000-0000-00000000000b')$$) = 'moved', 'treasurer moves Brian to the end');
select t.ok((select string_agg(p.first_name, ',' order by rm.turn) from public.round_members rm join public.profiles p on p.id = rm.user_id) = 'Amina,Chao,Brian', 'new order: Amina, Chao, Brian');
select t.ok(t.val(:A, $$select public.move_turn_to_end((select chama from ids), '00000000-0000-0000-0000-00000000000b')$$) = 'already_last', 'already last');
select t.ok(exists (select 1 from public.notices where user_id = :C::uuid and body like '%moved Brian''s turn from 2 to the end (turn 3).%'), 'everyone is told');
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :D::uuid, 4 from ids;
select t.ok(t.val(:A, $$select public.remove_after_round((select chama from ids), '00000000-0000-0000-0000-00000000000a', true)$$) = 'treasurer', 'the treasurer cannot be removed');
select t.ok(t.val(:A, $$select public.remove_after_round((select chama from ids), '00000000-0000-0000-0000-00000000000d', true)$$) = 'removed', 'someone not in the rotation is removed at once');
select t.ok((select state::text from public.chama_members where user_id = :D::uuid) = 'left', 'Dina has left (records kept)');
select t.ok(t.val(:A, $$select public.remove_after_round((select chama from ids), '00000000-0000-0000-0000-00000000000c', true)$$) = 'after_round', 'Chao will be removed when the rotation ends');
select t.ok((select state::text from public.chama_members where user_id = :C::uuid) = 'active', 'Chao stays until then and still gets his turn');

-- ---------- turn 2 (Chao): Brian late again -> on notice ----------
select t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '7 days')$$);
create temp table c2 as select id as cycle, recipient_id from public.cycles where turn = 2; grant select on c2 to authenticated;
select t.ok((select recipient_id from c2) = :C::uuid, 'turn 2 goes to Chao');
select t.pay((select cycle from c2), :A::uuid, 'A2'); select t.pay((select cycle from c2), :C::uuid, 'C2');
update public.cycles set due_at = now() - interval '3 days' where id = (select cycle from c2);
select t.backdate(array['QXA2', 'QXC2']);
select t.ok(app.run_late_penalties() = 1, 'second late turn for Brian');
select t.ok(t.val(:A, $$select lates || '/' || on_notice || '/' || blocked || '/' || unpaid_minor from public.chama_standing((select chama from ids)) where first_name = 'Brian'$$) = '2/true/true/100000', 'Brian is on notice with KSh 1,000 of penalties');
select t.ok(exists (select 1 from public.notices where user_id = :A::uuid and body like '%Brian has been late 2 times this rotation.%'), 'officials are told and offered the tools');
select t.pay((select cycle from c2), :B::uuid, 'B2');
select t.ok(t.finish((select cycle from c2)) = 'done', 'turn 2 paid out to Chao (Brian''s penalties do not hold anyone else''s payout)');

-- ---------- turn 3 (Brian): blocked until penalties are cleared ----------
select t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '7 days')$$);
create temp table c3 as select c.id as cycle, p.id as payout from public.cycles c join public.payouts p on p.cycle_id = c.id where c.turn = 3; grant select on c3 to authenticated;
select t.pay((select cycle from c3), :A::uuid, 'A3'); select t.pay((select cycle from c3), :B::uuid, 'B3'); select t.pay((select cycle from c3), :C::uuid, 'C3');
select t.ok(t.finish((select cycle from c3)) = 'reconciliation', 'Brian''s payout waits: on notice with unpaid penalties');
select t.ok((select x->>'ok' from public.payouts p, jsonb_array_elements(p.eligibility->'checks') x where p.id = (select payout from c3) and x->>'key' = 'good_standing') = 'false', 'the check list says why');
select t.ok(t.as_user(:B, $$select public.settle_penalty((select id from public.member_penalties limit 1), 'waive', null, null, 'please')$$) like '42501%', 'members cannot waive their own penalty');
select t.ok(t.val(:A, $$select public.settle_penalty((select id from public.member_penalties order by created_at limit 1), 'paid', 'mpesa', 'qpen0001', null)$$) = 'paid', 'first penalty paid');
select t.ok(t.val(:A, $$select public.settle_penalty((select id from public.member_penalties where status = 'unpaid'), 'paid', 'mpesa', 'QPEN0001', null)$$) = 'duplicate_reference', 'same reference refused');
select t.ok(t.val(:A, $$select public.settle_penalty((select id from public.member_penalties where status = 'unpaid'), 'waive', null, null, '')$$) = 'note_required', 'waiving needs a reason');
select t.ok(t.val(:A, $$select public.settle_penalty((select id from public.member_penalties where status = 'unpaid'), 'waive', null, null, 'Hospital week')$$) = 'waived', 'second penalty waived with a reason');
select t.ok((select sum(l.credit_minor) from public.ledger_lines l join public.ledger_accounts a on a.id = l.account_id where a.kind = 'penalties') = 50000, 'ledger: exactly KSh 500 of penalties received');
select t.ok(t.val(:A, $$select public.advance_payout((select payout from c3))$$) = 'authorised', 'cleared: Brian''s payout is authorised');

-- ---------- failed payouts: 3 attempts, then review ----------
select t.as_user(:A, $$select public.mark_payout_sent((select payout from c3), 'OUT1')$$);
select t.ok(t.as_user(:A, $$select public.payout_not_received((select payout from c3), 'x')$$) like '42501%', 'only the receiver can say it did not arrive');
select t.ok(t.val(:B, $$select public.payout_not_received((select payout from c3), 'nothing came')$$) = 'failed', 'attempt 1 failed');
select t.ok(exists (select 1 from public.notices where user_id = :A::uuid and body like '%did not receive the payout of KSh 9,000. Check the account and send again (attempt 1 of 3).'), 'treasurer is told (attempt 1 of 3)');
select t.ok(t.as_user(:A, $$select public.mark_payout_sent((select payout from c3), 'OUT2')$$) = '', 'sent again');
select t.ok(t.val(:B, $$select public.payout_not_received((select payout from c3), 'still nothing')$$) = 'failed', 'attempt 2 failed');
select t.as_user(:A, $$select public.mark_payout_sent((select payout from c3), 'OUT3')$$);
select t.ok(t.val(:B, $$select public.payout_not_received((select payout from c3), 'no')$$) = 'under_review', 'attempt 3 failed: under review');
select t.ok(t.as_user(:A, $$select public.mark_payout_sent((select payout from c3), 'OUT4')$$) like '%under_review%' or (select state::text from public.payouts where id = (select payout from c3)) = 'under_review', 'no 4th attempt without a review');
select t.ok((select count(*) from public.money_alerts where kind = 'payout_failed_3x' and resolved_at is null) = 1, 'a high money alert is raised');
select t.ok((select priority from public.support_requests where category = 'payout') = 'high', 'support is told automatically');
select t.ok((select attempts from public.payouts where id = (select payout from c3)) = 3, '3 attempts counted');
select t.ok((select count(*) from public.ledger_lines l join public.journal_entries e on e.id = l.entry_id where e.source_id = (select payout from c3) and e.kind = 'payout_authorised') = 2, 'funds reserved once, never twice');
select t.ok(t.val(:A, $$select public.resume_payout((select payout from c3), '')$$) = 'note_required', 'resuming needs a note');
select t.ok(t.val(:A, $$select public.resume_payout((select payout from c3), 'Brian fixed his M-Pesa number')$$) = 'resumed', 'treasurer resumes after checking');
select t.ok((select resolved_at is not null from public.money_alerts where kind = 'payout_failed_3x'), 'the alert is resolved with the note');
select t.ok(t.as_user(:A, $$select public.mark_payout_sent((select payout from c3), 'OUT5')$$) = '', 'sent again after the review');
select t.ok(t.as_user(:B, $$select public.confirm_payout_received((select payout from c3))$$) = '', 'Brian receives it');
select t.ok((select net_minor from public.payouts where id = (select payout from c3)) = 900000, 'exactly 9,000, paid once');

-- ---------- rotation ends: Chao leaves; streaks ----------
select t.ok((select state::text from public.chama_members where user_id = :C::uuid) = 'left', 'Chao leaves when the rotation ends');
select t.ok(t.val(:A, $$select streak || '/' || best from public.my_streaks()$$) = '3/3', 'Amina: 3 turns on time');
select t.ok(t.val(:B, $$select streak || '/' || best from public.my_streaks()$$) = '1/1', 'Brian: streak restarted at 1');
select t.ok(t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '7 days')$$) = 'opened', 'next rotation starts');
select t.ok((select size from public.rounds where number = 2) = 2, 'rotation 2 has the 2 remaining members');

-- ---------- disputes ----------
select t.ok(t.as_user(:B, $$select public.raise_dispute((select chama from ids), (select id from public.contributions where reference = 'QXB3'), null, 'Recorded on the wrong day')$$) = '', 'Brian reports a problem');
select t.ok(t.val(:B, $$select count(*) from public.chama_disputes((select chama from ids)) where status = 'open'$$) = '1', 'members see it');
select t.ok(t.as_user(:B, $$select public.resolve_dispute((select id from public.disputes), 'done')$$) like '42501%', 'members cannot resolve');
select t.ok(t.val(:A, $$select public.resolve_dispute((select id from public.disputes), 'x')$$) = 'note_required', 'a resolution needs a note');
select t.ok(t.val(:A, $$select public.resolve_dispute((select id from public.disputes), 'Checked the M-Pesa statement: date is correct')$$) = 'resolved', 'treasurer resolves it');
select t.ok(exists (select 1 from public.notices where user_id = :B::uuid and body like '%your reported problem was resolved by Amina:%'), 'Brian is told how');

-- ---------- support and terms ----------
select t.ok(t.val(:B, $$select public.submit_support_request('payment', 'short', null, null)->>'reason'$$) = 'too_short', 'message must say something');
select t.ok(t.val(:B, $$select public.submit_support_request('love', 'I would like some help please', null, null)->>'reason'$$) = 'bad_category', 'unknown category refused');
select t.ok(t.val(:B, $$select public.submit_support_request('payment', 'My M-Pesa payment does not show', (select chama from ids), 'MC-261203-ABCDEFGHJK')->>'priority'$$) = 'high', 'payment problems are high priority');
select t.ok(t.val(:B, $$select ref from public.my_support_requests() limit 1$$) ~ '^SR-[0-9A-F]{6}$', 'a reference to quote');
select t.ok(t.val(:A, $$select count(*) from public.support_requests where category = 'payment'$$) = '0', 'others cannot read it');
select t.ok(t.val(:B, $$select public.accept_terms('latest')$$) = 'bad_version', 'terms version must be a date');
select t.ok(t.val(:B, $$select public.accept_terms('2026-12-03')$$) = 'accepted', 'terms accepted');
select t.ok(t.val(:B, $$select public.my_terms()->>'version'$$) = '2026-12-03', 'acceptance recorded');

-- ---------- Paystack settlement (server only) ----------
select t.ok(t.as_user(:A, $$select public.pay_mark_settled(array['QXA3'])$$) like '42501%', 'the app cannot mark money as settled');
set local role service_role;
select t.ok(public.pay_mark_settled(array['QXA1']) = 0, 'only Paystack payments can be settled this way');
select t.ok((public.pay_unsettled(:B::uuid, (select chama from ids))->>'reason') = 'officials_only', 'only officials can check settlement');
reset role;

select n, 'FAIL', name, detail from t.results where not ok;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
