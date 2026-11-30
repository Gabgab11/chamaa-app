-- Step 16: create a chama, invite, request to join, accept/decline. ./run_local.sh 03_join_test.sql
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

-- create
create temp table k (chama uuid, code text);
grant all on k to authenticated, anon;
insert into k (chama) select t.q('authenticated', :A, $q$select public.create_chama('Umoja Savers', 'KE', 'KES', 50000, 'weekly', now() + interval '7 days')::text$q$)::uuid;
update k set code = (select code from public.chamas where id = k.chama);
select t.ok((select code ~ '^CH-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$' from k), 'new chama gets an 8-character code without look-alike letters', (select code from k));
select t.ok((select role = 'treasurer' and state = 'active' from public.chama_members where chama_id = (select chama from k)), 'creator becomes active treasurer');
select t.ok(t.q('authenticated', :A, $q$select count(*)::text from public.my_chamas() where code is not null$q$) = '1', 'creator sees the chama with its code');
select t.ok(t.q('authenticated', :A, $q$select public.create_chama(' ', 'KE', 'KES', 100, 'weekly', now() + interval '1 day')::text$q$) = 'ERR:P0001', 'blank name refused');
select t.ok(t.q('anon', null, $q$select count(*)::text from public.my_chamas()$q$) = 'ERR:42501', 'anonymous cannot list chamas');

-- preview by code (messy input is cleaned up)
select t.ok(t.q('authenticated', :B, format($q$select name from public.chama_preview(%L)$q$, lower(replace((select code from k), '-', ' ')))) = 'Umoja Savers', 'preview finds the chama from a lower-case, spaced code');
select t.ok(t.q('authenticated', :B, format($q$select name from public.chama_preview(%L)$q$, substr((select code from k), 4))) = 'Umoja Savers', 'preview works without the CH- prefix');
select t.ok(t.q('authenticated', :B, $q$select count(*)::text from public.chama_preview('CH-ZZZZZZZZ')$q$) = '0', 'wrong code finds nothing');
select t.ok(t.q('anon', null, $q$select count(*)::text from public.chama_preview('CH-ZZZZZZZZ')$q$) = 'ERR:42501', 'anonymous cannot preview');

-- request to join
select t.ok(t.q('authenticated', :B, format($q$select public.request_join(%L)$q$, (select code from k))) = 'requested', 'Brian asks to join');
select t.ok(t.q('authenticated', :B, format($q$select public.request_join(%L)$q$, (select code from k))) = 'already_requested', 'asking twice is harmless');
select t.ok(t.q('authenticated', :B, $q$select state::text || '|' || coalesce(code, 'hidden') from public.my_chamas()$q$) = 'invited|hidden', 'pending member sees the request but not the code');
select t.ok(t.q('authenticated', :B, format($q$select count(*)::text from public.chama_roster(%L)$q$, (select chama from k))) = '0', 'pending member cannot see the member list');
select t.ok(t.q('authenticated', :B, $q$select count(*)::text from public.chamas$q$) = '0', 'pending member cannot read the chama record');
select t.ok(t.q('authenticated', :A, $q$select pending::text from public.my_chamas()$q$) = '1', 'treasurer sees 1 request waiting');
select t.ok((select count(*) from public.notices where user_id = :A and kind = 'join' and body like 'Brian asked to join Umoja Savers%') = 1, 'treasurer is notified by name');

-- only officials decide
select t.ok(t.q('authenticated', :B, format($q$select public.decide_join(%L, %L, true)$q$, (select chama from k), :B)) = 'ERR:42501', 'Brian cannot accept himself');
select t.ok(t.q('authenticated', :C, format($q$select public.decide_join(%L, %L, true)$q$, (select chama from k), :B)) = 'ERR:42501', 'an outsider cannot accept anyone');
select t.ok(t.q('anon', null, format($q$select public.decide_join(%L, %L, true)$q$, (select chama from k), :B)) = 'ERR:42501', 'anonymous cannot accept anyone');
select t.ok(t.q('authenticated', :A, format($q$select public.decide_join(%L, %L, true)$q$, (select chama from k), :B)) = 'accepted', 'treasurer accepts Brian');
select t.ok(t.q('authenticated', :A, format($q$select public.decide_join(%L, %L, true)$q$, (select chama from k), :B)) = 'not_pending', 'accepting twice does nothing');
select t.ok((select count(*) from public.notices where user_id = :B and body like 'You''re in!%') = 1, 'Brian is told he is in');
select t.ok(t.q('authenticated', :B, format($q$select count(*)::text from public.chama_roster(%L)$q$, (select chama from k))) = '2', 'Brian now sees both members');
select t.ok(t.q('authenticated', :B, $q$select (code is not null)::text from public.my_chamas()$q$) = 'true', 'Brian now sees the code');
select t.ok(t.q('authenticated', :B, format($q$select public.request_join(%L)$q$, (select code from k))) = 'already_member', 'joining again says already a member');
select t.ok((select rotation_pos from public.chama_members where user_id = :B) = 2, 'Brian is second in the rotation');

-- members cannot change roles or states directly
select t.ok(t.q('authenticated', :B, format($q$update public.chama_members set role = 'chair' where user_id = %L returning 'changed'$q$, :B)) like 'ERR:%', 'member cannot make himself chair');

-- invites
select t.ok(t.q('authenticated', :B, format($q$select public.invite_contact(%L, 'Dee@Example.test')$q$, (select chama from k))) = 'invited', 'member invites Dee by email');
select t.ok(t.q('authenticated', :A, format($q$select public.invite_contact(%L, 'dee@example.test')$q$, (select chama from k))) = 'already_invited', 'same email is not invited twice');
select t.ok(t.q('authenticated', :B, format($q$select public.invite_contact(%L, 'not an email')$q$, (select chama from k))) = 'bad_contact', 'bad contact refused');
select t.ok(t.q('authenticated', :B, format($q$select public.invite_contact(%L, '+254 700 000 009')$q$, (select chama from k))) = 'invited', 'invite by phone');
select t.ok(t.q('authenticated', :C, format($q$select public.invite_contact(%L, 'x@example.test')$q$, (select chama from k))) = 'ERR:42501', 'outsider cannot invite');
select t.ok(t.q('authenticated', :C, $q$select count(*)::text from public.invites$q$) = '0', 'outsider sees no invites');
select t.ok(t.q('authenticated', :A, $q$select count(*)::text from public.invites$q$) = '2', 'treasurer sees all invites');

-- the invited person joins: the invite is marked answered; then declined; then can ask again
select t.ok(t.q('authenticated', :D, format($q$select public.request_join(%L)$q$, (select code from k))) = 'requested', 'Dee asks to join');
select t.ok((select accepted_by from public.invites where contact = 'dee@example.test') = :D, 'Dee''s invite shows as answered');
select t.ok(t.q('authenticated', :A, format($q$select public.decide_join(%L, %L, false)$q$, (select chama from k), :D)) = 'declined', 'treasurer declines Dee');
select t.ok((select state from public.chama_members where user_id = :D) = 'left', 'declined request is kept as history');
select t.ok(t.q('authenticated', :D, $q$select count(*)::text from public.my_chamas()$q$) = '0', 'declined chama leaves Dee''s list');
select t.ok(t.q('authenticated', :D, format($q$select public.request_join(%L)$q$, (select code from k))) = 'requested', 'Dee can ask again later');

-- chama code can't be read by non-members through the table
select t.ok(t.q('authenticated', :C, $q$select count(*)::text from public.chamas$q$) = '0', 'outsider cannot list chamas or codes');

select n, case when ok then 'PASS' else 'FAIL' end as result, name, detail from t.results order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
