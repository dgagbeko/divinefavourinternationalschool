-- Phase 1, migration 2 of 4: helper functions, automatic numbers, history and audit.

-- ---------- Who is asking? ----------
-- Roles of the signed-in user, regardless of two-step status (the portal uses
-- this to decide whether to ask for the authenticator code).
create or replace function public.my_roles()
returns setof public.app_role
language sql stable security definer set search_path = public as $$
  select ur.role
  from public.user_roles ur
  join public.profiles p on p.id = ur.user_id
  where ur.user_id = auth.uid() and p.is_active
$$;

-- Does the signed-in user hold this role right now?
-- Super Admin and Accountant powers only count after two-step login (aal2).
create or replace function public.has_role(r public.app_role)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid()
      and ur.role = r
      and p.is_active
  )
  and (
    r not in ('super_admin', 'accountant')
    or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
  )
$$;

create or replace function public.is_management()
returns boolean language sql stable as $$
  select public.has_role('super_admin') or public.has_role('head_teacher')
$$;

create or replace function public.is_staff()
returns boolean language sql stable as $$
  select public.has_role('super_admin') or public.has_role('head_teacher')
      or public.has_role('accountant') or public.has_role('teacher')
$$;

create or replace function public.my_staff_id()
returns uuid language sql stable security definer set search_path = public as $$
  select s.id from public.staff s
  join public.profiles p on p.id = s.user_id
  where s.user_id = auth.uid() and p.is_active and s.status <> 'left'
$$;

create or replace function public.my_guardian_id()
returns uuid language sql stable security definer set search_path = public as $$
  select g.id from public.guardians g
  join public.profiles p on p.id = g.user_id
  where g.user_id = auth.uid() and p.is_active
$$;

-- Teacher is assigned to this class (any subject, or as class teacher).
create or replace function public.teaches_class(c uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('teacher') and exists (
    select 1 from public.staff_assignments a
    where a.class_id = c and a.staff_id = public.my_staff_id()
  )
$$;

create or replace function public.teaches_student(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('teacher') and exists (
    select 1 from public.students st
    join public.staff_assignments a on a.class_id = st.current_class_id
    where st.id = s and a.staff_id = public.my_staff_id()
  )
$$;

create or replace function public.is_guardian_of(s uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('parent') and exists (
    select 1 from public.student_guardians sg
    where sg.student_id = s and sg.guardian_id = public.my_guardian_id()
  )
$$;

-- Full student record (not finance-only views).
create or replace function public.can_read_student(s uuid)
returns boolean language sql stable as $$
  select public.is_management() or public.teaches_student(s) or public.is_guardian_of(s)
$$;

-- ---------- Automatic numbers ----------
-- Format tokens: {YYYY} {YY} {SEQ:n}. Yearly formats restart at 1 each year.
create or replace function public.next_number(seq_name text, fmt text, on_date date default current_date)
returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  v_period text := case when fmt ~ '\{YY(YY)?\}' then to_char(on_date, 'YYYY') else '' end;
  v_next int;
  v_width int := coalesce((regexp_match(fmt, '\{SEQ:(\d+)\}'))[1]::int, 4);
  v_out text;
begin
  insert into public.number_sequences as ns (name, period, last_value)
  values (seq_name, v_period, 1)
  on conflict (name, period) do update set last_value = ns.last_value + 1
  returning last_value into v_next;

  v_out := replace(fmt, '{YYYY}', to_char(on_date, 'YYYY'));
  v_out := replace(v_out, '{YY}', to_char(on_date, 'YY'));
  v_out := regexp_replace(v_out, '\{SEQ:\d+\}', lpad(v_next::text, v_width, '0'));
  v_out := replace(v_out, '{SEQ}', v_next::text);
  return v_out;
end $$;
revoke execute on function public.next_number(text, text, date) from public, anon, authenticated;

create or replace function public.students_fill_admission_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.admission_number is null or btrim(new.admission_number) = '' then
    new.admission_number := public.next_number(
      'admission',
      (select admission_number_format from public.school_settings where id = 1),
      coalesce(new.admission_date, current_date));
  end if;
  return new;
end $$;
create trigger students_admission_number before insert on public.students
  for each row execute function public.students_fill_admission_number();

create or replace function public.staff_fill_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.staff_number is null or btrim(new.staff_number) = '' then
    new.staff_number := public.next_number(
      'staff',
      (select staff_number_format from public.school_settings where id = 1),
      coalesce(new.date_joined, current_date));
  end if;
  return new;
end $$;
create trigger staff_number before insert on public.staff
  for each row execute function public.staff_fill_number();

-- ---------- Class history ----------
create or replace function public.students_track_class() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.current_class_id is not null then
      insert into public.enrolments (student_id, class_id, start_date, reason)
      values (new.id, new.current_class_id, coalesce(new.admission_date, current_date), 'Admitted');
    end if;
  elsif new.current_class_id is distinct from old.current_class_id then
    update public.enrolments set end_date = current_date
      where student_id = new.id and end_date is null;
    if new.current_class_id is not null then
      insert into public.enrolments (student_id, class_id, reason)
      values (new.id, new.current_class_id, 'Class changed');
    end if;
  end if;
  return null;
end $$;
create trigger students_class_history after insert or update of current_class_id on public.students
  for each row execute function public.students_track_class();

-- ---------- Audit trail ----------
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_id text := coalesce(v_new ->> 'id', v_old ->> 'id',
                        v_new ->> 'student_id', v_old ->> 'student_id',
                        v_new ->> 'user_id', v_old ->> 'user_id');
begin
  if tg_op = 'UPDATE' and v_old - 'updated_at' = v_new - 'updated_at' then
    return null;  -- nothing really changed
  end if;
  insert into public.audit_log (user_id, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name, v_id, v_old, v_new);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'school_settings', 'profiles', 'user_roles', 'academic_years', 'terms', 'class_levels', 'classes',
    'subjects', 'class_level_subjects', 'staff', 'staff_assignments', 'students', 'guardians',
    'student_guardians', 'emergency_contacts', 'student_medical', 'student_documents', 'consents'
  ] loop
    execute format('create trigger %I after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t || '_audit', t);
  end loop;
end $$;

-- ---------- Current year and term ----------
create or replace function public.set_current_academic_year(p_year uuid)
returns void language plpgsql security invoker as $$
begin
  if not public.is_management() then raise exception 'Only the Head Teacher or Super Admin can do this.'; end if;
  update public.academic_years set is_current = false where is_current and id <> p_year;
  update public.academic_years set is_current = true where id = p_year;
end $$;

create or replace function public.set_current_term(p_term uuid)
returns void language plpgsql security invoker as $$
begin
  if not public.is_management() then raise exception 'Only the Head Teacher or Super Admin can do this.'; end if;
  update public.terms set is_current = false where is_current and id <> p_term;
  update public.terms set is_current = true where id = p_term;
end $$;

-- ---------- Directory view: names and classes only ----------
-- Used by the Accountant (fees) and by staff lists. Runs as owner, so it
-- filters rows itself and exposes no dates of birth, addresses or medical data.
create or replace view public.student_directory
with (security_barrier = true) as
select s.id, s.admission_number, s.first_name, s.middle_name, s.last_name, s.preferred_name,
       s.status, s.current_class_id, c.name as class_name, cl.sort_order as class_sort
from public.students s
left join public.classes c on c.id = s.current_class_id
left join public.class_levels cl on cl.id = c.class_level_id
where public.is_staff() or public.is_guardian_of(s.id);

-- ---------- Dashboard numbers (respects each user's access) ----------
create or replace function public.dashboard_summary()
returns jsonb language sql stable security invoker as $$
  select jsonb_build_object(
    'active_students', (select count(*) from public.student_directory where status = 'active'),
    'by_class', coalesce((
      select jsonb_agg(jsonb_build_object('class', class_name, 'count', n) order by sort)
      from (select class_name, min(class_sort) as sort, count(*) n
            from public.student_directory where status = 'active' and class_name is not null
            group by class_name) x), '[]'::jsonb),
    'staff', (select count(*) from public.staff where status <> 'left'),
    'guardians', (select count(*) from public.guardians),
    'students_without_guardian', (
      select count(*) from public.students s
      where s.status = 'active'
        and not exists (select 1 from public.student_guardians sg where sg.student_id = s.id)),
    'students_without_consent', (
      select count(*) from public.students s
      where s.status = 'active'
        and not exists (select 1 from public.consents c
                        where c.student_id = s.id and c.consent_type = 'data_processing' and c.granted))
  )
$$;

-- ---------- CSV import ----------
-- Imports students (and optionally one guardian each) in one go.
-- All rows succeed or none are saved. Runs with the caller's permissions.
-- Expected keys per row: first_name, last_name, middle_name, gender, date_of_birth (YYYY-MM-DD),
-- class, admission_number, admission_date, home_address,
-- guardian_name, guardian_relationship, guardian_phone, guardian_email
create or replace function public.import_students(p_rows jsonb)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  r jsonb;
  i int := 0;
  v_class uuid;
  v_student uuid;
  v_guardian uuid;
  v_errors jsonb := '[]'::jsonb;
  v_created int := 0;
  v_year uuid := (select id from public.academic_years where is_current);
begin
  if not public.is_management() then
    raise exception 'Only the Head Teacher or Super Admin can import students.';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Expected a list of rows.'; end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    v_class := null;
    if coalesce(btrim(r ->> 'first_name'), '') = '' or coalesce(btrim(r ->> 'last_name'), '') = '' then
      v_errors := v_errors || jsonb_build_object('row', i, 'error', 'First name and last name are required.');
      continue;
    end if;
    if coalesce(btrim(r ->> 'class'), '') <> '' then
      select c.id into v_class
      from public.classes c join public.class_levels cl on cl.id = c.class_level_id
      where c.academic_year_id = v_year
        and regexp_replace(lower(r ->> 'class'), '[^a-z0-9]', '', 'g') in (
              regexp_replace(lower(c.name), '[^a-z0-9]', '', 'g'),
              regexp_replace(lower(cl.short_name), '[^a-z0-9]', '', 'g'),
              regexp_replace(lower(cl.name), '[^a-z0-9]', '', 'g'))
      order by c.stream limit 1;
      if v_class is null then
        v_errors := v_errors || jsonb_build_object('row', i, 'error',
          format('Class "%s" was not found in the current academic year.', r ->> 'class'));
        continue;
      end if;
    end if;
    if coalesce(r ->> 'gender', '') <> '' and lower(r ->> 'gender') not in ('female', 'male', 'f', 'm') then
      v_errors := v_errors || jsonb_build_object('row', i, 'error', 'Gender must be Female or Male.');
      continue;
    end if;

    begin
      insert into public.students (admission_number, first_name, middle_name, last_name, gender,
                                   date_of_birth, current_class_id, admission_date, home_address)
      values (nullif(btrim(r ->> 'admission_number'), ''),
              btrim(r ->> 'first_name'), nullif(btrim(r ->> 'middle_name'), ''), btrim(r ->> 'last_name'),
              case lower(left(coalesce(r ->> 'gender', ''), 1)) when 'f' then 'female'::public.gender
                                                              when 'm' then 'male'::public.gender end,
              nullif(r ->> 'date_of_birth', '')::date, v_class,
              coalesce(nullif(r ->> 'admission_date', '')::date, current_date),
              nullif(btrim(r ->> 'home_address'), ''))
      returning id into v_student;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row', i, 'error', sqlerrm);
      continue;
    end;

    if coalesce(btrim(r ->> 'guardian_name'), '') <> '' then
      v_guardian := null;
      if coalesce(btrim(r ->> 'guardian_phone'), '') <> '' then
        select id into v_guardian from public.guardians
        where regexp_replace(phone, '\D', '', 'g') = regexp_replace(r ->> 'guardian_phone', '\D', '', 'g')
        limit 1;  -- reuse a guardian already in the system (siblings)
      end if;
      if v_guardian is null then
        insert into public.guardians (full_name, phone, email)
        values (btrim(r ->> 'guardian_name'), nullif(btrim(r ->> 'guardian_phone'), ''),
                nullif(lower(btrim(r ->> 'guardian_email')), ''))
        returning id into v_guardian;
      end if;
      insert into public.student_guardians (student_id, guardian_id, relationship, is_primary)
      values (v_student, v_guardian, coalesce(nullif(btrim(r ->> 'guardian_relationship'), ''), 'Parent'), true)
      on conflict do nothing;
    end if;
    v_created := v_created + 1;
  end loop;

  if jsonb_array_length(v_errors) > 0 then
    -- Undo everything so a fixed file can simply be imported again.
    raise exception using message = 'IMPORT_FAILED', detail = v_errors::text;
  end if;
  return jsonb_build_object('created', v_created);
end $$;
