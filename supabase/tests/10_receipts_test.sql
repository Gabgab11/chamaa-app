-- Step 26: receipts and statements.
\set ON_ERROR_STOP 1
create schema t;
create table t.results (n serial, name text, ok boolean, detail text);
create function t.ok(c boolean, name text, detail text default null) returns void language sql as $$ insert into t.results (name, ok, detail) values (name, coalesce(c, false), detail) $$;
create function t.as_user(uid uuid, q text) returns text language plpgsql as $$
declare st text;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  execute 'set local role authenticated';
  begin execute q; exception when others then get stacked diagnostics st = returned_sqlstate; execute 'reset role'; return st || ':' || sqlerrm; end;
  execute 'reset role'; return '';
end $$;
create function t.val(uid uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  execute 'set local role authenticated'; execute q into r; execute 'reset role'; return r;
end $$;
grant usage on schema t to authenticated; grant all on t.results to authenticated; grant usage on sequence t.results_n_seq to authenticated;
begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'amina@x.co', '{"first_name":"Amina","last_name":"Otieno","phone":"+254712000001","city":"Kisumu","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000b', 'brian@x.co', '{"first_name":"Brian","last_name":"Mwangi","phone":"+254712000002","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000c', 'chao@x.co',  '{"first_name":"Chao","last_name":"Wekesa","phone":"+254712000003","city":"Nakuru","country":"KE"}');
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
update public.kyc_records set status = 'verified';
select t.as_user(:A, $$select public.create_chama('Umoja Savers','KE','KES',300000,'weekly',now()+interval '7 days')$$);
create temp table ids as select id as chama from public.chamas; grant select on ids to authenticated;
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :B::uuid, 2 from ids;
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :C::uuid, 3 from ids;
select t.val(:A, $$select public.add_payout_account('mpesa','KE','Amina Otieno','0712000001')$$);
update public.payout_accounts set changed_at = now() - interval '3 days', added_at = now() - interval '3 days';
select t.val(:A, $$select public.start_cycle((select chama from ids), now() + interval '7 days')$$);
create temp table c1 as select id as cycle from public.cycles; grant select on c1 to authenticated;
select t.val(:A, format($q$select public.record_contribution('%s', '%s', 300000, 'mpesa', 'QRA1', 'k-a')$q$, (select cycle from c1), '00000000-0000-0000-0000-00000000000a'));
select t.val(:A, format($q$select public.record_contribution('%s', '%s', 300000, 'mpesa', 'QRB1', 'k-b')$q$, (select cycle from c1), '00000000-0000-0000-0000-00000000000b'));
select t.val(:A, format($q$select public.record_contribution('%s', '%s', 300000, 'cash', 'QRC1', 'k-c')$q$, (select cycle from c1), '00000000-0000-0000-0000-00000000000c'));
select t.val(:A, $$select public.confirm_cycle_settled((select cycle from c1))$$);
create temp table po as select id from public.payouts; grant select on po to authenticated;
select t.val(:B, $$select public.advance_payout((select id from po))$$);
select t.as_user(:A, $$select public.mark_payout_sent((select id from po), 'QOUT77')$$);
select t.as_user(:A, $$select public.confirm_payout_received((select id from po))$$);

-- payment receipt
select t.ok(t.val(:B, $$select public.receipt('payment', (select id from public.contributions where reference = 'QRB1'))->>'number'$$) ~ '^RC-[0-9A-F]{10}$', 'payment receipt has a number');
select t.ok(t.val(:B, $$select r->>'amount' || '/' || (r->>'member') || '/' || (r->>'recorded_by') || '/' || (r->>'turn_receiver') || '/' || (r->>'chama') from (select public.receipt('payment', (select id from public.contributions where reference = 'QRB1')) r) x$$)
            = '300000/Brian Mwangi/Amina Otieno/Amina Otieno/Umoja Savers', 'receipt: amount, payer, recorded by, turn receiver, chama');
select t.ok(t.as_user(:C, $$select public.receipt('payment', (select id from public.contributions where reference = 'QRB1'))$$) like '42501%', 'a member cannot open another member''s receipt');
select t.ok(t.as_user(:A, $$select public.receipt('payment', (select id from public.contributions where reference = 'QRB1'))$$) = '', 'officials can open every receipt in their chama');
-- payout receipt
select t.ok(t.val(:A, $$select r->>'number' from (select public.receipt('payout', (select id from po)) r) x$$) ~ '^PR-', 'payout receipt has a number');
select t.ok(t.val(:A, $$select (r->>'amount') || '/' || (r->>'sent_ref') || '/' || (r->>'sent_by') || '/' || (r->>'status') || '/' || (r->>'received_at' is not null)::text || '/' || jsonb_array_length(r->'approved_by') from (select public.receipt('payout', (select id from po)) r) x$$)
            = '900000/QOUT77/Amina Otieno/successful/true/0', 'payout receipt: 9,000, sent reference, who sent, received (automatic approval)');
select t.ok(t.as_user(:C, $$select public.receipt('payout', (select id from po))$$) like '42501%', 'a member cannot open someone else''s payout receipt');
select t.ok(t.as_user(:A, $$select public.receipt('loan', (select id from po))$$) like 'P0001%', 'unknown receipt kind refused');
-- statements
select t.ok(t.val(:A, $$select count(*) || '/' || sum(amount_minor) filter (where direction = 'in') || '/' || sum(amount_minor) filter (where direction = 'out') from public.my_statement(current_date - 30, current_date)$$) = '2/300000/900000', 'my statement: paid 3,000, received 9,000');
select t.ok(t.val(:B, $$select count(*)::text from public.my_statement(current_date - 30, current_date)$$) = '1', 'Brian sees only his own line');
select t.ok(t.val(:B, $$select count(*)::text from public.my_statement(current_date - 60, current_date - 31)$$) = '0', 'nothing outside the period');
select t.ok(t.as_user(:B, $$select public.my_statement(current_date, current_date - 1)$$) like 'P0001%', 'bad period refused');
select t.ok(t.val(:A, $$select count(*) || '/' || sum(amount_minor) filter (where direction = 'in') from public.chama_statement((select chama from ids), current_date - 30, current_date)$$) = '4/900000', 'chama statement: 3 payments in, 1 payout');
select t.ok(t.as_user(:B, $$select public.chama_statement((select chama from ids), current_date - 30, current_date)$$) like '42501%', 'members cannot see the whole chama statement');

select n, 'FAIL', name, detail from t.results where not ok;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
