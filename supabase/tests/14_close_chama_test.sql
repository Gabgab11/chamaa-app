-- Delete or close a chama (9 Dec).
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

-- ---------- a chama with no money history: deleted ----------
select t.ok((select role from public.chama_members where user_id = :A::uuid) = 'treasurer', 'the creator starts as treasurer');
select t.ok(t.val(:B, $$select public.chama_close_check((select chama from ids)) ->> 'reason'$$) = 'not_allowed', 'members cannot delete the chama');
select t.ok(t.as_user(:B, $$select public.close_chama((select chama from ids), 'Umoja Savers')$$) like '%not_allowed%', 'members cannot delete the chama (direct call)');
select t.ok(t.val(:A, $$select public.chama_close_check((select chama from ids)) ->> 'mode'$$) = 'delete', 'no money ever recorded: it can be deleted');
select t.ok(t.as_user(:A, $$select public.close_chama((select chama from ids), 'Umoja')$$) like '%name_mismatch%', 'the name has to be typed exactly');
select t.ok(t.val(:A, $$select public.close_chama((select chama from ids), '  umoja savers ')$$) = 'deleted', 'creator deletes it (name check ignores case and spaces)');
select t.ok((select not active and close_kind = 'deleted' and closed_by = :A::uuid from public.chamas where id = (select chama from ids)), 'marked deleted, with who did it');
select t.ok(t.val(:A, $$select count(*) from public.my_chamas()$$) = '0' and t.val(:B, $$select count(*) from public.my_chamas()$$) = '0', 'gone from everyone''s list');
select t.ok((select count(*) from public.notices where user_id = :B::uuid and kind = 'alert' and body like '%deleted%') = 1, 'members are told');
select t.ok((select count(*) from public.notices where user_id = :A::uuid and body like '%deleted the chama%') = 0, 'the chair isn''t notified about their own action');
select t.ok(t.val(:D, $$select count(*) from public.chama_preview((select code from public.chamas where id = (select chama from ids)))$$) = '0', 'nobody can join it any more');
select t.ok(t.as_user(:A, $$select public.close_chama((select chama from ids), 'Umoja Savers')$$) like '%not_found%', 'can''t be deleted twice');

-- ---------- who may delete ----------
select t.as_user(:A, $$select public.create_chama('Tujenge','KE','KES',100000,'weekly',now()+interval '7 days')$$);
insert into public.chama_members (chama_id, user_id, role, rotation_pos) select id, :B::uuid, 'chair', 2 from public.chamas where name = 'Tujenge';
insert into public.chama_members (chama_id, user_id, role, rotation_pos) select id, :C::uuid, 'member', 3 from public.chamas where name = 'Tujenge';
select t.ok(t.val(:C, $$select public.chama_close_check((select id from public.chamas where name = 'Tujenge')) ->> 'reason'$$) = 'not_allowed', 'a member of that chama cannot');
select t.ok(t.val(:B, $$select public.close_chama((select id from public.chamas where name = 'Tujenge'), 'Tujenge')$$) = 'deleted', 'the chair can');

-- ---------- a chama with history: closed, records kept ----------
select t.as_user(:A, $$select public.create_chama('Harambee Group','KE','KES',100000,'weekly',now()+interval '7 days')$$);
create temp table ids2 as select id as chama from public.chamas where name = 'Harambee Group'; grant select on ids2 to authenticated, service_role;
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :B::uuid, 2 from ids2;
select t.val(:A, $$select public.start_cycle((select chama from ids2), now() + interval '7 days')$$);
select t.ok(t.val(:A, $$select public.chama_close_check((select chama from ids2)) ->> 'mode'$$) = 'blocked', 'can''t close while a rotation is running', t.val(:A, $$select public.chama_close_check((select chama from ids2))::text$$));
select t.ok(t.as_user(:A, $$select public.close_chama((select chama from ids2), 'Harambee Group')$$) <> '', 'close is refused while a rotation is running');
create temp table rc as select t.val(:A::uuid, format($q$select public.record_contribution(%L, %L, 100000, 'mpesa', 'QZX12345', 'kz1')$q$, (select id from public.cycles where chama_id = (select chama from ids2)), :A::uuid)) as r;
set local session_replication_role = replica;
update public.cycles set closed_at = now() where chama_id = (select chama from ids2);
update public.rounds set ended_at = now() where chama_id = (select chama from ids2);
update public.payouts set state = 'successful' where chama_id = (select chama from ids2);
set local session_replication_role = origin;
select t.ok(t.val(:A, $$select public.chama_close_check((select chama from ids2)) ->> 'mode'$$) = 'close', 'with money history it is closed, not deleted');
select t.ok(t.val(:A, $$select public.close_chama((select chama from ids2), 'Harambee Group')$$) = 'closed', 'creator closes it');
select t.ok((select count(*) from public.contributions where chama_id = (select chama from ids2)) >= 1, 'payment records are kept', (select r from rc));
select t.ok((select count(*) from public.notices where user_id = :B::uuid and body like '%closed%receipts are kept%') = 1, 'members are told their records are kept');
select t.ok(t.val(:A, $$select count(*) from public.my_chamas()$$) = '0', 'closed chama leaves the list');
select t.ok(not has_function_privilege('anon', 'public.close_chama(uuid, text)', 'execute'), 'not callable without signing in');
commit;
select string_agg(case when ok then 'PASS ' else 'FAIL ' end || name || coalesce(' — ' || detail, ''), E'\n' order by n) || E'\n' || count(*) filter (where ok) || '/' || count(*) || ' passed' from t.results;
