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
grant usage on schema t to authenticated, service_role; grant all on t.results to authenticated, service_role; grant usage on sequence t.results_n_seq to authenticated, service_role;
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
update public.kyc_records set status = 'verified';
-- a reminder notice (as the scheduler or a treasurer would create)
insert into public.notices (user_id, kind, body) values (:B::uuid, 'remind', 'Umoja Savers: KSh 3,000 is due Tue 08 Dec. Paying on time starts your streak.');
insert into public.notices (user_id, kind, body) values (:B::uuid, 'pay', 'Umoja Savers: payment recorded.');
create temp table n as select id, kind from public.notices where user_id = :B::uuid; grant select on n to authenticated, service_role;
select t.ok(t.as_user(:B, $$select public.email_claim((select id from n where kind = 'remind'))$$) like '42501%', 'the app cannot claim emails');
set local role service_role;
select t.ok((public.email_claim((select id from n where kind = 'remind')) ->> 'to') = 'brian@x.co', 'reminder is emailed to Brian');
select t.ok((public.email_claim((select id from n where kind = 'remind')) ->> 'send') = 'false', 'claimed once only');
select t.ok((public.email_claim((select id from n where kind = 'pay')) ->> 'send') = 'false', 'other messages are not emailed');
select public.email_done((select id from n where kind = 'remind'), true, 'em_123');
reset role;
select t.ok((select status || '/' || provider_id from public.email_log) = 'sent/em_123', 'logged as sent');
-- old messages are never emailed
insert into public.notices (user_id, kind, body, created_at) values (:B::uuid, 'late', 'old', now() - interval '1 hour');
create temp table old as select id from public.notices where body = 'old'; grant select on old to service_role;
set local role service_role;
select t.ok((public.email_claim((select id from old)) ->> 'send') = 'false', 'stale messages are not emailed');
reset role;
-- turning emails off
select t.ok(t.val(:B, $$select public.my_email_reminders()::text$$) = 'true', 'on by default');
select t.ok(t.val(:B, $$select public.set_email_reminders(false)::text$$) = 'false', 'Brian turns them off in the app');
insert into public.notices (user_id, kind, body) values (:B::uuid, 'late', 'Umoja Savers: your KSh 3,000 was due yesterday.');
create temp table off1 as select id from public.notices where body like '%due yesterday%'; grant select on off1 to service_role;
set local role service_role;
select t.ok((public.email_claim((select id from off1)) ->> 'send') = 'false', 'not emailed when turned off');
select t.ok(public.email_opt_out(:A::uuid) = 'off', 'unsubscribe link turns them off');
reset role;
select t.ok((select email_reminders from public.profiles where id = :A::uuid) = false, 'Amina is off');
-- daily limit of 90
select t.val(:C, $$select 1$$);
insert into public.notices (user_id, kind, body, created_at) select :C::uuid, 'remind', 'x' || g, now() from generate_series(1, 91) g;
create temp table ids91 as select id, body from public.notices where user_id = :C::uuid and body like 'x%'; grant select on ids91 to service_role;
create temp table q (s text); grant all on q to service_role;
set local role service_role;
insert into q select (public.email_claim(id) ->> 'send') from ids91 order by length(body), body;
reset role;
select t.ok((select count(*) from q where s = 'true') = 89, 'stops at 90 emails a day (1 already sent today)');
select t.ok((select count(*) from public.email_log where status = 'skipped_quota') = 2, 'the rest are logged as skipped (still in the app)');

select n, 'FAIL', name, detail from t.results where not ok;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
