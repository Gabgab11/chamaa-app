-- Invitation emails: sent once, never twice in a day, can be stopped, and nobody else can send or read them.
\set ON_ERROR_STOP 1
create schema if not exists net;
create table net.calls (url text, body jsonb);
create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language plpgsql security definer as $$ begin insert into net.calls values (url, body); return 1; end $$;
create schema t;
create table t.results (n serial, name text, ok boolean, detail text);
create function t.ok(c boolean, name text, detail text default null) returns void language sql as $$ insert into t.results (name, ok, detail) values (name, coalesce(c, false), detail) $$;
create function t.as_user(uid uuid, q text) returns text language plpgsql as $$
declare st text;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true); execute 'set local role authenticated';
  begin execute q; exception when others then get stacked diagnostics st = returned_sqlstate; execute 'reset role'; return st || ':' || sqlerrm; end;
  execute 'reset role'; return '';
end $$;
create function t.val(uid uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', uid::text, true); execute 'set local role authenticated'; execute q into r; execute 'reset role'; return r;
end $$;
grant usage on schema t to authenticated, service_role;
begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'amina@x.co', '{"first_name":"Amina","last_name":"Otieno","phone":"+254712000001","city":"Kisumu","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000b', 'brian@x.co', '{"first_name":"Brian","last_name":"Mwangi","phone":"+254712000002","city":"Nairobi","country":"KE"}'),
 ('00000000-0000-0000-0000-00000000000c', 'chao@x.co',  '{"first_name":"Chao","last_name":"Wekesa","phone":"+254712000003","city":"Nakuru","country":"KE"}');
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
select t.as_user(:A, $$select public.create_chama('Umoja Savers','KE','KES',300000,'weekly',now()+interval '7 days')$$);
create temp view ch as select id, code from public.chamas limit 1; grant select on ch to authenticated;
delete from net.calls;
create function t.inv(who text) returns text language sql as $$ select t.val('00000000-0000-0000-0000-00000000000a', format('select public.invite_contact((select id from ch), %L)', who)) $$;
create function t.calls() returns int language sql as $$ select count(*)::int from net.calls where url like '%/api/email/invite' $$;
create function t.mail(who text) returns uuid language sql as $$ select id from app.invite_mail where email = who order by created_at desc, id limit 1 $$;
create function t.claim(who text) returns jsonb language plpgsql as $$ declare i uuid := t.mail(who); r jsonb; begin set local role service_role; r := public.invite_mail_claim(i); reset role; return r; end $$;
create function t.resend(uid uuid, who text) returns text language plpgsql as $$ declare i uuid; begin select id into i from public.invites where contact = who; return t.val(uid, format('select public.resend_invite(%L)', i)); end $$;
create function t.done(who text, good boolean) returns void language plpgsql as $$ declare i uuid := t.mail(who); begin set local role service_role; perform public.invite_mail_done(i, good, 'em_1'); reset role; end $$;
grant execute on all functions in schema t to authenticated, service_role;

-- new person
select t.ok(t.inv('New.Person@Mail.com') = 'invited', 'invite by email');
select t.ok(t.calls() = 1, 'one email is queued');
select t.ok(t.inv('new.person@mail.com') = 'already_invited' and t.calls() = 1, 'inviting again sends nothing');
create temp table c1 as select t.claim('new.person@mail.com') j;
select t.ok((select j->>'to' = 'new.person@mail.com' and j->>'by' = 'Amina' and j->>'chama' = 'Umoja Savers' and j->>'has_account' = 'false' and j->>'code' = (select code from ch) from c1), 'email has the right person, inviter, chama and code', (select j::text from c1));
select t.ok(t.claim('new.person@mail.com')->>'send' = 'false', 'the same message can only be sent once');
select t.done('new.person@mail.com', true);
select t.ok(t.resend(:A, 'new.person@mail.com') = 'recent' and t.calls() = 1, 'send again within a day: no second email');
update app.invite_mail set created_at = now() - interval '25 hours';
select t.ok(t.resend(:A, 'new.person@mail.com') = 'sent' and t.calls() = 2, 'send again the next day works');
select t.ok(t.resend(:A, 'new.person@mail.com') = 'recent' and t.calls() = 2, 'tapping twice still sends one');
select t.claim('new.person@mail.com'); select t.done('new.person@mail.com', false);
select t.ok(t.resend(:A, 'new.person@mail.com') = 'sent', 'a failed email can be sent again straight away');

-- phone numbers are never emailed
select t.ok(t.inv('+254712999888') = 'invited' and t.calls() = 3, 'a phone invite sends no email');
select t.ok(t.resend(:A, '+254712999888') = 'not_sent', 'a phone invite cannot be emailed again');

-- someone who already has an account
select t.ok(t.inv('BRIAN@x.co') = 'invited', 'invite someone with an account');
select t.ok((select count(*) from public.notices where user_id = :B::uuid and kind = 'join' and body like 'Amina invited you to join Umoja Savers%' || (select code from ch) || '%') = 1, 'they also see it in the app, once');
select t.ok(t.claim('brian@x.co')->>'has_account' = 'true', 'their email says log in');
select t.ok(t.resend(:C, 'brian@x.co') = 'not_found', 'a stranger cannot resend');
update app.invite_mail set created_at = now() - interval '25 hours';
select t.val(:B, $$select public.request_join((select code from ch))$$);
select t.ok(t.resend(:A, 'brian@x.co') = 'answered', 'nobody is emailed after they have asked to join');
select t.ok((select count(*) from public.notices where user_id = :C::uuid and body like '%invited you%') = 0, 'nobody else is told');

-- stop link
select t.inv('stop@mail.com');
create function t.stop() returns void language plpgsql as $$ declare i uuid := t.mail('stop@mail.com'); begin set local role service_role; perform public.invite_mail_stop(i); reset role; end $$;
select t.stop();
select t.ok(t.claim('stop@mail.com')->>'send' = 'false', 'a stopped address is not emailed even if queued');
update app.invite_mail set created_at = now() - interval '25 hours' where email = 'stop@mail.com';
select t.ok(t.resend(:A, 'stop@mail.com') = 'not_sent', 'a stopped address is never emailed again, without saying why');

-- removed, old and too many
select t.inv('late@mail.com'); update app.invite_mail set created_at = now() - interval '20 minutes' where email = 'late@mail.com';
select t.ok(t.claim('late@mail.com')->>'send' = 'false', 'an old message is not sent late');
select t.inv('gone@mail.com'); update public.invites set removed_at = now() where contact = 'gone@mail.com';
select t.ok(t.claim('gone@mail.com')->>'send' = 'false', 'a removed invite is not emailed');
select count(t.inv('p' || g || '@mail.com')) from generate_series(1, 42) g;
select t.ok(app.emails_today() <= 50, 'invites stop at 50 emails a day, leaving room for codes and reminders', app.emails_today()::text);
update public.invites set created_at = now() - interval '2 days';
select t.ok(t.inv('over@mail.com') = 'invited', 'past the limit the invite is still saved');
select t.inv('over2@mail.com');
select t.ok(t.inv('over3@mail.com') = 'invited', 'inviting never fails because of email');

-- who can touch it
select t.ok(t.as_user(:A, $$select public.invite_mail_claim(gen_random_uuid())$$) like '42501%', 'the app cannot claim emails');
select t.ok(t.as_user(:A, $$select public.invite_mail_stop(gen_random_uuid())$$) like '42501%', 'the app cannot stop emails for others');
select t.ok(t.as_user(:A, $$select * from app.invite_mail$$) like '42501%', 'members cannot read the email list');
select t.ok(not has_function_privilege('anon', 'public.resend_invite(uuid)', 'execute'), 'signed-out visitors cannot send');

-- the same reminder is not emailed twice
delete from app.invite_mail; delete from public.email_log;
insert into public.notices (user_id, kind, body) values (:C::uuid, 'late', 'Umoja: KSh 1 was due'), (:C::uuid, 'late', 'Umoja: KSh 1 was due'), (:C::uuid, 'late', 'Other: KSh 2 was due');
create temp table nn as select id, body from public.notices where user_id = :C::uuid and kind = 'late'; grant select on nn to service_role;
create temp table rr (body text, s text); grant all on rr to service_role;
set local role service_role; insert into rr select body, public.email_claim(id)->>'send' from nn; reset role;
select t.ok((select count(*) from rr where body like 'Umoja%' and s = 'true') = 1, 'the same reminder twice: one email');
select t.ok((select s from rr where body like 'Other%') = 'true', 'a different chama still gets its own email');

select n, 'FAIL', name, detail from t.results where not ok;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t.results;
rollback;
