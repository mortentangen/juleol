alter table public.roast_profile_followups
    drop constraint roast_profile_followups_check,
    add constraint roast_followup_reservation_state check (
        (reservation is not null and reserved_until is not null)
        or (question is not null and reservation is null and reserved_until is null)
    );

create function public.reserve_roast_followup(target uuid, reservation uuid, replace_slot integer)
returns integer
language plpgsql
set search_path = ''
as $$
declare next_slot integer;
begin
    perform 1 from public.participant_roast_profiles where user_id = target for update;
    if not found then return null; end if;

    delete from public.roast_profile_followups
        where user_id = target and question is null and reserved_until < now();
    update public.roast_profile_followups set reservation = null, reserved_until = null
        where user_id = target and question is not null and reserved_until < now();
    if exists (select 1 from public.roast_profile_followups f where f.user_id = target and f.reservation is not null) then
        return null;
    end if;

    if replace_slot is not null then
        update public.roast_profile_followups
            set reservation = reserve_roast_followup.reservation, reserved_until = now() + interval '90 seconds'
            where user_id = target and slot = replace_slot and question is not null
            returning slot into next_slot;
        return next_slot;
    end if;

    select candidate into next_slot from generate_series(1,2) candidate
        where not exists (select 1 from public.roast_profile_followups f where f.user_id = target and f.slot = candidate)
        order by candidate limit 1;
    if next_slot is null then return null; end if;
    insert into public.roast_profile_followups(user_id,slot,reservation,reserved_until)
        values(target,next_slot,reservation,now() + interval '90 seconds');
    return next_slot;
end;
$$;

revoke all on function public.reserve_roast_followup(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.reserve_roast_followup(uuid,uuid,integer) to service_role;

create or replace function public.reserve_roast_followup(target uuid, reservation uuid)
returns integer
language sql
set search_path = ''
as $$
    select public.reserve_roast_followup(target, reservation, null);
$$;

create or replace function public.save_roast_profile(base_answers jsonb, forbidden text, followup_answers jsonb)
returns void
language plpgsql
set search_path = ''
as $$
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
        update public.roast_profile_followups
            set answer = item->>'answer'
            where user_id = owner_id and slot = (item->>'slot')::integer
              and (not (item ? 'question') or question = item->>'question')
              and (reservation is null or reserved_until < now());
        if not found and item ? 'question' then
            raise exception 'Follow-up question has changed or is being regenerated' using errcode='40001';
        end if;
    end loop;
end;
$$;
