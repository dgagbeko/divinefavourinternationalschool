-- FICTIONAL DEMO DATA for testing. Every name, phone number and email here is invented.
-- Never load real pupils' details into a test or demo database.

-- Logins (on Supabase these are created by the server function, not by SQL)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'superadmin@demo.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'head@demo.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'accounts@demo.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'kg1.teacher@demo.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'p1.maths@demo.test'),
  ('00000000-0000-0000-0000-0000000000b3', 'new.teacher@demo.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'parent.one@demo.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'parent.two@demo.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'parent.left@demo.test');

insert into public.profiles (id, full_name, email, is_active) values
  ('00000000-0000-0000-0000-0000000000a1', 'Demo Super Admin', 'superadmin@demo.test', true),
  ('00000000-0000-0000-0000-0000000000a2', 'Demo Head Teacher', 'head@demo.test', true),
  ('00000000-0000-0000-0000-0000000000a3', 'Demo Accountant', 'accounts@demo.test', true),
  ('00000000-0000-0000-0000-0000000000b1', 'Demo KG 1 Teacher', 'kg1.teacher@demo.test', true),
  ('00000000-0000-0000-0000-0000000000b2', 'Demo P1 Maths Teacher', 'p1.maths@demo.test', true),
  ('00000000-0000-0000-0000-0000000000b3', 'Demo Unassigned Teacher', 'new.teacher@demo.test', true),
  ('00000000-0000-0000-0000-0000000000c1', 'Demo Parent One', 'parent.one@demo.test', true),
  ('00000000-0000-0000-0000-0000000000c2', 'Demo Parent Two', 'parent.two@demo.test', true),
  ('00000000-0000-0000-0000-0000000000c3', 'Demo Former Parent', 'parent.left@demo.test', false);

insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'super_admin'),
  ('00000000-0000-0000-0000-0000000000a2', 'head_teacher'),
  ('00000000-0000-0000-0000-0000000000a3', 'accountant'),
  ('00000000-0000-0000-0000-0000000000b1', 'teacher'),
  ('00000000-0000-0000-0000-0000000000b2', 'teacher'),
  ('00000000-0000-0000-0000-0000000000b3', 'teacher'),
  ('00000000-0000-0000-0000-0000000000c1', 'parent'),
  ('00000000-0000-0000-0000-0000000000c2', 'parent'),
  ('00000000-0000-0000-0000-0000000000c3', 'parent');

insert into public.staff (id, user_id, full_name, position, phone) values
  ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-0000000000a2', 'Demo Head Teacher', 'Head Teacher', '020 000 0001'),
  ('00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-0000000000a3', 'Demo Accountant', 'Accountant', '020 000 0002'),
  ('00000000-0000-0000-0000-00000000f003', '00000000-0000-0000-0000-0000000000b1', 'Demo KG 1 Teacher', 'Class Teacher', '020 000 0003'),
  ('00000000-0000-0000-0000-00000000f004', '00000000-0000-0000-0000-0000000000b2', 'Demo P1 Maths Teacher', 'Subject Teacher', '020 000 0004'),
  ('00000000-0000-0000-0000-00000000f005', '00000000-0000-0000-0000-0000000000b3', 'Demo Unassigned Teacher', 'Teacher', '020 000 0005');

insert into public.staff_assignments (staff_id, class_id, subject_id, is_class_teacher)
select '00000000-0000-0000-0000-00000000f003', c.id, null, true from public.classes c where c.name = 'KG 1';
insert into public.staff_assignments (staff_id, class_id, subject_id, is_class_teacher)
select '00000000-0000-0000-0000-00000000f004', c.id, s.id, false
from public.classes c, public.subjects s where c.name = 'Primary 1' and s.code = 'MATH';

-- Pupils: A (KG 1) and B (Primary 1) are siblings; C (KG 1); D (Nursery 1).
insert into public.students (id, first_name, last_name, gender, date_of_birth, current_class_id, admission_date) values
  ('00000000-0000-0000-0000-0000000005a0', 'Akosua', 'Demo-Mensah', 'female', '2021-03-14', (select id from public.classes where name = 'KG 1'), '2026-09-07'),
  ('00000000-0000-0000-0000-0000000005b0', 'Kofi', 'Demo-Mensah', 'male', '2019-11-02', (select id from public.classes where name = 'Primary 1'), '2026-09-07'),
  ('00000000-0000-0000-0000-0000000005c0', 'Esi', 'Demo-Owusu', 'female', '2021-06-30', (select id from public.classes where name = 'KG 1'), '2026-09-07'),
  ('00000000-0000-0000-0000-0000000005d0', 'Yaw', 'Demo-Asante', 'male', '2023-01-20', (select id from public.classes where name = 'Nursery 1'), '2026-09-07');

insert into public.guardians (id, user_id, full_name, phone, email) values
  ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000000c1', 'Demo Parent One', '055 000 0001', 'parent.one@demo.test'),
  ('00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-0000000000c2', 'Demo Parent Two', '055 000 0002', 'parent.two@demo.test'),
  ('00000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-0000000000c3', 'Demo Former Parent', '055 000 0003', 'parent.left@demo.test'),
  ('00000000-0000-0000-0000-00000000e004', null, 'Demo Grandmother', '055 000 0004', null);

insert into public.student_guardians (student_id, guardian_id, relationship, is_primary) values
  ('00000000-0000-0000-0000-0000000005a0', '00000000-0000-0000-0000-00000000e001', 'Mother', true),
  ('00000000-0000-0000-0000-0000000005b0', '00000000-0000-0000-0000-00000000e001', 'Mother', true),
  ('00000000-0000-0000-0000-0000000005c0', '00000000-0000-0000-0000-00000000e002', 'Father', true),
  ('00000000-0000-0000-0000-0000000005c0', '00000000-0000-0000-0000-00000000e003', 'Mother', false),
  ('00000000-0000-0000-0000-0000000005d0', '00000000-0000-0000-0000-00000000e004', 'Grandmother', true);

insert into public.student_medical (student_id, allergies, notes) values
  ('00000000-0000-0000-0000-0000000005a0', 'Groundnuts', 'Demo note'),
  ('00000000-0000-0000-0000-0000000005c0', 'None known', 'Demo note');

insert into public.emergency_contacts (student_id, full_name, relationship, phone) values
  ('00000000-0000-0000-0000-0000000005a0', 'Demo Uncle', 'Uncle', '024 000 0009'),
  ('00000000-0000-0000-0000-0000000005c0', 'Demo Aunt', 'Aunt', '024 000 0008');

insert into public.consents (student_id, guardian_id, consent_type, granted) values
  ('00000000-0000-0000-0000-0000000005a0', '00000000-0000-0000-0000-00000000e001', 'data_processing', true),
  ('00000000-0000-0000-0000-0000000005a0', '00000000-0000-0000-0000-00000000e001', 'photo_internal', true),
  ('00000000-0000-0000-0000-0000000005c0', '00000000-0000-0000-0000-00000000e002', 'data_processing', true);

insert into public.student_documents (student_id, doc_type, title, storage_path) values
  ('00000000-0000-0000-0000-0000000005a0', 'Birth certificate', 'Birth certificate', '00000000-0000-0000-0000-0000000005a0/birth.pdf'),
  ('00000000-0000-0000-0000-0000000005c0', 'Birth certificate', 'Birth certificate', '00000000-0000-0000-0000-0000000005c0/birth.pdf');

insert into storage.objects (bucket_id, name) values
  ('student-photos', '00000000-0000-0000-0000-0000000005a0/photo.jpg'),
  ('student-photos', '00000000-0000-0000-0000-0000000005c0/photo.jpg'),
  ('student-documents', '00000000-0000-0000-0000-0000000005a0/birth.pdf'),
  ('student-documents', '00000000-0000-0000-0000-0000000005c0/birth.pdf');
