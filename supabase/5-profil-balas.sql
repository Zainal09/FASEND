-- v0.5: foto profil dan balas pesan. Jalankan sekali di SQL Editor setelah 1-4.
alter table public.profiles add column avatar text;
alter table public.profiles add constraint avatar_folder_sendiri
  check (avatar is null or avatar like id::text || '/%');

alter table public.messages add column reply_to uuid references public.messages on delete set null;
create index on public.messages (reply_to) where reply_to is not null;

-- Foto profil: bucket privat, maksimal 1 MB, folder = id pemilik
insert into storage.buckets (id, name, public, file_size_limit)
values ('avatars', 'avatars', false, 1048576);

create policy "unggah foto sendiri" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "hapus foto sendiri" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
-- terlihat oleh pemilik dan orang yang boleh melihat profilnya (aturan RLS profiles)
create policy "lihat foto profil terkait" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and exists (
    select 1 from public.profiles p where p.id::text = (storage.foldername(objects.name))[1]));
