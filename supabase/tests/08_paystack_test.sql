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
grant usage on schema t to authenticated, service_role;
grant all on t.results to authenticated, service_role; grant usage on sequence t.results_n_seq to authenticated, service_role;
begin;
grant select on all tables in schema public to service_role;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'amina@x.co', '{"first_name":"Amina","last_name":"Otieno","phone":"+254712000001","city":"Kisumu","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000b', 'brian@x.co', '{"first_name":"Brian","last_name":"Mwangi","phone":"+254712000002","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000c', 'chao@x.co',  '{"first_name":"Chao","last_name":"Wekesa","phone":"+254712000003","city":"Nakuru","country":"KE"}');
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
select t.as_user(:A, $$select public.create_chama('Umoja Savers','KE','KES',300000,'weekly',now()+interval '7 days')$$);
create temp table ids as select id as chama from public.chamas; grant select on ids to authenticated, service_role;
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :B::uuid, 2 from ids;
select t.as_user(:A, $$select public.start_cycle((select chama from ids), now() + interval '7 days')$$);
create temp table cy as select id as cycle from public.cycles; grant select on cy to authenticated, service_role;

-- fee maths: the chama always receives the full contribution after Paystack's cut
select t.ok(app.pay_fee(300000, 'mpesa') = 4569 and app.pay_fee(300000, 'card') = 11851, 'fees on KSh 3,000: M-Pesa 45.69, card 118.51');
select t.ok((select bool_and((c + app.pay_fee(c, 'mpesa')) * 150 / 10000.0 <= app.pay_fee(c, 'mpesa')
                         and (c + app.pay_fee(c, 'card')) * 380 / 10000.0 <= app.pay_fee(c, 'card')
                         and app.pay_fee(c, 'mpesa') - (c + app.pay_fee(c, 'mpesa')) * 150 / 10000.0 < 1.0001
                         and app.pay_fee(c, 'card') - (c + app.pay_fee(c, 'card')) * 380 / 10000.0 < 1.0001)
               from generate_series(1, 5000000, 997) c), 'for every amount the fee covers Paystack''s cut, never more than 1 cent extra');

-- before the group account exists
select t.ok(t.val(:B, $$select reason from public.my_dues()$$) = 'verify_identity_first', 'unverified member cannot pay yet');
update public.kyc_records set status = 'verified';
select t.ok(t.val(:B, $$select reason from public.my_dues()$$) = 'no_group_account', 'no group account yet');
select t.ok(t.val(:B, $$select left_minor || '/' || fee_mpesa || '/' || fee_card from public.my_dues()$$) = '300000/4569/11851', 'member sees exactly what is left and each fee');

set local role service_role;
select t.ok(public.pay_can_set_account(:B::uuid, (select chama from ids)) = 'officials_only', 'members cannot set the group account');
select t.ok(public.pay_save_account(:A::uuid, (select chama from ids), 'ACCT_testabc123', 'Equity Bank', '•••• 6789', 'Umoja Savers') = 'saved', 'treasurer sets the first account (active at once)');
select t.ok(public.pay_can_set_account(:A::uuid, (select chama from ids)) = 'changed_recently', 'cannot change it again the same day');
reset role;
select t.ok((select count(*) from public.notices where body like 'Umoja Savers: Amina set the group''s payment account to Equity Bank •••• 6789.%') = 2, 'every member is told');
select t.ok(t.as_user(:B, $$select subaccount_code from public.chama_settlements$$) like '42501%', 'the provider code is hidden from the app');
select t.ok(t.val(:B, $$select public.chama_settlement((select chama from ids))->>'masked'$$) = '•••• 6789', 'members see the masked account');
select t.ok(t.as_user(:B, $$select public.pay_open(auth.uid(), (select cycle from cy), 'mpesa', 'MC-TEST-0000000001')$$) like '42501%', 'the app cannot start payments directly');
select t.ok(t.val(:B, $$select can_pay::text from public.my_dues()$$) = 'true', 'member can now pay');

set local role service_role;
select t.ok((public.pay_open(:B::uuid, (select cycle from cy), 'mpesa', 'MC-TEST-0000000001')->>'total') = '304569', 'amount decided by the database: 3,000 + 45.69');
select t.ok((public.pay_open(:C::uuid, (select cycle from cy), 'mpesa', 'MC-TEST-0000000009')->>'reason') = 'not_member', 'non-members cannot pay');
select t.ok((public.pay_open(:B::uuid, (select cycle from cy), 'paypal', 'MC-TEST-0000000008')->>'reason') = 'bad_channel', 'unknown channel refused');
select t.ok(public.pay_settle('MC-TEST-0000000001', 304568, 'KES', 'tx1', 'mobile_money') = 'mismatch', 'wrong amount is never recorded');
select t.ok((select count(*) from public.money_alerts where kind = 'payment_mismatch') = 1, 'mismatch raises an alert');
select t.ok((public.pay_open(:B::uuid, (select cycle from cy), 'mpesa', 'MC-TEST-0000000002')->>'ok') = 'true', 'second attempt');
select t.ok((public.pay_open(:B::uuid, (select cycle from cy), 'card', 'MC-TEST-0000000003')->>'total') = '311851', 'card attempt: 3,000 + 118.51');
select t.ok(public.pay_settle('MC-TEST-0000000002', 304569, 'KES', 'tx2', 'mobile_money') = 'paid', 'confirmed M-Pesa payment becomes the contribution');
select t.ok(public.pay_settle('MC-TEST-0000000002', 304569, 'KES', 'tx2', 'mobile_money') = 'already', 'the same confirmation twice records once');
select t.ok(public.pay_settle('MC-TEST-0000000003', 311851, 'KES', 'tx3', 'card') = 'refund_needed', 'a second payment for the same turn is flagged for refund, not recorded');
select t.ok(public.pay_settle('MC-NOPE-0000000000', 1, 'KES', 'x', 'card') = 'unknown', 'unknown reference ignored');
reset role;
select t.ok((select amount_minor || '/' || method || '/' || status from public.contributions) = '300000/mpesa/successful', 'exactly 3,000 recorded for Brian (the fee is not part of it)');
select t.ok((select app.paid_minor((select cycle from cy), :B::uuid)) = 300000, 'Brian has paid in full');
select t.ok(exists (select 1 from public.notices where user_id = :A::uuid and body like '%Brian paid KSh 3,000 by M-Pesa (recorded automatically).'), 'treasurer is told');
select t.ok(exists (select 1 from public.notices where user_id = :B::uuid and body like '%arrived after this turn was already paid. Your treasurer will refund it.'), 'member told about the refund');
select t.ok(t.val(:B, $$select public.pay_status('MC-TEST-0000000002')->>'status'$$) = 'paid', 'member can check their payment');
select t.ok(t.val(:A, $$select public.pay_status('MC-TEST-0000000002')->>'status'$$) = 'unknown', 'others cannot see it');
select t.ok(t.val(:B, $$select count(*) from public.my_dues()$$) = '0', 'nothing left to pay');
select t.ok((select sum(debit_minor) = sum(credit_minor) from public.ledger_lines), 'ledger balanced');
-- changing the account later goes on hold
update public.chama_settlements set added_at = now() - interval '2 days';
set local role service_role;
select t.ok(public.pay_save_account(:A::uuid, (select chama from ids), 'ACCT_newacct999', 'KCB', '•••• 1111', 'Umoja') = 'saved_on_hold', 'a changed account waits 48 hours');
reset role;
select t.ok(t.val(:A, $$select reason from public.my_dues()$$) = 'group_account_on_hold', 'payments pause while the new account is on hold');
select t.ok((select count(*) from public.chama_settlements where replaced_at is not null) = 1, 'old account kept in history');
select n, 'FAIL', name, detail from t.results where not ok;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
