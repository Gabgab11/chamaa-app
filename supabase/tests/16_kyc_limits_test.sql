-- ID check limits (23 Dec): members of a chama only, 3 declined tries.
\set ON_ERROR_STOP 1
create schema t;
create table t.results (n serial, name text, ok boolean, detail text);
create function t.ok(c boolean, name text, detail text default null) returns void language sql as $$ insert into t.results (name, ok, detail) values (name, coalesce(c, false), detail) $$;
create function t.as_role(r text, uid uuid, q text) returns text language plpgsql as $$
declare st text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  execute format('set local role %I', r);
  begin execute q;
  exception when others then
    get stacked diagnostics st = returned_sqlstate; execute 'reset role'; return st || ':' || sqlerrm;
  end;
  execute 'reset role';
  return '';
end $$;
create function t.svc(q text) returns text language plpgsql as $$
declare r text;
begin
  execute 'set local role service_role';
  execute q into r;
  execute 'reset role';
  return r;
end $$;
create function t.st(uid uuid) returns text language sql as $$ select status::text from public.kyc_records where user_id = uid $$;

begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1', 'one@example.test', '{"first_name":"Test","last_name":"One","phone":"+254700000001","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-0000000000a2', 'two@example.test', '{"first_name":"Test","last_name":"Two","phone":"+254700000002","city":"Nairobi","country":"KE"}');

select t.ok(t.svc($q$select public.kyc_can_start('00000000-0000-0000-0000-0000000000a1')$q$) = 'join_first', 'no chama yet: no paid check');
create temp table ch as select gen_random_uuid() id;
insert into public.chamas (id, name, country, currency, contribution_minor, frequency, created_by, code) select id, 'Limits', 'KE', 'KES', 100000, 'weekly', '00000000-0000-0000-0000-0000000000a1', 'CH-KYCG2' from ch;
insert into public.chama_members (chama_id, user_id, rotation_pos, state) select id, '00000000-0000-0000-0000-0000000000a1'::uuid, 1, 'active'::public.member_state from ch union all select id, '00000000-0000-0000-0000-0000000000a2'::uuid, 2, 'invited' from ch;
select t.ok(t.svc($q$select public.kyc_can_start('00000000-0000-0000-0000-0000000000a1')$q$) = 'ok', 'active member may start');
select t.ok(t.svc($q$select public.kyc_can_start('00000000-0000-0000-0000-0000000000a2')$q$) = 'join_first', 'invited but not accepted: not yet');
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a1', 'sess-aaaaaaa1')$q$) = 'ok', 'session aaaaaaa1');
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a1', 'sess-aaaaaaa1')$q$) = 'ok', 'same unfinished session again: aaaaaaa1');
select t.svc($q$select public.kyc_apply_event('d1', 'sess-aaaaaaa1', '00000000-0000-0000-0000-0000000000a1', 'Declined', clock_timestamp())$q$);
select t.svc($q$select public.kyc_apply_event('decision:d1', 'sess-aaaaaaa1', '00000000-0000-0000-0000-0000000000a1', 'Declined', clock_timestamp())$q$);
select t.ok(app.kyc_tries_left('00000000-0000-0000-0000-0000000000a1') = 2, 'one decline reported twice counts once');
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a1', 'sess-aaaaaaa2')$q$) = 'ok', 'session aaaaaaa2');
select t.svc($q$select public.kyc_apply_event('d2a', 'sess-aaaaaaa2', '00000000-0000-0000-0000-0000000000a1', 'In Progress', clock_timestamp())$q$);
select t.svc($q$select public.kyc_apply_event('d2', 'sess-aaaaaaa2', '00000000-0000-0000-0000-0000000000a1', 'Abandoned', clock_timestamp())$q$);
select t.ok(app.kyc_tries_left('00000000-0000-0000-0000-0000000000a1') = 2, 'giving up halfway does not use a try');
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a1', 'sess-aaaaaaa3')$q$) = 'ok', 'session aaaaaaa3');
select t.svc($q$select public.kyc_apply_event('d3', 'sess-aaaaaaa3', '00000000-0000-0000-0000-0000000000a1', 'Declined', clock_timestamp())$q$);
select t.ok(t.svc($q$select public.kyc_can_start('00000000-0000-0000-0000-0000000000a1')$q$) = 'ok', 'third try allowed');
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a1', 'sess-aaaaaaa4')$q$) = 'ok', 'session aaaaaaa4');
select t.svc($q$select public.kyc_apply_event('d4', 'sess-aaaaaaa4', '00000000-0000-0000-0000-0000000000a1', 'Declined', clock_timestamp())$q$);
select t.ok(t.svc($q$select public.kyc_can_start('00000000-0000-0000-0000-0000000000a1')$q$) = 'no_tries', 'after 3 declines no more checks');
select t.ok(app.kyc_tries_left('00000000-0000-0000-0000-0000000000a2') = 3, 'another member is not affected');
select t.ok(t.as_role('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$select public.kyc_allow_again('00000000-0000-0000-0000-0000000000a1')$q$) like '42501%', 'member cannot give themselves more tries');
select t.ok(t.as_role('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$select public.kyc_can_start('00000000-0000-0000-0000-0000000000a2')$q$) like '42501%', 'member cannot ask about others');
select t.ok(t.as_role('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$select * from app.kyc_sessions$q$) like '42501%', 'session list is private');
select t.ok(t.as_role('authenticated', '00000000-0000-0000-0000-0000000000a1', $q$do $d$ begin if public.my_kyc() <> '{"gate":"no_tries","left":0}'::jsonb then raise exception 'bad'; end if; end $d$$q$) = '', 'member sees their own state');
select t.ok(t.as_role('anon', null, $q$select public.my_kyc()$q$) like '42501%', 'signed-out visitor sees nothing');
select t.ok(t.svc($q$select public.kyc_allow_again('00000000-0000-0000-0000-0000000000a1')$q$) in ('t','true'), 'support allows more tries');
select t.ok(app.kyc_tries_left('00000000-0000-0000-0000-0000000000a1') = 3, 'three new tries');
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a1', 'sess-aaaaaaa5')$q$) = 'ok', 'session aaaaaaa5');
select t.svc($q$select public.kyc_apply_event('d5', 'sess-aaaaaaa5', '00000000-0000-0000-0000-0000000000a1', 'Approved', clock_timestamp())$q$);
select t.ok(t.st('00000000-0000-0000-0000-0000000000a1') = 'verified', 'and can still be verified');
update public.chamas set active = false where id = (select id from ch);
select t.ok(app.kyc_gate('00000000-0000-0000-0000-0000000000a1') = 'join_first', 'a closed chama does not count');
select n, case when ok then 'PASS' else 'FAIL' end as result, name, detail from t.results order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
