-- Divine Favour School Management System
-- Phase 1, migration 1 of 4: core tables.
-- Classes, subjects, grading and number formats are data, never hard-coded.

-- ---------- Types ----------
create type public.app_role as enum ('super_admin', 'head_teacher', 'accountant', 'teacher', 'parent');
create type public.school_stage as enum ('early_years', 'primary', 'jhs', 'shs');
create type public.assessment_style as enum ('developmental', 'scored');
create type public.student_status as enum ('active', 'transferred', 'withdrawn', 'graduated');
create type public.staff_status as enum ('active', 'on_leave', 'left');
create type public.gender as enum ('female', 'male');
create type public.consent_type as enum ('data_processing', 'photo_internal', 'photo_public', 'emergency_medical');

-- ---------- Shared helpers ----------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- School settings (one row) ----------
create table public.school_settings (
  id smallint primary key default 1 check (id = 1),
  school_name text not null default 'Divine Favour International School',
  short_name text not null default 'Divine Favour',
  motto text default 'Soaring Higher',
  address text default 'Low-Cost, Jasikan, Oti Region, Ghana',
  phone text default '024 967 0807',
  email text default 'divinefavourschoolsgh@gmail.com',
  website text default 'https://www.divinefavourschool.com',
  logo_path text,                                   -- path in the public "school-assets" bucket
  admission_number_format text not null default 'DFIS/{YYYY}/{SEQ:4}',
  staff_number_format text not null default 'DFIS-STF-{SEQ:3}',
  receipt_number_format text not null default 'RCT-{YYYY}-{SEQ:5}',
  session_timeout_minutes int not null default 30 check (session_timeout_minutes between 5 and 240),
  currency text not null default 'GHS',
  updated_at timestamptz not null default now()
);
create trigger school_settings_updated before update on public.school_settings
  for each row execute function public.set_updated_at();

-- Counters behind automatic numbers (admission, staff, receipts later).
create table public.number_sequences (
  name text not null,
  period text not null default '',               -- e.g. the year for yearly-reset formats
  last_value int not null default 0,
  primary key (name, period)
);

-- ---------- Accounts ----------
-- One profile per login (auth.users). Roles live in user_roles.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text,
  phone text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null,
  granted_at timestamptz not null default now(),
  granted_by uuid references public.profiles(id),
  primary key (user_id, role)
);

-- ---------- Academic structure ----------
create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,                       -- e.g. 2026/2027
  start_date date not null,
  end_date date not null,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  check (end_date > start_date)
);
create unique index academic_years_one_current on public.academic_years (is_current) where is_current;

create table public.terms (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  term_number smallint not null check (term_number between 1 and 3),
  name text not null,                              -- e.g. First Term
  start_date date not null,
  end_date date not null,
  next_term_begins date,                           -- printed on report cards
  is_current boolean not null default false,
  unique (academic_year_id, term_number),
  check (end_date > start_date)
);
create unique index terms_one_current on public.terms (is_current) where is_current;

-- The ladder of levels: Creche, Nursery 1 ... Primary 6, JHS 1 ... SHS 3.
create table public.class_levels (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  short_name text not null unique,
  stage public.school_stage not null,
  assessment public.assessment_style not null,
  sort_order int not null,
  is_active boolean not null default true
);

-- A class is a level in a given academic year (optionally a stream, e.g. "A").
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  class_level_id uuid not null references public.class_levels(id),
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  stream text not null default '',
  name text not null,
  capacity int check (capacity is null or capacity > 0),
  is_active boolean not null default true,
  unique (class_level_id, academic_year_id, stream)
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,                       -- subject or learning area
  code text unique,
  is_active boolean not null default true
);

-- Which subjects or learning areas each level studies.
create table public.class_level_subjects (
  class_level_id uuid not null references public.class_levels(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  primary key (class_level_id, subject_id)
);

-- ---------- Staff ----------
create table public.staff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.profiles(id) on delete set null,
  staff_number text unique,
  full_name text not null,
  gender public.gender,
  phone text,
  email text,
  position text,                                   -- e.g. Class Teacher, Caregiver, Accountant
  date_joined date,
  status public.staff_status not null default 'active',
  qualifications text,
  address text,
  emergency_contact_name text,
  emergency_contact_phone text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger staff_updated before update on public.staff
  for each row execute function public.set_updated_at();

-- Teacher to class (and optionally subject). subject_id null = whole class.
create table public.staff_assignments (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  is_class_teacher boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index staff_assignments_unique on public.staff_assignments
  (staff_id, class_id, coalesce(subject_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ---------- Students and families ----------
create table public.students (
  id uuid primary key default gen_random_uuid(),
  admission_number text unique,                    -- filled automatically if left blank
  first_name text not null,
  middle_name text,
  last_name text not null,
  preferred_name text,
  gender public.gender,
  date_of_birth date,
  photo_path text,                                 -- path in the private "student-photos" bucket
  current_class_id uuid references public.classes(id),
  status public.student_status not null default 'active',
  status_reason text,
  status_date date,
  admission_date date not null default current_date,
  previous_school text,
  home_address text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) default auth.uid()
);
create index students_class_idx on public.students (current_class_id);
create index students_name_idx on public.students (lower(last_name), lower(first_name));
create trigger students_updated before update on public.students
  for each row execute function public.set_updated_at();

create table public.guardians (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.profiles(id) on delete set null,  -- portal login, if invited
  full_name text not null,
  phone text,
  alt_phone text,
  email text,
  occupation text,
  address text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger guardians_updated before update on public.guardians
  for each row execute function public.set_updated_at();

-- Many-to-many: a child can have several guardians and a guardian several children.
create table public.student_guardians (
  student_id uuid not null references public.students(id) on delete cascade,
  guardian_id uuid not null references public.guardians(id) on delete cascade,
  relationship text not null default 'Parent',     -- Mother, Father, Aunt, Guardian ...
  is_primary boolean not null default false,
  receives_messages boolean not null default true,
  lives_with_child boolean not null default true,
  primary key (student_id, guardian_id)
);
create index student_guardians_guardian_idx on public.student_guardians (guardian_id);

create table public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  full_name text not null,
  relationship text,
  phone text not null,
  priority smallint not null default 1
);
create index emergency_contacts_student_idx on public.emergency_contacts (student_id);

-- Kept apart from students so access can be stricter (no Accountant access).
create table public.student_medical (
  student_id uuid primary key references public.students(id) on delete cascade,
  allergies text,
  conditions text,
  medications text,
  dietary_needs text,
  doctor_or_clinic text,
  doctor_phone text,
  notes text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) default auth.uid()
);
create trigger student_medical_updated before update on public.student_medical
  for each row execute function public.set_updated_at();

create table public.student_documents (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  doc_type text not null default 'Other',          -- Birth certificate, Weighing card, Previous report ...
  title text not null,
  storage_path text not null unique,               -- path in the private "student-documents" bucket
  uploaded_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index student_documents_student_idx on public.student_documents (student_id);

-- Class history. Rows are written automatically when a student's class changes.
create table public.enrolments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  class_id uuid not null references public.classes(id),
  start_date date not null default current_date,
  end_date date,
  reason text,
  created_at timestamptz not null default now()
);
create index enrolments_student_idx on public.enrolments (student_id);
create unique index enrolments_one_open on public.enrolments (student_id) where end_date is null;

-- Guardian consent (Data Protection Act, 2012, Act 843). Photo consent is separate.
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  guardian_id uuid references public.guardians(id) on delete set null,
  consent_type public.consent_type not null,
  granted boolean not null,
  method text not null default 'Paper form',       -- Paper form, Portal, Verbal (witnessed)
  notes text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid references public.profiles(id) default auth.uid()
);
create index consents_student_idx on public.consents (student_id, consent_type, recorded_at desc);

-- ---------- Audit log ----------
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid default auth.uid(),
  action text not null,                            -- INSERT, UPDATE, DELETE, or a named action
  table_name text not null,
  record_id text,
  old_data jsonb,
  new_data jsonb
);
create index audit_log_at_idx on public.audit_log (at desc);
create index audit_log_record_idx on public.audit_log (table_name, record_id);
