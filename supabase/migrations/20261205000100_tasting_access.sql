begin;
create schema if not exists tasting_private;
revoke all on schema tasting_private from public, anon, authenticated;
create table tasting_private.organizer (user_id uuid primary key references auth.users);
insert into tasting_private.organizer
select id from auth.users where lower(email)='morten.tangen@gmail.com' and email_confirmed_at is not null;
do $$ begin
  if (select count(*) from tasting_private.organizer) <> 1 then
    raise exception 'Expected one verified organizer account';
  end if;
end $$;

create function public.is_tasting_organizer() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from tasting_private.organizer where user_id=auth.uid())
$$;
create function public.can_read_tasting(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.is_tasting_organizer() or exists(select from public.session_participants where session_id=target and user_id=auth.uid())
$$;
create table tasting_private.codes(session_id uuid primary key references public.sessions on delete cascade, code text unique not null);
insert into tasting_private.codes select id,upper(join_code) from public.sessions where join_code is not null;
alter table public.sessions drop column join_code;
create function public.tasting_code(target uuid) returns text
language sql stable security definer set search_path='' as $$
 select code from tasting_private.codes where session_id=target and public.is_tasting_organizer()
$$;
alter function public.add_host_as_participant() set search_path=pg_catalog, public;
create function public.create_tasting(title text, tasting_date date) returns uuid
language plpgsql security definer set search_path='' as $$
declare target uuid; invitation text;
begin
 if not public.is_tasting_organizer() then raise insufficient_privilege; end if;
 insert into public.sessions(name,date,host_id,is_active) values(title,tasting_date,auth.uid(),true) returning id into target;
 loop
   invitation := upper(left(replace(gen_random_uuid()::text,'-',''),6));
   insert into tasting_private.codes values(target,invitation) on conflict(code) do nothing;
   exit when found;
 end loop;
 return target;
end $$;
create table tasting_private.join_attempts(user_id uuid primary key references auth.users on delete cascade, since timestamptz not null, attempts integer not null);
create function public.join_tasting(code_input text) returns boolean
language plpgsql security definer set search_path='' as $$
declare target uuid; attempts_used integer;
begin
 if auth.uid() is null then raise insufficient_privilege; end if;
 insert into tasting_private.join_attempts as a values(auth.uid(),now(),1)
 on conflict(user_id) do update set
 attempts=case when a.since < now()-interval '10 minutes' then 1 else least(a.attempts+1,11) end,
 since=case when a.since < now()-interval '10 minutes' then now() else a.since end
 returning attempts into attempts_used;
 if attempts_used>10 then return false; end if;
 select s.id into target from tasting_private.codes c join public.sessions s on s.id=c.session_id
 where c.code=upper(trim(code_input)) and s.is_active for share of s;
 if target is null then return false; end if;
 insert into public.session_participants(session_id,user_id) values(target,auth.uid()) on conflict do nothing;
 return true;
end $$;
create function public.close_tasting(target uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_tasting_organizer() then raise insufficient_privilege; end if;
 update public.sessions set is_active=false where id=target;
end $$;
revoke insert,update,delete,truncate on public.sessions,public.session_participants from public,anon,authenticated;

create policy tasting_visibility on public.sessions as restrictive for select using(public.can_read_tasting(id));
create policy membership_visibility on public.session_participants as restrictive for select using(public.can_read_tasting(session_id));
create policy beer_visibility on public.session_beers as restrictive for all using(public.can_read_tasting(session_id)) with check(public.can_read_tasting(session_id));
create policy rating_visibility on public.ratings as restrictive for all using(public.can_read_tasting(session_id)) with check(public.can_read_tasting(session_id));
create function tasting_private.require_open() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op <> 'INSERT' then
   perform 1 from public.sessions where id=old.session_id and is_active for share;
   if not found then raise exception 'Smakingen er avsluttet'; end if;
 end if;
 if tg_op <> 'DELETE' then
   perform 1 from public.sessions where id=new.session_id and is_active for share;
   if not found then raise exception 'Smakingen er avsluttet'; end if;
   return new;
 end if;
 return old;
end $$;
create trigger open_beers before insert or update or delete on public.session_beers for each row execute function tasting_private.require_open();
create trigger open_ratings before insert or update or delete on public.ratings for each row execute function tasting_private.require_open();

revoke all on function public.create_tasting(text,date),public.join_tasting(text),public.close_tasting(uuid),public.tasting_code(uuid) from public,anon;
grant execute on function public.create_tasting(text,date),public.join_tasting(text),public.close_tasting(uuid),public.tasting_code(uuid) to authenticated;
create table public.tasting_audio(session_id uuid references public.sessions on delete cascade, item text, audio text, reservation uuid, reserved_until timestamptz, primary key(session_id,item));
alter table public.tasting_audio enable row level security;
revoke all on public.tasting_audio from public,anon,authenticated;
grant select,insert,update,delete on public.tasting_audio to service_role;
create function public.reserve_tasting_audio(target uuid, cache_key text, token uuid) returns boolean
language plpgsql set search_path='' as $$
begin
 insert into public.tasting_audio as a(session_id,item,reservation,reserved_until)
 values(target,cache_key,token,now()+interval '2 minutes')
 on conflict(session_id,item) do update set reservation=excluded.reservation,reserved_until=excluded.reserved_until
 where a.audio is null and a.reserved_until < now();
 return found;
end $$;
revoke all on function public.reserve_tasting_audio(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.reserve_tasting_audio(uuid,text,uuid) to service_role;
commit;
