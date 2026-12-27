-- The logos bucket takes logos, from the people who edit boardgames.
--
-- Since the first schema, any signed-in account could put any file of any size
-- in this public bucket — a web page, an archive — and overwrite or delete
-- everybody's logos: the policies only looked at the bucket's name, although
-- every other write on boardgames had long been given a permission.
--
-- The types are the ones the boardgame form offers (`LOGO_MIME`). The app never
-- shrinks a picture, so the size leaves room for a photo off a phone. Both only
-- bear on new files: the ones already stored stay as they are.
update storage.buckets
   set file_size_limit    = 10 * 1024 * 1024,
       allowed_mime_types = array['image/png', 'image/jpeg']
 where id = 'logos';

-- The logo is sent as soon as it is picked, before the game is saved: whoever
-- may add a game or edit one may send one.
drop policy if exists logos_authenticated_insert on storage.objects;
create policy logos_authenticated_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'logos'
    and (
      (select public.has_permission('boardgames.create'))
      or (select public.has_permission('boardgames.update'))
    )
  );

drop policy if exists logos_authenticated_update on storage.objects;
create policy logos_authenticated_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'logos' and (select public.has_permission('boardgames.update'))
  )
  with check (
    bucket_id = 'logos' and (select public.has_permission('boardgames.update'))
  );

drop policy if exists logos_authenticated_delete on storage.objects;
create policy logos_authenticated_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'logos' and (select public.has_permission('boardgames.update'))
  );
