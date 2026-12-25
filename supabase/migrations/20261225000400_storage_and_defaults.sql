-- Phase 1, migration 4 of 4: private file storage and starting data.

-- ---------- Storage buckets ----------
-- Student photos and documents are PRIVATE: the portal shows them through
-- short-lived signed links. Only the school logo is public.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('student-photos', 'student-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('student-documents', 'student-documents', false, 10485760,
     array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  ('school-assets', 'school-assets', true, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'])
on conflict (id) do nothing;

-- Files are stored as <student_id>/<file name>. This reads the student id safely.
create or replace function public.storage_student_id(object_name text)
returns uuid language sql immutable as $$
  select case when split_part(object_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(object_name, '/', 1)::uuid end
$$;

create policy "photos: read own scope" on storage.objects for select to authenticated
  using (bucket_id = 'student-photos' and public.can_read_student(public.storage_student_id(name)));
create policy "photos: management uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'student-photos' and public.is_management() and public.storage_student_id(name) is not null);
create policy "photos: management replaces" on storage.objects for update to authenticated
  using (bucket_id = 'student-photos' and public.is_management());
create policy "photos: management deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'student-photos' and public.is_management());

create policy "documents: management or own guardian reads" on storage.objects for select to authenticated
  using (bucket_id = 'student-documents'
         and (public.is_management() or public.is_guardian_of(public.storage_student_id(name))));
create policy "documents: management uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'student-documents' and public.is_management() and public.storage_student_id(name) is not null);
create policy "documents: management deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'student-documents' and public.is_management());

create policy "school assets: super admin uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'school-assets' and public.has_role('super_admin'));
create policy "school assets: super admin replaces" on storage.objects for update to authenticated
  using (bucket_id = 'school-assets' and public.has_role('super_admin'));
create policy "school assets: super admin deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'school-assets' and public.has_role('super_admin'));

-- ---------- Starting data (all editable in Settings) ----------
insert into public.school_settings (id) values (1) on conflict (id) do nothing;

insert into public.class_levels (name, short_name, stage, assessment, sort_order, is_active) values
  ('Crèche', 'CR', 'early_years', 'developmental', 10, true),
  ('Nursery 1', 'N1', 'early_years', 'developmental', 20, true),
  ('Nursery 2', 'N2', 'early_years', 'developmental', 30, true),
  ('KG 1', 'KG1', 'early_years', 'developmental', 40, true),
  ('KG 2', 'KG2', 'early_years', 'developmental', 50, true),
  ('Primary 1', 'P1', 'primary', 'scored', 60, true),
  ('Primary 2', 'P2', 'primary', 'scored', 70, false),
  ('Primary 3', 'P3', 'primary', 'scored', 80, false),
  ('Primary 4', 'P4', 'primary', 'scored', 90, false),
  ('Primary 5', 'P5', 'primary', 'scored', 100, false),
  ('Primary 6', 'P6', 'primary', 'scored', 110, false),
  ('JHS 1', 'JHS1', 'jhs', 'scored', 120, false),
  ('JHS 2', 'JHS2', 'jhs', 'scored', 130, false),
  ('JHS 3', 'JHS3', 'jhs', 'scored', 140, false)
on conflict (name) do nothing;

-- Learning areas. Check these against the NaCCA curriculum before Phase 4 (assessment).
insert into public.subjects (name, code) values
  ('Personal, Social and Emotional Development', 'PSED'),
  ('Communication and Language', 'CL'),
  ('Physical Development', 'PD'),
  ('Language and Literacy', 'LL'),
  ('Numeracy', 'NUM'),
  ('Our World and Our People', 'OWOP'),
  ('Creative Arts', 'CA'),
  ('English Language', 'ENG'),
  ('Mathematics', 'MATH'),
  ('Science', 'SCI'),
  ('Ghanaian Language', 'GHL'),
  ('Religious and Moral Education', 'RME'),
  ('History', 'HIST'),
  ('Physical Education', 'PE')
on conflict (name) do nothing;

insert into public.class_level_subjects (class_level_id, subject_id)
select cl.id, s.id from public.class_levels cl join public.subjects s on
  (cl.short_name in ('CR', 'N1', 'N2') and s.code in ('PSED', 'CL', 'PD', 'LL', 'NUM', 'CA'))
  or (cl.short_name in ('KG1', 'KG2') and s.code in ('LL', 'NUM', 'OWOP', 'CA', 'PSED', 'PD'))
  or (cl.short_name like 'P%' and s.code in ('ENG', 'MATH', 'SCI', 'OWOP', 'GHL', 'CA', 'RME', 'HIST', 'PE'))
on conflict do nothing;

-- A first academic year with three terms. Change the dates in Settings to the real calendar.
insert into public.academic_years (name, start_date, end_date, is_current)
values ('2026/2027', '2026-09-07', '2027-07-30', true)
on conflict (name) do nothing;

insert into public.terms (academic_year_id, term_number, name, start_date, end_date, next_term_begins, is_current)
select y.id, t.n, t.name, t.s::date, t.e::date, t.nb::date, t.cur
from public.academic_years y
cross join (values
  (1, 'First Term',  '2026-09-07', '2026-12-18', '2027-01-11', false),
  (2, 'Second Term', '2027-01-11', '2027-04-09', '2027-04-26', true),
  (3, 'Third Term',  '2027-04-26', '2027-07-30', null,         false)
) as t(n, name, s, e, nb, cur)
where y.name = '2026/2027'
on conflict (academic_year_id, term_number) do nothing;

insert into public.classes (class_level_id, academic_year_id, name)
select cl.id, y.id, cl.name
from public.class_levels cl cross join public.academic_years y
where cl.is_active and y.name = '2026/2027'
on conflict do nothing;
