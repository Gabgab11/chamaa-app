-- Delete or close a chama (9 Dec 2026). Only the chama's creator (while still an official) or its chair can do it,
-- after typing the chama's name.
-- * A chama where no money was ever recorded and no rotation ever started is deleted: it disappears for everyone.
-- * A chama with money history is closed instead: it disappears from everyone's lists, joining and reminders stop,
--   but every payment, payout, receipt and statement line is kept (money records are never erased).
-- * Not allowed while a rotation is running, a payout is still being sent, or an in-app payment is still pending,
--   so nobody who has paid in can be left without their turn.

alter table public.chamas add column if not exists closed_at timestamptz;
alter table public.chamas add column if not exists closed_by uuid references public.profiles (id);
alter table public.chamas add column if not exists close_kind text check (close_kind in ('deleted', 'closed'));

alter table public.chama_changes drop constraint if exists chama_changes_kind_check;
alter table public.chama_changes add constraint chama_changes_kind_check check (kind in ('rules', 'role', 'swap', 'close'));

-- What would happen if the chair removed this chama now: 'delete', 'close', or 'blocked' with a reason.
create or replace function public.chama_close_check(p_chama uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); ch public.chamas; history boolean;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  select * into ch from public.chamas c where c.id = p_chama;
  if ch.id is null or not ch.active then return jsonb_build_object('mode', 'blocked', 'reason', 'not_found'); end if;
  if not exists (select 1 from public.chama_members m where m.chama_id = p_chama and m.user_id = u and m.state = 'active'
                   and (m.role = 'chair' or (m.role = 'treasurer' and ch.created_by = u))) then
    return jsonb_build_object('mode', 'blocked', 'reason', 'not_allowed');
  end if;
  if exists (select 1 from public.rounds r where r.chama_id = p_chama and r.ended_at is null) then
    return jsonb_build_object('mode', 'blocked', 'reason', 'round_running');
  end if;
  if exists (select 1 from public.cycles c where c.chama_id = p_chama and c.closed_at is null) then
    return jsonb_build_object('mode', 'blocked', 'reason', 'turn_open');
  end if;
  if exists (select 1 from public.payouts p where p.chama_id = p_chama and p.state not in ('successful', 'reversed', 'cancelled')) then
    return jsonb_build_object('mode', 'blocked', 'reason', 'payout_open');
  end if;
  if exists (select 1 from public.payment_intents i where i.chama_id = p_chama and i.status = 'pending' and i.created_at > now() - interval '1 day') then
    return jsonb_build_object('mode', 'blocked', 'reason', 'payment_open');
  end if;
  history := exists (select 1 from public.contributions x where x.chama_id = p_chama)
          or exists (select 1 from public.payouts x where x.chama_id = p_chama)
          or exists (select 1 from public.journal_entries x where x.chama_id = p_chama)
          or exists (select 1 from public.cycles x where x.chama_id = p_chama)
          or exists (select 1 from public.rounds x where x.chama_id = p_chama)
          or exists (select 1 from public.payment_intents x where x.chama_id = p_chama);
  return jsonb_build_object('mode', case when history then 'close' else 'delete' end,
    'members', (select count(*) from public.chama_members m where m.chama_id = p_chama and m.state in ('active', 'suspended')));
end $$;

create or replace function public.close_chama(p_chama uuid, p_confirm_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); ch public.chamas; chk jsonb; mode text; who text;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  select * into ch from public.chamas c where c.id = p_chama for update;
  chk := public.chama_close_check(p_chama);
  mode := chk ->> 'mode';
  if mode = 'blocked' then raise exception '%', chk ->> 'reason'; end if;
  if lower(btrim(coalesce(p_confirm_name, ''))) <> lower(btrim(ch.name)) then raise exception 'name_mismatch'; end if;

  update public.chamas set active = false, closed_at = now(), closed_by = u, close_kind = case when mode = 'delete' then 'deleted' else 'closed' end
   where id = p_chama;
  insert into public.chama_changes (chama_id, actor, kind, detail) values (p_chama, u, 'close', jsonb_build_object('mode', mode));
  -- Pending join requests and invites go nowhere now.
  update public.chama_members set state = 'left' where chama_id = p_chama and state = 'invited';

  select coalesce(nullif(btrim(p.first_name), ''), 'The chair') into who from public.profiles p where p.id = u;
  insert into public.notices (user_id, kind, body)
  select m.user_id, 'alert',
         case when mode = 'delete' then who || ' deleted the chama “' || ch.name || '”.'
              else who || ' closed the chama “' || ch.name || '”. Your payments and receipts are kept in your statement.' end
    from public.chama_members m
   where m.chama_id = p_chama and m.state in ('active', 'suspended') and m.user_id <> u;
  return case when mode = 'delete' then 'deleted' else 'closed' end;
end $$;

revoke all on function public.chama_close_check(uuid), public.close_chama(uuid, text) from public, anon;
grant execute on function public.chama_close_check(uuid), public.close_chama(uuid, text) to authenticated;
