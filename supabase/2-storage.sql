-- Bucket privat, maksimal 50 MB per file (batas paket gratis)
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 52428800);

-- Susunan folder: <id pengirim>/<id penerima>/<nama file>
create policy "unggah untuk teman" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.profiles p
      where p.id::text = (storage.foldername(objects.name))[2] and public.is_friend(p.id)));

create policy "pengirim dan penerima bisa membuka" on storage.objects for select to authenticated
  using (
    bucket_id = 'media'
    and auth.uid()::text in ((storage.foldername(name))[1], (storage.foldername(name))[2]));

create policy "pengirim bisa menghapus" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
