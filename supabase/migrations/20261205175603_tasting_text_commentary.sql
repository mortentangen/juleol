alter table public.tasting_audio
    add column commentary text check (char_length(commentary) between 1 and 500);

create or replace function public.reserve_tasting_audio(target uuid, cache_key text, token uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
    insert into public.tasting_audio as entry (session_id, item, reservation, reserved_until)
    values (target, cache_key, token, now() + interval '2 minutes')
    on conflict (session_id, item) do update
        set reservation = excluded.reservation, reserved_until = excluded.reserved_until
        where entry.audio is null and entry.commentary is null and entry.reserved_until < now();
    return found;
end
$$;
