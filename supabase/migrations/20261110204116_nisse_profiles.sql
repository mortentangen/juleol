-- One private profile per identity, shared by all tastings.
create function public.valid_roast_answers(value jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(value) = 'object'
    and value ?& array['teasing','talent','passion','surprise']
    and value - array['teasing','talent','passion','surprise'] = '{}'::jsonb
    and not exists (
      select 1 from jsonb_each(value) item
      where jsonb_typeof(item.value) <> 'string' or length(item.value #>> '{}') > 600
    );
$$;
create table public.participant_roast_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  question_version integer not null default 1 check (question_version = 1),
  answers jsonb not null default '{"teasing":"","talent":"","passion":"","surprise":""}'::jsonb
    check (public.valid_roast_answers(answers)),
  boundaries text not null default '' check (length(boundaries) <= 600),
  updated_at timestamptz not null default now()
);
alter table public.participant_roast_profiles enable row level security;
revoke all on public.participant_roast_profiles from anon, authenticated;
grant select, insert, update on public.participant_roast_profiles to authenticated;
grant all on public.participant_roast_profiles to service_role;
create policy roast_profile_read on public.participant_roast_profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy roast_profile_insert on public.participant_roast_profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy roast_profile_update on public.participant_roast_profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create function public.touch_roast_profile() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger touch_roast_profile before update on public.participant_roast_profiles
  for each row execute function public.touch_roast_profile();

-- Two permanent slots. Clients can change answers, never create/reset questions.
create table public.roast_profile_followups (
  user_id uuid not null references public.participant_roast_profiles(user_id) on delete cascade,
  slot integer not null check (slot between 1 and 2),
  question text check (length(question) between 1 and 200),
  answer text not null default '' check (length(answer) <= 600),
  reservation uuid,
  reserved_until timestamptz,
  primary key (user_id, slot),
  check ((question is null and reservation is not null and reserved_until is not null)
      or (question is not null and reservation is null and reserved_until is null))
);
alter table public.roast_profile_followups enable row level security;
revoke all on public.roast_profile_followups from anon, authenticated;
grant select on public.roast_profile_followups to authenticated;
grant update (answer) on public.roast_profile_followups to authenticated;
grant all on public.roast_profile_followups to service_role;
create policy roast_followup_read on public.roast_profile_followups for select to authenticated
  using ((select auth.uid()) = user_id and question is not null);
create policy roast_followup_answer on public.roast_profile_followups for update to authenticated
  using ((select auth.uid()) = user_id and question is not null)
  with check ((select auth.uid()) = user_id and question is not null);

-- Runs as service_role, after the HTTP handler has verified the user.
create function public.reserve_roast_followup(target uuid, reservation uuid) returns integer
language plpgsql set search_path = '' as $$
declare next_slot integer;
begin
  perform 1 from public.participant_roast_profiles where user_id = target for update;
  if not found then return null; end if;
  delete from public.roast_profile_followups where user_id = target and question is null and reserved_until < now();
  if exists (select 1 from public.roast_profile_followups where user_id = target and question is null) then return null; end if;
  select candidate into next_slot from generate_series(1,2) candidate
    where not exists (select 1 from public.roast_profile_followups f where f.user_id = target and f.slot = candidate)
    order by candidate limit 1;
  if next_slot is null then return null; end if;
  insert into public.roast_profile_followups(user_id,slot,reservation,reserved_until)
    values(target,next_slot,reservation,now() + interval '90 seconds');
  return next_slot;
end;
$$;
revoke all on function public.reserve_roast_followup(uuid,uuid) from public, anon, authenticated;
grant execute on function public.reserve_roast_followup(uuid,uuid) to service_role;

-- Save the whole form atomically, including clearing all personal material.
create function public.save_roast_profile(base_answers jsonb, forbidden text, followup_answers jsonb) returns void
language plpgsql set search_path = '' as $$
declare owner_id uuid := auth.uid(); item jsonb;
begin
  if owner_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if jsonb_typeof(followup_answers) <> 'array' or jsonb_array_length(followup_answers) > 2 then
    raise exception 'Invalid follow-up answers' using errcode='22023';
  end if;
  insert into public.participant_roast_profiles(user_id,answers,boundaries)
    values(owner_id,base_answers,forbidden)
    on conflict(user_id) do update set answers=excluded.answers,boundaries=excluded.boundaries;
  for item in select * from jsonb_array_elements(followup_answers) loop
    if jsonb_typeof(item->'answer') <> 'string' then raise exception 'Invalid answer' using errcode='22023'; end if;
    update public.roast_profile_followups set answer=item->>'answer'
      where user_id=owner_id and slot=(item->>'slot')::integer;
  end loop;
end;
$$;
revoke all on function public.save_roast_profile(jsonb,text,jsonb) from public,anon;
grant execute on function public.save_roast_profile(jsonb,text,jsonb) to authenticated;
