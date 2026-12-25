-- Phase 1, migration 3 of 4: Row Level Security on every table.
-- The portal hides buttons too, but THESE rules are what actually protect the data.
-- Signed-out visitors (anon) get nothing.

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;
revoke all on public.student_directory from anon;
revoke execute on all functions in schema public from anon;

-- ---------- Settings: everyone signed in can read; Super Admin edits ----------
create policy "settings: read" on public.school_settings for select to authenticated using (true);
create policy "settings: super admin edits" on public.school_settings for update to authenticated
  using (public.has_role('super_admin')) with check (public.has_role('super_admin'));

-- number_sequences: no policies. Only the numbering functions touch it.

-- ---------- Profiles and roles (accounts are created by the server function) ----------
create policy "profiles: own or management" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_management());
create policy "profiles: edit own name and phone" on public.profiles for update to authenticated
  using (id = auth.uid() or public.has_role('super_admin'))
  with check (id = auth.uid() or public.has_role('super_admin'));
-- Only name and phone can be changed from the portal. Activation and email go through the server function.
revoke update on public.profiles from authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

create policy "roles: own or management" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_management());
-- No insert/update/delete policies: roles change only through the server function.

-- ---------- Academic structure: everyone signed in reads; management edits ----------
do $$
declare t text;
begin
  foreach t in array array['academic_years', 'terms', 'class_levels', 'classes', 'subjects', 'class_level_subjects'] loop
    execute format('create policy "%s: read" on public.%I for select to authenticated using (true)', t, t);
    execute format('create policy "%s: management inserts" on public.%I for insert to authenticated with check (public.is_management())', t, t);
    execute format('create policy "%s: management updates" on public.%I for update to authenticated using (public.is_management()) with check (public.is_management())', t, t);
    execute format('create policy "%s: management deletes" on public.%I for delete to authenticated using (public.is_management())', t, t);
  end loop;
end $$;

-- ---------- Staff ----------
create policy "staff: staff read" on public.staff for select to authenticated using (public.is_staff());
create policy "staff: management inserts" on public.staff for insert to authenticated with check (public.is_management());
create policy "staff: management updates" on public.staff for update to authenticated
  using (public.is_management()) with check (public.is_management());
create policy "staff: super admin deletes" on public.staff for delete to authenticated using (public.has_role('super_admin'));

create policy "assignments: staff read" on public.staff_assignments for select to authenticated using (public.is_staff());
create policy "assignments: management inserts" on public.staff_assignments for insert to authenticated with check (public.is_management());
create policy "assignments: management updates" on public.staff_assignments for update to authenticated
  using (public.is_management()) with check (public.is_management());
create policy "assignments: management deletes" on public.staff_assignments for delete to authenticated using (public.is_management());

-- ---------- Students ----------
-- Full record: management, teachers of the child's class, the child's own guardians.
-- The Accountant uses student_directory (names and classes only).
create policy "students: read own scope" on public.students for select to authenticated
  using (public.can_read_student(id));
create policy "students: management inserts" on public.students for insert to authenticated with check (public.is_management());
create policy "students: management updates" on public.students for update to authenticated
  using (public.is_management()) with check (public.is_management());
create policy "students: super admin deletes" on public.students for delete to authenticated using (public.has_role('super_admin'));

-- ---------- Guardians ----------
create policy "guardians: read own scope" on public.guardians for select to authenticated
  using (
    public.is_management()
    or public.has_role('accountant')
    or id = public.my_guardian_id()
    or exists (select 1 from public.student_guardians sg
               where sg.guardian_id = guardians.id and public.teaches_student(sg.student_id))
  );
create policy "guardians: management inserts" on public.guardians for insert to authenticated with check (public.is_management());
create policy "guardians: management updates" on public.guardians for update to authenticated
  using (public.is_management()) with check (public.is_management());
create policy "guardians: management deletes" on public.guardians for delete to authenticated using (public.is_management());

create policy "student_guardians: read own scope" on public.student_guardians for select to authenticated
  using (
    public.is_management()
    or public.has_role('accountant')
    or public.teaches_student(student_id)
    or guardian_id = public.my_guardian_id()
  );
create policy "student_guardians: management inserts" on public.student_guardians for insert to authenticated with check (public.is_management());
create policy "student_guardians: management updates" on public.student_guardians for update to authenticated
  using (public.is_management()) with check (public.is_management());
create policy "student_guardians: management deletes" on public.student_guardians for delete to authenticated using (public.is_management());

-- ---------- Emergency contacts, medical notes, documents, history ----------
create policy "emergency: read own scope" on public.emergency_contacts for select to authenticated
  using (public.can_read_student(student_id));
create policy "emergency: management inserts" on public.emergency_contacts for insert to authenticated with check (public.is_management());
create policy "emergency: management updates" on public.emergency_contacts for update to authenticated
  using (public.is_management()) with check (public.is_management());
create policy "emergency: management deletes" on public.emergency_contacts for delete to authenticated using (public.is_management());

-- Medical: no Accountant access at all.
create policy "medical: read own scope" on public.student_medical for select to authenticated
  using (public.can_read_student(student_id));
create policy "medical: management inserts" on public.student_medical for insert to authenticated with check (public.is_management());
create policy "medical: management updates" on public.student_medical for update to authenticated
  using (public.is_management()) with check (public.is_management());
create policy "medical: management deletes" on public.student_medical for delete to authenticated using (public.is_management());

create policy "documents: management or own guardian" on public.student_documents for select to authenticated
  using (public.is_management() or public.is_guardian_of(student_id));
create policy "documents: management inserts" on public.student_documents for insert to authenticated with check (public.is_management());
create policy "documents: management deletes" on public.student_documents for delete to authenticated using (public.is_management());

create policy "enrolments: read own scope" on public.enrolments for select to authenticated
  using (public.can_read_student(student_id));
-- Written only by the class-history trigger.

-- ---------- Consents: a permanent history, never edited or deleted ----------
create policy "consents: management or own guardian" on public.consents for select to authenticated
  using (public.is_management() or public.is_guardian_of(student_id));
create policy "consents: management records" on public.consents for insert to authenticated with check (public.is_management());

-- ---------- Audit log: read-only, written by triggers ----------
create policy "audit: management reads" on public.audit_log for select to authenticated using (public.is_management());

-- History tables can never be rewritten from the portal: refuse outright, not just "0 rows".
revoke update, delete on public.consents from authenticated;
revoke insert, update, delete on public.audit_log from authenticated;
revoke insert, update, delete on public.enrolments from authenticated;
revoke insert, update, delete, truncate on public.number_sequences from authenticated;

-- Functions the portal may call
grant execute on function public.my_roles(), public.has_role(public.app_role), public.is_management(),
  public.is_staff(), public.dashboard_summary(), public.import_students(jsonb),
  public.set_current_academic_year(uuid), public.set_current_term(uuid) to authenticated;
grant select on public.student_directory to authenticated;
