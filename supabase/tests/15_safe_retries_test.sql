-- Safe retries: the same key does the work once (21 Dec).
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

-- chama
create temp table a as select t.val(:A, $$select public.once('key-chama-1','create_chama','{"p_name":"Retry","p_country":"KE","p_currency":"KES","p_contribution_minor":50000,"p_frequency":"weekly","p_first_due":"2099-01-01T09:00:00Z","p_approval":"two","p_penalty_minor":1000}')$$) r1,
  t.val(:A, $$select public.once('key-chama-1','create_chama','{"p_name":"Retry","p_country":"KE","p_currency":"KES","p_contribution_minor":50000,"p_frequency":"weekly","p_first_due":"2099-01-01T09:00:00Z","p_approval":"two","p_penalty_minor":1000}')$$) r2;
select t.ok((select count(*) from public.chamas where name = 'Retry') = 1, 'same key: one chama');
select t.ok((select r1 = r2 and r1 like '"%-%"' from a), 'the retry gets the same chama id back');
select t.ok((select approval_policy::text = 'two' and penalty_minor = 1000 and contribution_minor = 50000 from public.chamas where name = 'Retry'), 'all the details are kept');
select t.val(:A, $$select public.once('key-chama-2','create_chama','{"p_name":"Retry","p_country":"KE","p_currency":"KES","p_contribution_minor":50000,"p_frequency":"weekly","p_first_due":"2099-01-01T09:00:00Z"}')$$);
select t.ok((select count(*) from public.chamas where name = 'Retry') = 2, 'a new key is a new chama');
-- goals
select t.val(:B, $$select public.once('key-goal-1','create_goal','{"p_name":"Rent","p_currency":"KES","p_target_minor":900000,"p_date":"2027-06-01"}')$$), t.val(:B, $$select public.once('key-goal-1','create_goal','{"p_name":"Rent","p_currency":"KES","p_target_minor":900000,"p_date":"2027-06-01"}')$$);
select t.ok((select count(*) from public.goals where name = 'Rent') = 1, 'same key: one goal');
create temp table g as select id from public.goals where name = 'Rent'; grant select on g to authenticated;
select t.val(:B, $$select public.once('key-add-1','add_to_goal',jsonb_build_object('p_goal',(select id from g),'p_amount_minor',1000,'p_note',null))$$), t.val(:B, $$select public.once('key-add-1','add_to_goal',jsonb_build_object('p_goal',(select id from g),'p_amount_minor',1000,'p_note',null))$$);
select t.ok((select sum(amount_minor) from public.goal_entries) = 1000, 'same key: money counted once');
select t.val(:B, $$select public.once('key-add-2','add_to_goal',jsonb_build_object('p_goal',(select id from g),'p_amount_minor',1000,'p_note',null))$$);
select t.ok((select sum(amount_minor) from public.goal_entries) = 2000, 'adding the same amount again on purpose still counts');
select t.ok(t.val(:B, $$select public.once('key-bad-1','add_to_goal',jsonb_build_object('p_goal',(select id from g),'p_amount_minor',0))$$) = '"bad_amount"', 'a refused entry says why');
select t.ok(t.val(:B, $$select public.once('key-bad-1','add_to_goal',jsonb_build_object('p_goal',(select id from g),'p_amount_minor',500))$$) = '"added"', 'and can be corrected and sent again');
-- group goal, dispute, help
select t.val(:A, $$select public.once('key-gg-1','create_chama_goal',jsonb_build_object('p_chama',(select chama from ids),'p_name','Trip','p_target_minor',500000,'p_date','2027-06-01'))$$), t.val(:A, $$select public.once('key-gg-1','create_chama_goal',jsonb_build_object('p_chama',(select chama from ids),'p_name','Trip','p_target_minor',500000,'p_date','2027-06-01'))$$);
select t.ok((select count(*) from public.chama_goals) = 1, 'same key: one group goal');
select t.ok((select count(*) from public.notices where user_id = :B::uuid and body like '%new group goal%') = 1, 'members are told once');
select t.val(:B, $$select public.once('key-help-1','submit_support_request','{"p_category":"app","p_message":"The app is slow today","p_chama":null,"p_reference":null}')$$), t.val(:B, $$select public.once('key-help-1','submit_support_request','{"p_category":"app","p_message":"The app is slow today","p_chama":null,"p_reference":null}')$$);
select t.ok((select count(*) from public.support_requests) = 1, 'same key: one help request');
-- safety
select t.ok(t.as_user(:B, $$select public.once('key-gg-2','create_chama_goal',jsonb_build_object('p_chama',(select chama from ids),'p_name','X','p_target_minor',500000,'p_date','2027-06-01'))$$) like '42501%', 'a member still can''t do what only officials may');
select t.ok(t.val(:B, $$select public.once('key-chama-1','create_chama','{"p_name":"Brians","p_country":"KE","p_currency":"KES","p_contribution_minor":50000,"p_frequency":"weekly","p_first_due":"2099-01-01T09:00:00Z"}')$$) <> (select r1 from a), 'someone else''s key never returns their answer');
select t.ok(t.as_user(:B, $$select public.once('key-goal-1','add_to_goal','{}')$$) like '%bad_key%', 'a key can''t be reused for another action');
select t.ok(t.as_user(:B, $$select public.once('key-other-1','close_chama','{}')$$) like '%bad_function%', 'only the listed actions');
select t.ok(t.as_user(:B, $$select * from app.request_keys$$) <> '', 'the key list can''t be read');
select t.ok(not has_function_privilege('anon', 'public.once(text, text, jsonb)', 'execute'), 'not callable without signing in');
commit;
select string_agg(case when ok then 'PASS ' else 'FAIL ' end || name || coalesce(' — ' || detail, ''), E'\n' order by n) || E'\n' || count(*) filter (where ok) || '/' || count(*) || ' passed' from t.results;
