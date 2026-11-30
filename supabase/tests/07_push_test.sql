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
grant usage on schema t to authenticated, service_role;
grant all on t.results to authenticated, service_role; grant usage on sequence t.results_n_seq to authenticated, service_role;
begin;
-- on Supabase the server role can read tables; the local stand-in needs it spelled out
grant select on all tables in schema public to service_role;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'amina@x.co', '{"first_name":"Amina","last_name":"Otieno","phone":"+254712000001","city":"Kisumu","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000b', 'brian@x.co', '{"first_name":"Brian","last_name":"Mwangi","phone":"+254712000002","city":"Nairobi","country":"KE"}');
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
select t.ok(t.val(:A, $$select public.register_push_device('https://evil.example.com/push/abcdefghijklmnop')$$) = 'bad_endpoint', 'only real push services are accepted');
select t.ok(t.val(:A, $$select public.register_push_device('http://fcm.googleapis.com/fcm/send/abcdefghijk')$$) = 'bad_endpoint', 'https only');
select t.ok(t.val(:A, $$select public.register_push_device('https://fcm.googleapis.com/fcm/send/phone-one-abcdef')$$) = 'on', 'Android phone turned on');
select t.ok(t.val(:A, $$select public.register_push_device('https://web.push.apple.com/QH-iphone-abcdef')$$) = 'on', 'iPhone turned on');
select t.ok(t.val(:A, $$select count(*) from public.push_devices$$) = '2', 'Amina sees her two phones');
select t.ok(t.val(:B, $$select count(*) from public.push_devices$$) = '0', 'Brian sees none of them');
select t.ok(t.as_user(:B, $$insert into public.push_devices (user_id, endpoint) values (auth.uid(), 'https://fcm.googleapis.com/fcm/send/x-abcdefghijk')$$) like '42501%', 'no direct writes');
select t.ok(t.val(:B, $$select public.register_push_device('https://fcm.googleapis.com/fcm/send/phone-one-abcdef')$$) = 'on', 'Brian signs in on the same Android phone');
select t.ok((select user_id from public.push_devices where endpoint like '%phone-one%') = :B::uuid, 'that phone now notifies Brian, not Amina');
select t.ok(t.val(:A, $$select public.remove_push_device('https://fcm.googleapis.com/fcm/send/phone-one-abcdef')$$) = 'off' and (select count(*) from public.push_devices) = 2, 'Amina cannot remove Brian''s phone');
select t.ok(t.as_user(:A, $$select public.push_claim(gen_random_uuid())$$) like '42501%', 'the app cannot claim messages (server only)');
select t.ok(t.as_user(:A, $$select public.push_latest('x')$$) like '42501%', 'the app cannot read push text (server only)');
-- a new bell message (no pg_net here: must still insert fine)
insert into public.notices (user_id, kind, body, created_at) values (:A::uuid, 'pay', 'Umoja: your payment of KSh 3,000 was recorded.', now() + interval '1 second');
select t.ok((select count(*) from public.notices where user_id = :A::uuid and kind = 'pay') = 1, 'bell message saved even when sending is unavailable');
set local role service_role;
select t.ok((select (public.push_claim((select id from public.notices where kind = 'pay')))->>'send') = 'true', 'server claims a fresh message');
select t.ok((select jsonb_array_length((public.push_claim((select id from public.notices where kind = 'pay')))->'endpoints')) is null
         and (select (public.push_claim((select id from public.notices where kind = 'pay')))->>'send') = 'false', 'a message is sent only once');
reset role;
insert into public.notices (user_id, kind, body, created_at) values (:A::uuid, 'remind', 'old', now() - interval '1 hour');
set local role service_role;
select t.ok((select (public.push_claim((select id from public.notices where body = 'old')))->>'send') = 'false', 'old messages are never sent');
select t.ok((select public.push_latest('https://web.push.apple.com/QH-iphone-abcdef')->>'kind') = 'pay', 'phone text uses the newest message kind only');
select t.ok(not (public.push_latest('https://web.push.apple.com/QH-iphone-abcdef')::text like '%3,000%'), 'no amounts in what the phone shows');
select public.push_forget('https://web.push.apple.com/QH-iphone-abcdef');
reset role;
select t.ok((select count(*) from public.push_devices where user_id = :A::uuid) = 0, 'a dead phone is forgotten');
select n, 'FAIL', name, detail from t.results where not ok;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
