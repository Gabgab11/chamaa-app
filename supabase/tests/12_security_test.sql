-- Security check (7 Dec): members can't change their own name directly; other direct writes stay blocked.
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
create function t.cnt(uid uuid, q text) returns int language plpgsql as $$
declare r int;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  execute 'set local role authenticated'; execute q into r; execute 'reset role'; return r;
end $$;
grant usage on schema t to authenticated; grant all on t.results to authenticated; grant usage on sequence t.results_n_seq to authenticated;
begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'amina@x.co', '{"first_name":"Amina","last_name":"Otieno","phone":"+254712000001","city":"Kisumu","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000b', 'brian@x.co', '{"first_name":"Brian","last_name":"Mwangi","phone":"+254712000002","city":"Nairobi","country":"KE"}');
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
update public.kyc_records set status = 'verified';
select t.ok(t.as_user(:A, $$update public.profiles set first_name = 'Brian' where id = auth.uid()$$) like '42501%', 'a member cannot change their first name');
select t.ok(t.as_user(:A, $$update public.profiles set last_name = 'Mwangi' where id = auth.uid()$$) like '42501%', 'a member cannot change their last name');
select t.ok((select first_name from public.profiles where id = :A::uuid) = 'Amina', 'name unchanged');
select t.ok(t.as_user(:A, $$select public.add_payout_account('mpesa','KE','Brian Mwangi','+254712000002')$$) = '' and not exists (select 1 from public.payout_accounts where user_id = :A::uuid), 'cannot add a payout account in another name');
select t.ok(t.as_user(:A, $$update public.profiles set city = 'Mombasa' where id = auth.uid()$$) = '', 'city can still be changed');
select t.ok(t.as_user(:A, $$update public.profiles set city = 'X' where id = '00000000-0000-0000-0000-00000000000b'$$) = '' and (select city from public.profiles where id = :B::uuid) = 'Nairobi', 'cannot change another member''s profile');
select t.ok(t.as_user(:A, $$update public.kyc_records set status = 'verified' where user_id = auth.uid()$$) like '42501%', 'cannot mark yourself verified');
select t.ok(t.as_user(:A, $$insert into public.payment_intents (member_id) values (auth.uid())$$) like '42501%', 'cannot create payments directly');
select t.ok(t.as_user(:A, $$update public.payouts set state = 'successful'$$) like '42501%', 'cannot change payouts directly', t.as_user(:A, $$update public.payouts set state = 'successful'$$));
select t.ok(t.as_user(:A, $$delete from public.journal_entries$$) like '42501%', 'cannot delete ledger entries');
select t.ok(t.as_user(:A, $$update public.profiles set terms_version = 'x' where id = auth.uid()$$) like '42501%', 'cannot fake accepting the terms');
select t.ok(t.cnt(:A, $$select count(*)::int from public.profiles where id <> auth.uid()$$) = 0, 'cannot see other people''s profiles');
select t.ok(t.cnt(:A, $$select count(*)::int from public.kyc_records where user_id <> auth.uid()$$) = 0, 'cannot see other people''s identity checks');
commit;
select string_agg(case when ok then 'PASS ' else 'FAIL ' end || name || coalesce(' — ' || detail, ''), E'\n' order by n) || E'\n' || count(*) filter (where ok) || '/' || count(*) || ' passed' from t.results;
