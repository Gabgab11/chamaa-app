-- Step 17: rules, roles and change history. ./run_local.sh 04_rules_roles_test.sql
\set ON_ERROR_STOP 1
create schema t;
create table t.results (n serial, name text, ok boolean, detail text);
create function t.ok(c boolean, name text, detail text default null) returns void language sql as $$ insert into t.results (name, ok, detail) values (name, coalesce(c, false), detail) $$;
-- run a query as a role/user and return its single text value, or 'ERR:<sqlstate>'
create function t.q(r text, uid uuid, q text) returns text language plpgsql as $$
declare st text; v text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  execute format('set local role %I', r);
  begin execute q into v;
  exception when others then get stacked diagnostics st = returned_sqlstate; execute 'reset role'; return 'ERR:' || st; end;
  execute 'reset role';
  return coalesce(v, '<null>');
end $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;

begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1', 'amina@example.test', '{"first_name":"Amina","last_name":"Test","phone":"+254700000001","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-0000000000b2', 'brian@example.test', '{"first_name":"Brian","last_name":"Test","phone":"+254700000002","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-0000000000c3', 'chen@example.test',  '{"first_name":"Chen","last_name":"Test","phone":"+254700000003","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-0000000000d4', 'dee@example.test',   '{"first_name":"Dee","last_name":"Test","phone":"+254700000004","city":"Nairobi","country":"KE"}');
\set A '''00000000-0000-0000-0000-0000000000a1'''
\set B '''00000000-0000-0000-0000-0000000000b2'''
\set C '''00000000-0000-0000-0000-0000000000c3'''
\set D '''00000000-0000-0000-0000-0000000000d4'''


create temp table k (chama uuid, code text);
grant all on k to authenticated, anon;
insert into k (chama) select t.q('authenticated', :A, $q$select public.create_chama('Umoja Savers', 'KE', 'KES', 50000, 'weekly', now() + interval '7 days')::text$q$)::uuid;
update k set code = (select code from public.chamas where id = k.chama);
select t.q('authenticated', :B, format($q$select public.request_join(%L)$q$, (select code from k)));
select t.q('authenticated', :C, format($q$select public.request_join(%L)$q$, (select code from k)));
select t.q('authenticated', :D, format($q$select public.request_join(%L)$q$, (select code from k)));
select t.q('authenticated', :A, format($q$select public.decide_join(%L, %L, true)$q$, (select chama from k), :B));
select t.q('authenticated', :A, format($q$select public.decide_join(%L, %L, true)$q$, (select chama from k), :C));
delete from public.notices;

-- rules: only officials
select t.ok(t.q('authenticated', :B, format($q$select public.update_rules(%L, 'Hacked', 1, 'weekly', 0, 'auto')$q$, (select chama from k))) = 'ERR:42501', 'member cannot change the rules');
select t.ok(t.q('authenticated', :D, format($q$select public.update_rules(%L, 'Hacked', 1, 'weekly', 0, 'auto')$q$, (select chama from k))) = 'ERR:42501', 'pending member cannot change the rules');
select t.ok(t.q('anon', null, format($q$select public.update_rules(%L, 'Hacked', 1, 'weekly', 0, 'auto')$q$, (select chama from k))) = 'ERR:42501', 'anonymous cannot change the rules');
select t.ok(t.q('authenticated', :A, format($q$select public.update_rules(%L, 'Umoja Savers', 50000, 'weekly', 0, 'auto')$q$, (select chama from k))) = 'no_change', 'saving the same rules changes nothing');
select t.ok(t.q('authenticated', :A, format($q$select public.update_rules(%L, '  ', 50000, 'weekly', 0, 'auto')$q$, (select chama from k))) = 'bad_name', 'blank name refused');
select t.ok(t.q('authenticated', :A, format($q$select public.update_rules(%L, 'Umoja', 0, 'weekly', 0, 'auto')$q$, (select chama from k))) = 'bad_amount', 'zero contribution refused');
select t.ok(t.q('authenticated', :A, format($q$select public.update_rules(%L, 'Umoja', 100, 'weekly', -5, 'auto')$q$, (select chama from k))) = 'bad_amount', 'negative penalty refused');
select t.ok(t.q('authenticated', :A, format($q$select public.update_rules(%L, 'Umoja Savers', 50000, 'weekly', 0, 'two')$q$, (select chama from k))) = 'needs_two_officials', '"2 officials" needs two officials');
select t.ok(t.q('authenticated', :A, format($q$select public.update_rules(%L, 'Umoja Savers Group', 75000, 'monthly', 5000, 'one')$q$, (select chama from k))) = 'updated', 'treasurer updates the rules');
select t.ok((select name = 'Umoja Savers Group' and contribution_minor = 75000 and frequency = 'monthly' and penalty_minor = 5000 and approval_policy = 'one' and currency = 'KES' from public.chamas where id = (select chama from k)), 'rules saved; currency unchanged');
select t.ok((select count(*) from public.chama_changes where kind = 'rules' and detail ? 'contribution_minor' and detail -> 'contribution_minor' ->> 'from' = '50000') = 1, 'change history records old and new values');
select t.ok((select count(*) from public.notices where body like 'The rules of Umoja Savers Group were updated%') = 2, 'both other members are told');
select t.ok((select count(*) from public.notices where user_id = :A) = 0, 'the person who changed it is not notified');

-- roles
select t.ok(t.q('authenticated', :B, format($q$select public.set_role(%L, %L, 'chair')$q$, (select chama from k), :B)) = 'ERR:42501', 'member cannot make himself chair');
select t.ok(t.q('authenticated', :A, format($q$select public.set_role(%L, %L, 'chair')$q$, (select chama from k), :D)) = 'not_active', 'pending member cannot get a role');
select t.ok(t.q('authenticated', :A, format($q$select public.set_role(%L, %L, 'member')$q$, (select chama from k), :A)) = 'needs_treasurer', 'treasurer cannot just drop the role');
select t.ok(t.q('authenticated', :A, format($q$select public.set_role(%L, %L, 'chair')$q$, (select chama from k), :B)) = 'updated', 'treasurer makes Brian chair');
select t.ok(t.q('authenticated', :A, format($q$select public.set_role(%L, %L, 'chair')$q$, (select chama from k), :B)) = 'no_change', 'same role again changes nothing');
select t.ok((select count(*) from public.notices where user_id = :B and body like 'You are now the chair%') = 1, 'Brian is told he is chair');
select t.ok(t.q('authenticated', :A, $q$select officials::text from public.my_chamas()$q$) = '2', 'two officials now');
select t.ok(t.q('authenticated', :B, format($q$select public.update_rules(%L, 'Umoja Savers Group', 75000, 'monthly', 5000, 'two')$q$, (select chama from k))) = 'updated', 'chair can now set "2 officials"');
select t.ok(t.q('authenticated', :A, format($q$select public.set_role(%L, %L, 'member')$q$, (select chama from k), :B)) = 'policy_needs_two', 'cannot remove the chair while 2 officials are required');
select t.ok(t.q('authenticated', :A, format($q$select public.set_role(%L, %L, 'chair')$q$, (select chama from k), :C)) = 'updated', 'chair can move to Chen: two officials remain');
select t.ok((select string_agg(p.first_name || ':' || m.role, ',' order by p.first_name) from public.chama_members m join public.profiles p on p.id = m.user_id where m.chama_id = (select chama from k) and m.state = 'active') = 'Amina:treasurer,Brian:member,Chen:chair', 'Brian handed the chair to Chen');
select t.ok((select count(*) from public.notices where user_id = :B and body like 'You handed over the chair role%') = 1, 'Brian is told he handed over the chair');
-- hand the treasurer role to Brian: Amina becomes a member, Chen stays chair, so two officials remain
select t.ok(t.q('authenticated', :A, format($q$select public.set_role(%L, %L, 'treasurer')$q$, (select chama from k), :B)) = 'updated', 'treasurer hands over to Brian');
select t.ok((select string_agg(p.first_name || ':' || m.role, ',' order by p.first_name) from public.chama_members m join public.profiles p on p.id = m.user_id where m.chama_id = (select chama from k) and m.state = 'active') = 'Amina:member,Brian:treasurer,Chen:chair', 'roles after the handover');
select t.ok((select count(*) from public.chama_members where chama_id = (select chama from k) and role = 'treasurer') = 1, 'still exactly one treasurer');
select t.ok(t.q('authenticated', :A, format($q$select public.update_rules(%L, 'Mine now', 1, 'weekly', 0, 'auto')$q$, (select chama from k))) = 'ERR:42501', 'Amina is no longer an official');
select t.ok(t.q('authenticated', :B, format($q$select public.set_role(%L, %L, 'treasurer')$q$, (select chama from k), :C)) = 'policy_needs_two', 'moving treasurer to the chair would leave one official');
select t.ok(t.q('authenticated', :B, format($q$select public.update_rules(%L, 'Umoja Savers Group', 75000, 'monthly', 5000, 'one')$q$, (select chama from k))) = 'updated', 'new treasurer relaxes approval to 1 official');
select t.ok(t.q('authenticated', :B, format($q$select public.set_role(%L, %L, 'treasurer')$q$, (select chama from k), :C)) = 'updated', 'now the chair can become treasurer');
select t.ok((select string_agg(p.first_name || ':' || m.role, ',' order by p.first_name) from public.chama_members m join public.profiles p on p.id = m.user_id where m.chama_id = (select chama from k) and m.state = 'active') = 'Amina:member,Brian:member,Chen:treasurer', 'chair moved to treasurer, chair seat now empty');

-- the database itself refuses a second treasurer, whoever tries
select t.ok((select t.q('postgres', null, format($q$update public.chama_members set role = 'treasurer' where chama_id = %L and user_id = %L returning 'x'$q$, (select chama from k), :A))) like 'ERR:23505', 'a second treasurer is impossible');

-- history
select t.ok(t.q('authenticated', :A, format($q$select count(*)::text from public.chama_history(%L)$q$, (select chama from k))) = (select count(*)::text from public.chama_changes), 'members can read the change history');
select t.ok(t.q('authenticated', :A, format($q$select actor_first || '>' || target_first from public.chama_history(%L) where kind = 'role' order by at, (detail->>'to') limit 1$q$, (select chama from k))) = 'Amina>Brian', 'history shows who changed whose role');
select t.ok(t.q('authenticated', :D, format($q$select count(*)::text from public.chama_history(%L)$q$, (select chama from k))) = '0', 'pending member cannot read the history');
select t.ok(t.q('authenticated', :D, $q$select count(*)::text from public.chama_changes$q$) = '0', 'pending member cannot read the history table');
select t.ok(t.q('authenticated', :B, $q$delete from public.chama_changes returning 'x'$q$) like 'ERR:%', 'members cannot delete history');
select t.ok(t.q('postgres', null, $q$delete from public.chama_changes returning 'x'$q$) = 'ERR:42501', 'even the database owner cannot delete history');
select t.ok(t.q('postgres', null, $q$update public.chama_changes set detail = '{}' returning 'x'$q$) = 'ERR:42501', 'or edit it');
select t.ok(t.q('authenticated', :A, $q$select penalty_minor::text from public.my_chamas()$q$) = '5000', 'my chamas includes the late penalty');

select n, case when ok then 'PASS' else 'FAIL' end as result, name, detail from t.results order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
