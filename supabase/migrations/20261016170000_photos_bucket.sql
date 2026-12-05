-- Private bucket for laundry photos (drying, "empty spot", "still hanging"
-- reports). Objects live under "<uploader user id>/", so deleting an account
-- removes everything that user uploaded. Access policies come with uploads.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('drying-photos', 'drying-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;
