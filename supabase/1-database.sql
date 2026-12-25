-- Profil pengguna
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  status text not null default 'Santai' check (status in ('Santai','Fokus','Tidur'))
);

-- Pertemanan: dibuat lewat QR, berlaku setelah disetujui
create table public.friendships (
  requester uuid not null references public.profiles on delete cascade,
  addressee uuid not null references public.profiles on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

-- Pesan antar dua teman
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null default auth.uid() references public.profiles on delete cascade,
  recipient uuid not null references public.profiles on delete cascade,
  topic text not null default 'Umum' check (char_length(topic) between 1 and 30),
  type text not null check (type in ('text','image','video','audio','file')),
  body text check (char_length(body) <= 4000),
  file_path text,
  file_name text,
  file_size bigint,
  created_at timestamptz not null default now()
);
create index on public.messages (recipient, created_at);
create index on public.messages (sender, created_at);

create function public.is_friend(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
    where f.accepted and (
      (f.requester = auth.uid() and f.addressee = other) or
      (f.addressee = auth.uid() and f.requester = other)));
$$;

-- Aturan akses (RLS)
alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.messages enable row level security;

create policy "lihat profil sendiri dan terkait" on public.profiles for select to authenticated
  using (id = auth.uid() or exists (
    select 1 from public.friendships f
    where (f.requester = auth.uid() and f.addressee = profiles.id)
       or (f.addressee = auth.uid() and f.requester = profiles.id)));
create policy "buat profil sendiri" on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy "ubah profil sendiri" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "lihat pertemanan sendiri" on public.friendships for select to authenticated
  using (auth.uid() in (requester, addressee));
create policy "minta berteman" on public.friendships for insert to authenticated
  with check (requester = auth.uid() and not accepted);
create policy "setujui permintaan" on public.friendships for update to authenticated
  using (addressee = auth.uid()) with check (addressee = auth.uid());
create policy "tolak atau hapus teman" on public.friendships for delete to authenticated
  using (auth.uid() in (requester, addressee));

create policy "baca pesan sendiri" on public.messages for select to authenticated
  using (auth.uid() in (sender, recipient));
create policy "kirim ke teman" on public.messages for insert to authenticated
  with check (sender = auth.uid() and public.is_friend(recipient));
create policy "hapus pesan sendiri" on public.messages for delete to authenticated
  using (sender = auth.uid());

-- Hak akses untuk pengguna yang sudah login
-- Penting: hanya kolom 'accepted' yang boleh diubah
revoke update on public.friendships from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, delete on public.friendships to authenticated;
grant update (accepted) on public.friendships to authenticated;
grant select, insert, delete on public.messages to authenticated;

-- Pesan dan permintaan teman muncul secara langsung
alter publication supabase_realtime add table public.messages, public.friendships;
