-- v0.3: blokir pengguna. Jalankan sekali di SQL Editor setelah 1 dan 2.
create table public.blocks (
  blocker uuid not null default auth.uid() references public.profiles on delete cascade,
  blocked uuid not null references public.profiles on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
alter table public.blocks enable row level security;
create policy "lihat blokir sendiri" on public.blocks for select to authenticated using (blocker = auth.uid());
create policy "blokir" on public.blocks for insert to authenticated with check (blocker = auth.uid());
create policy "buka blokir" on public.blocks for delete to authenticated using (blocker = auth.uid());
grant select, insert, delete on public.blocks to authenticated;

-- Memblokir sekaligus memutus pertemanan, sehingga pesan dan unggahan ikut tertolak
create function public.drop_friendship_on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friendships f
  where (f.requester = new.blocker and f.addressee = new.blocked)
     or (f.requester = new.blocked and f.addressee = new.blocker);
  return new;
end $$;
create trigger blocks_drop_friendship after insert on public.blocks
  for each row execute function public.drop_friendship_on_block();

create function public.is_blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks k
    where (k.blocker = a and k.blocked = b) or (k.blocker = b and k.blocked = a));
$$;

-- Permintaan teman ditolak selama salah satu pihak memblokir
drop policy "minta berteman" on public.friendships;
create policy "minta berteman" on public.friendships for insert to authenticated
  with check (requester = auth.uid() and not accepted and not public.is_blocked(requester, addressee));
