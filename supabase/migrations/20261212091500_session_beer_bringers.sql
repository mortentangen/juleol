begin;

create table public.session_beer_bringers (
    session_id uuid not null,
    beer_id uuid not null,
    user_id uuid not null,
    primary key (session_id, beer_id),
    foreign key (session_id, beer_id) references public.session_beers on delete cascade,
    foreign key (session_id, user_id) references public.session_participants on delete cascade
);

alter table public.session_beer_bringers enable row level security;
revoke all on public.session_beer_bringers from public, anon, authenticated;
grant select, insert, update, delete on public.session_beer_bringers to authenticated;

create policy host_manages_beer_bringers on public.session_beer_bringers
for all to authenticated
using (exists (
    select 1 from public.sessions
    where sessions.id = session_beer_bringers.session_id and sessions.host_id = auth.uid()
));

commit;
