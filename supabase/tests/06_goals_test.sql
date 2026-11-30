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
grant usage on schema t to authenticated;
grant all on t.results to authenticated; grant usage on sequence t.results_n_seq to authenticated;
begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'amina@x.co', '{"first_name":"Amina","last_name":"Otieno","phone":"+254712000001","city":"Kisumu","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000b', 'brian@x.co', '{"first_name":"Brian","last_name":"Mwangi","phone":"+254712000002","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000f', 'faith@x.co', '{"first_name":"Faith","last_name":"Outsider","phone":"+254712000006","city":"Embu","country":"KE"}');
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set F '''00000000-0000-0000-0000-00000000000f'''

-- personal
select t.ok(t.val(:B, $$select public.create_goal('', 'KES', 100, current_date + 30)$$) = 'bad_name', 'goal needs a name');
select t.ok(t.val(:B, $$select public.create_goal('School fees', 'KES', 0, current_date + 30)$$) = 'bad_amount', 'goal needs a target');
select t.ok(t.val(:B, $$select public.create_goal('School fees', 'KES', 5000000, current_date - 1)$$) = 'bad_date', 'goal date cannot be in the past');
select t.ok(t.val(:B, $$select public.create_goal('School fees', 'KES', 5000000, current_date + 90)$$) = 'created', 'member creates a personal goal');
create temp table g as select id from public.goals; grant select on g to authenticated;
select t.ok(t.as_user(:B, $$insert into public.goals (user_id, name, currency, target_minor, target_date) values (auth.uid(), 'x', 'KES', 1, current_date + 1)$$) like '42501%', 'goals only change through checked functions');
select t.ok(t.val(:B, $$select public.add_to_goal((select id from g), 1250000, 'November')$$) = 'added', 'put aside 12,500');
select t.ok(t.val(:B, $$select public.add_to_goal((select id from g), -1250001)$$) = 'below_zero', 'cannot take out more than saved');
select t.ok(t.val(:B, $$select public.add_to_goal((select id from g), -250000)$$) = 'added', 'took out 2,500');
select t.ok(t.val(:B, $$select saved_minor from public.my_goals() where kind = 'personal'$$) = '1000000', 'saved is exactly 10,000');
select t.ok(t.val(:A, $$select public.add_to_goal((select id from g), 100)$$) = 'not_found', 'nobody else can add to my goal');
select t.ok(t.val(:A, $$select count(*) from public.my_goals()$$) = '0', 'nobody else sees my goal');
select t.ok(t.val(:B, $$select public.add_to_goal((select id from g), 4000000)$$) = 'added', 'reached the target');
select t.ok(exists (select 1 from public.notices where user_id = :B::uuid and body = 'Goal reached: School fees. Well done!'), 'told when the goal is reached');
do $$ begin update public.goal_entries set amount_minor = 1; perform t.ok(false, 'goal lines cannot be edited');
exception when others then perform t.ok(sqlerrm like 'append_only%', 'goal lines cannot be edited'); end $$;
select t.ok(t.val(:B, $$select public.archive_goal((select id from g))$$) = 'archived' and t.val(:B, $$select count(*) from public.my_goals()$$) = '0', 'goal can be archived');

-- group
select t.as_user(:A, $$select public.create_chama('Umoja Savers','KE','KES',300000,'weekly',now()+interval '7 days')$$);
create temp table ids as select id as chama from public.chamas; grant select on ids to authenticated;
insert into public.chama_members (chama_id, user_id, rotation_pos) select chama, :B::uuid, 2 from ids;
select t.ok(t.as_user(:B, $$select public.create_chama_goal((select chama from ids), 'Land', 10000000, current_date + 365)$$) like '42501%', 'members cannot create group goals');
select t.ok(t.val(:A, $$select public.create_chama_goal((select chama from ids), 'Land', 10000000, current_date + 365)$$) = 'created', 'treasurer creates a group goal');
select t.ok(exists (select 1 from public.notices where user_id = :B::uuid and body like 'Umoja Savers has a new group goal: Land (KSh 100,000 by%'), 'members are told');
create temp table cg as select id from public.chama_goals; grant select on cg to authenticated;
select t.ok(t.val(:B, $$select public.add_chama_goal_payment((select id from cg), null, 500000, 'QGL0001')$$) = 'pending', 'member adds 5,000: waits for confirmation');
select t.ok(t.val(:B, $$select saved_minor || '/' || pending_minor from public.my_goals() where kind = 'group'$$) = '0/500000', 'pending money is not counted as saved');
select t.ok(t.as_user(:B, $$select public.add_chama_goal_payment((select id from cg), '00000000-0000-0000-0000-00000000000a', 500000, 'QGL0002')$$) like '42501%', 'members cannot add for someone else');
select t.ok(t.val(:B, $$select public.add_chama_goal_payment((select id from cg), null, 500000, 'QGL0001')$$) = 'reference_used', 'same code twice refused');
select t.ok(t.as_user(:B, $$select public.decide_chama_goal_payment((select id from public.chama_goal_entries limit 1), true)$$) like '42501%', 'members cannot confirm their own payment');
select t.ok(t.val(:A, $$select public.decide_chama_goal_payment((select id from public.chama_goal_entries limit 1), true)$$) = 'confirmed', 'treasurer confirms');
select t.ok(t.val(:A, $$select public.decide_chama_goal_payment((select id from public.chama_goal_entries limit 1), false)$$) = 'not_waiting', 'cannot decide twice');
select t.ok(t.val(:A, $$select public.add_chama_goal_payment((select id from cg), '00000000-0000-0000-0000-00000000000b', 9500000, 'EQ-99881')$$) = 'confirmed', 'treasurer records a payment: confirmed at once');
select t.ok(t.val(:B, $$select saved_minor || '/' || mine_minor from public.my_goals() where kind = 'group'$$) = '10000000/10000000', 'group goal saved 100,000, all from Brian');
select t.ok((select count(*) from public.notices where body = 'Umoja Savers reached its goal: Land!') = 2, 'everyone is told when the group goal is reached'); 
select t.ok(t.val(:B, $$select count(*) from public.goal_lines((select id from cg))$$) = '2', 'members see the goal''s payments');
select t.ok(t.val(:F, $$select count(*) from public.goal_lines((select id from cg))$$) = '0', 'outsiders see nothing');
select t.ok(t.val(:F, $$select count(*) from public.my_goals()$$) = '0', 'outsiders see no group goals');
select t.ok(t.val(:A, $$select public.close_chama_goal((select id from cg))$$) = 'closed', 'treasurer closes the goal');
select t.ok(t.val(:B, $$select public.add_chama_goal_payment((select id from cg), null, 100, 'QGL0003')$$) = 'closed', 'no payments into a closed goal');
do $$ begin update public.chama_goals set target_minor = 1; perform t.ok(false, 'group goal target cannot be edited');
exception when others then perform t.ok(sqlerrm like 'goal_immutable%', 'group goal target cannot be edited'); end $$;

select n, 'FAIL', name, detail from t.results where not ok;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
