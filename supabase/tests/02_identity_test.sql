-- Identity check (Didit) rules. Run after the migrations: ./run_local.sh 02_identity_test.sql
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

select t.ok(t.st('00000000-0000-0000-0000-0000000000a1') = 'none', 'new member starts unverified');

-- members cannot start sessions or write results themselves
select t.ok(t.as_role('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a1', 'sess-aaaaaaaa')$q$) like '42501%',
  'member cannot record a session');
select t.ok(t.as_role('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $q$select public.kyc_apply_event('e0', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a1', 'Approved', now())$q$) like '42501%',
  'member cannot mark themselves approved');
select t.ok(t.as_role('anon', null,
  $q$select public.kyc_apply_event('e0', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a1', 'Approved', now())$q$) like '42501%',
  'anonymous caller cannot write results');
select t.ok(t.as_role('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $q$update public.kyc_records set status = 'verified' where user_id = '00000000-0000-0000-0000-0000000000a1'$q$) <> ''
  or t.st('00000000-0000-0000-0000-0000000000a1') = 'none',
  'member cannot update their own status row');
select t.ok(t.as_role('authenticated', '00000000-0000-0000-0000-0000000000a1',
  $q$select * from app.kyc_events$q$) like '42501%', 'members cannot see provider events');

-- server records the session
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a1', 'sess-aaaaaaaa')$q$) = 'ok', 'server records a session');
select t.ok(t.st('00000000-0000-0000-0000-0000000000a1') = 'pending', 'status becomes pending');
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a9', 'sess-zzzzzzzz')$q$) = 'no_member', 'unknown member gets no session');

-- events must match the member that owns the session
select t.ok(t.svc($q$select public.kyc_apply_event('e1', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a2', 'Approved', now())$q$) = 'unknown_session',
  'event for another member''s session is ignored');
select t.ok(t.st('00000000-0000-0000-0000-0000000000a2') = 'none', 'other member stays unverified');
select t.ok(t.svc($q$select public.kyc_apply_event('e2', 'sess-unknown1', '00000000-0000-0000-0000-0000000000a1', 'Approved', now())$q$) = 'unknown_session',
  'unknown session creates nothing');
select t.ok(t.svc($q$select public.kyc_apply_event('e3', 'sess-aaaaaaaa', 'not-a-uuid', 'Approved', now())$q$) = 'unknown_session',
  'bad vendor_data is ignored');

-- in progress, then in review, then approved
select t.ok(t.svc($q$select public.kyc_apply_event('e4', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a1', 'In Progress', '2026-11-28 10:00+00')$q$) = 'applied', 'in progress applied');
select t.ok(t.svc($q$select public.kyc_apply_event('e5', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a1', 'In Review', '2026-11-28 10:05+00')$q$) = 'applied', 'in review applied');
select t.ok(t.st('00000000-0000-0000-0000-0000000000a1') = 'in_review', 'status is in_review');
select t.ok(t.svc($q$select public.kyc_apply_event('e5', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a1', 'Approved', '2026-11-28 10:09+00')$q$) = 'duplicate', 'same event id is applied once');
select t.ok(t.st('00000000-0000-0000-0000-0000000000a1') = 'in_review', 'duplicate did not change status');
select t.ok(t.svc($q$select public.kyc_apply_event('e6', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a1', 'Approved', '2026-11-28 10:10+00')$q$) = 'applied', 'approval applied');
select t.ok(t.st('00000000-0000-0000-0000-0000000000a1') = 'verified', 'member is verified');

-- out of order: an older event cannot undo a newer one
select t.ok(t.svc($q$select public.kyc_apply_event('e7', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a1', 'In Progress', '2026-11-28 10:01+00')$q$) = 'stale', 'older event is stale');
select t.ok(t.st('00000000-0000-0000-0000-0000000000a1') = 'verified', 'still verified after stale event');
select t.ok(t.svc($q$select public.kyc_apply_event('e8', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a1', 'Abandoned', '2026-11-28 10:20+00')$q$) = 'kept_verified', 'later abandon keeps verified');
select t.ok(t.svc($q$select public.kyc_apply_event('e9', 'sess-aaaaaaaa', '00000000-0000-0000-0000-0000000000a1', 'Something New', '2026-11-28 10:21+00')$q$) = 'ignored', 'unknown status ignored');
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a1', 'sess-bbbbbbbb')$q$) = 'already_verified', 'verified member cannot be reset with a new session');

-- declined
select t.ok(t.svc($q$select public.kyc_record_session('00000000-0000-0000-0000-0000000000a2', 'sess-cccccccc')$q$) = 'ok', 'second member session');
select t.ok(t.svc($q$select public.kyc_apply_event('e10', 'sess-cccccccc', '00000000-0000-0000-0000-0000000000a2', 'Declined', now())$q$) = 'applied', 'decline applied');
select t.ok(t.st('00000000-0000-0000-0000-0000000000a2') = 'rejected', 'member is rejected');

-- members see only their own row
select t.ok(t.as_role('authenticated', '00000000-0000-0000-0000-0000000000a2',
  $q$do $d$ begin if (select count(*) from public.kyc_records) <> 1 then raise exception 'sees others'; end if; end $d$$q$) = '',
  'member sees only their own identity row');

select n, case when ok then 'PASS' else 'FAIL' end as result, name, detail from t.results order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
