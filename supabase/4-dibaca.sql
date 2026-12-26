-- v0.4: tanda dibaca. Jalankan sekali di SQL Editor setelah 1, 2, dan 3.
alter table public.messages add column read_at timestamptz;
update public.messages set read_at = now(); -- pesan lama dianggap sudah dibaca

create index on public.messages (recipient) where read_at is null;
create index on public.messages (sender, read_at);

-- Hanya penerima yang boleh menandai, dan hanya kolom read_at
revoke update on public.messages from anon, authenticated;
grant update (read_at) on public.messages to authenticated;
create policy "penerima menandai dibaca" on public.messages for update to authenticated
  using (recipient = auth.uid()) with check (recipient = auth.uid());

-- Pesan baru selalu belum dibaca; waktu baca memakai jam server
create function public.stamp_read() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.read_at := null;
  elsif old.read_at is not null then new.read_at := old.read_at;
  elsif new.read_at is not null then new.read_at := now();
  end if;
  return new;
end $$;
create trigger messages_stamp_read before insert or update on public.messages
  for each row execute function public.stamp_read();
