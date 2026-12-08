-- Welcome email (8 Dec): one welcome notice per person when their email is confirmed; the email route sends it.
\set ON_ERROR_STOP 1
create schema t;
create table t.results (n serial, name text, ok boolean, detail text);
create function t.ok(c boolean, name text, detail text default null) returns void language sql as $$ insert into t.results (name, ok, detail) values (name, coalesce(c, false), detail) $$;
begin;
-- Confirmed at sign-up (local stub confirms by default)
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'amina@x.co', '{"first_name":"Amina","last_name":"Otieno","phone":"+254712000001","city":"Kisumu","country":"KE"}');
-- Not confirmed yet
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
 ('00000000-0000-0000-0000-00000000000b', 'brian@x.co', '{"first_name":"Brian","last_name":"Mwangi","phone":"+254712000002","city":"Nairobi","country":"KE"}', null);
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
select t.ok((select count(*) from public.notices where user_id = :A::uuid and kind = 'welcome') = 1, 'welcome notice when confirmed at sign-up');
select t.ok((select count(*) from public.notices where user_id = :B::uuid and kind = 'welcome') = 0, 'no welcome before the email is confirmed');
update auth.users set email_confirmed_at = now() where id = :B::uuid;
select t.ok((select count(*) from public.notices where user_id = :B::uuid and kind = 'welcome') = 1, 'welcome notice once the email is confirmed');
update auth.users set email_confirmed_at = now() + interval '1 minute' where id = :B::uuid;
update auth.users set email_confirmed_at = null where id = :B::uuid;
update auth.users set email_confirmed_at = now() where id = :B::uuid;
select t.ok((select count(*) from public.notices where user_id = :B::uuid and kind = 'welcome') = 1, 'only ever one welcome per person');
-- The email route sends it, even with reminder emails turned off
update public.profiles set email_reminders = false where id = :A::uuid;
select t.ok((public.email_claim((select id from public.notices where user_id = :A::uuid and kind = 'welcome')) ->> 'send') = 'true', 'welcome email is sent even with reminder emails off');
select t.ok((public.email_claim((select id from public.notices where user_id = :A::uuid and kind = 'welcome')) ->> 'send') = 'false', 'welcome email is sent only once');
select t.ok((select kind from public.email_log where user_id = :A::uuid) = 'welcome', 'logged as a welcome email');
-- Reminder emails still respect the setting
insert into public.notices (user_id, kind, body) values (:A::uuid, 'remind', 'Umoja: payment due');
select t.ok((public.email_claim((select id from public.notices where user_id = :A::uuid and kind = 'remind')) ->> 'send') = 'false', 'reminder emails still respect the off switch');
select t.ok(not has_function_privilege('authenticated', 'app.welcome_notice()', 'execute'), 'members cannot run the welcome function');
commit;
select string_agg(case when ok then 'PASS ' else 'FAIL ' end || name || coalesce(' — ' || detail, ''), E'\n' order by n) || E'\n' || count(*) filter (where ok) || '/' || count(*) || ' passed' from t.results;
