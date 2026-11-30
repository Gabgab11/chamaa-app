-- Step 16 (30 Nov 2026): create a chama, invite people, and let them join.
-- Joining is a request: the person is added as 'invited' (pending) and a treasurer or chair
-- accepts or declines. Pending people can't see the group's records, because app.is_member only
-- counts 'active' and 'suspended' members.

-- ---------- 1. Longer, unguessable join codes for new chamas ----------
-- 8 characters from a 32-letter alphabet without look-alikes (no 0/O, 1/I): about 1.1 trillion codes.
create or replace function app.new_chama_code() returns text
language plpgsql volatile set search_path = '' as $$
declare alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; c text; i int;
begin
  loop
    b := extensions.gen_random_bytes(8);
    c := 'CH-';
    for i in 0..7 loop c := c || substr(alphabet, (get_byte(b, i) % 32) + 1, 1); end loop;
    exit when not exists (select 1 from public.chamas ch where ch.code = c);
  end loop;
  return c;
end $$;
revoke all on function app.new_chama_code() from public, anon, authenticated;

create or replace function public.create_chama(p_name text, p_country char(2), p_currency char(3), p_contribution_minor bigint,
                                    p_frequency public.frequency, p_first_due timestamptz,
                                    p_approval public.approval_policy default 'auto', p_penalty_minor bigint default 0)
returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); c uuid;
begin
  if p_first_due <= now() then raise exception 'first_due_in_past' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'bad_name' using errcode = 'P0001'; end if;
  if (select count(*) from public.chamas ch where ch.created_by = u and ch.created_at > now() - interval '1 day') >= 10 then
    raise exception 'too_many_chamas' using errcode = 'P0001';
  end if;
  insert into public.chamas (name, code, country, currency, contribution_minor, penalty_minor, frequency, approval_policy, created_by)
    values (trim(p_name), app.new_chama_code(), upper(p_country), upper(p_currency), p_contribution_minor,
            coalesce(p_penalty_minor, 0), p_frequency, p_approval, u)
    returning id into c;
  insert into public.chama_members (chama_id, user_id, role, rotation_pos) values (c, u, 'treasurer', 1);
  return c;
end $$;

-- ---------- 2. My chamas (including ones I've asked to join) ----------
create function public.my_chamas()
returns table (id uuid, name text, code text, country char(2), currency char(3), contribution_minor bigint,
               frequency public.frequency, approval_policy public.approval_policy, role public.member_role,
               state public.member_state, members int, pending int, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select ch.id, ch.name,
         case when m.state in ('active', 'suspended') then ch.code end,          -- the code only for real members
         ch.country, ch.currency, ch.contribution_minor, ch.frequency, ch.approval_policy, m.role, m.state,
         (select count(*)::int from public.chama_members x where x.chama_id = ch.id and x.state in ('active', 'suspended')),
         case when m.state = 'active' and m.role in ('treasurer', 'chair')
              then (select count(*)::int from public.chama_members x where x.chama_id = ch.id and x.state = 'invited') else 0 end,
         m.joined_at
    from public.chama_members m join public.chamas ch on ch.id = m.chama_id
   where m.user_id = auth.uid() and m.state in ('active', 'suspended', 'invited') and ch.active
   order by m.joined_at desc;
$$;

-- ---------- 3. Look up a chama by its code before joining ----------
-- Shows only what someone needs to decide: name, size, contribution and frequency.
create function public.chama_preview(p_code text)
returns table (id uuid, name text, country char(2), currency char(3), contribution_minor bigint,
               frequency public.frequency, members int, my_state public.member_state)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.require_user(); v text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if v like 'CH%' then v := substr(v, 3); end if;
  if char_length(v) not between 4 and 8 then return; end if;
  return query
    select ch.id, ch.name, ch.country, ch.currency, ch.contribution_minor, ch.frequency,
           (select count(*)::int from public.chama_members x where x.chama_id = ch.id and x.state in ('active', 'suspended')),
           (select x.state from public.chama_members x where x.chama_id = ch.id and x.user_id = u)
      from public.chamas ch
     where ch.code = 'CH-' || v and ch.active;
end $$;

-- ---------- 4. Ask to join ----------
create function public.request_join(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); v text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
        ch public.chamas; st public.member_state; pos int; mail text; ph text; fn text; officials uuid[];
begin
  if v like 'CH%' then v := substr(v, 3); end if;
  select * into ch from public.chamas c where c.code = 'CH-' || v and c.active for update;
  if not found then return 'not_found'; end if;
  select m.state into st from public.chama_members m where m.chama_id = ch.id and m.user_id = u;
  if st in ('active', 'suspended') then return 'already_member'; end if;
  if st = 'invited' then return 'already_requested'; end if;
  if (select count(*) from public.chama_members m where m.chama_id = ch.id and m.state in ('active', 'suspended', 'invited')) >= 200 then
    return 'full';
  end if;
  if st = 'left' then
    update public.chama_members m set state = 'invited', role = 'member', joined_at = now() where m.chama_id = ch.id and m.user_id = u;
  else
    select coalesce(max(m.rotation_pos), 0) + 1 into pos from public.chama_members m where m.chama_id = ch.id;
    insert into public.chama_members (chama_id, user_id, role, state, rotation_pos) values (ch.id, u, 'member', 'invited', pos);
  end if;
  -- Mark a matching invite as answered, so the person who invited them sees it.
  select lower(au.email) into mail from auth.users au where au.id = u;
  select regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), nullif(trim(p.first_name), '') into ph, fn from public.profiles p where p.id = u;
  update public.invites i set accepted_by = u
   where i.chama_id = ch.id and i.accepted_by is null
     and (lower(i.contact) = mail or (ph <> '' and regexp_replace(i.contact, '\D', '', 'g') = ph));
  -- Tell the treasurer and chair there's someone to accept.
  select array_agg(m.user_id) into officials from public.chama_members m
   where m.chama_id = ch.id and m.state = 'active' and m.role in ('treasurer', 'chair');
  insert into public.notices (user_id, kind, body)
    select o, 'join', left(coalesce(fn, 'Someone') || ' asked to join ' || ch.name || '. Open the chama to accept or decline.', 240) from unnest(officials) o;
  return 'requested';
end $$;

-- ---------- 5. Accept or decline a request (treasurer or chair) ----------
create function public.decide_join(p_chama uuid, p_user uuid, p_accept boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); st public.member_state; nm text;
begin
  if not app.is_official(p_chama) then raise exception 'officials_only' using errcode = '42501'; end if;
  select m.state into st from public.chama_members m where m.chama_id = p_chama and m.user_id = p_user for update;
  if st is distinct from 'invited' then return 'not_pending'; end if;
  select c.name into nm from public.chamas c where c.id = p_chama;
  if p_accept then
    update public.chama_members m set state = 'active', joined_at = now() where m.chama_id = p_chama and m.user_id = p_user;
    insert into public.notices (user_id, kind, body) values (p_user, 'join', left('You''re in! You are now a member of ' || nm || '.', 240));
    return 'accepted';
  end if;
  update public.chama_members m set state = 'left' where m.chama_id = p_chama and m.user_id = p_user;
  insert into public.notices (user_id, kind, body) values (p_user, 'join', left('Your request to join ' || nm || ' was not accepted.', 240));
  return 'declined';
end $$;

-- ---------- 6. Record who you invited ----------
create function public.invite_contact(p_chama uuid, p_contact text) returns text
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); c text := trim(coalesce(p_contact, '')); d text;
begin
  if not exists (select 1 from public.chama_members m where m.chama_id = p_chama and m.user_id = u and m.state = 'active') then
    raise exception 'members_only' using errcode = '42501';
  end if;
  d := regexp_replace(c, '\D', '', 'g');
  if not (c ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' or (char_length(d) between 7 and 15 and c ~ '^[+\d\s()-]+$')) then
    return 'bad_contact';
  end if;
  if c like '%@%' then c := lower(c); end if;
  if exists (select 1 from public.invites i where i.chama_id = p_chama and lower(i.contact) = lower(c)) then return 'already_invited'; end if;
  if (select count(*) from public.invites i where i.invited_by = u and i.created_at > now() - interval '1 day') >= 50 then
    return 'too_many';
  end if;
  insert into public.invites (chama_id, contact, invited_by) values (p_chama, c, u);
  return 'invited';
end $$;

-- ---------- grants: signed-in users only ----------
revoke all on function public.my_chamas(), public.chama_preview(text), public.request_join(text),
                       public.decide_join(uuid, uuid, boolean), public.invite_contact(uuid, text) from public, anon;
grant execute on function public.my_chamas(), public.chama_preview(text), public.request_join(text),
                          public.decide_join(uuid, uuid, boolean), public.invite_contact(uuid, text) to authenticated;
