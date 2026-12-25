#!/usr/bin/env python3
"""Permission tests for the Divine Favour portal database.

Signs in (by setting the same JWT claims Supabase sets) as each role and tries
to read and change records, including other children's and other classes'.
Every check runs in its own transaction and is rolled back.

Usage: python3 rls_tests.py "postgresql://postgres@/sms?host=/tmp"
"""
import json
import sys

import psycopg

DSN = sys.argv[1] if len(sys.argv) > 1 else "postgresql://postgres@/sms?host=/tmp"

U = {
    "Super Admin": "00000000-0000-0000-0000-0000000000a1",
    "Head Teacher": "00000000-0000-0000-0000-0000000000a2",
    "Accountant": "00000000-0000-0000-0000-0000000000a3",
    "Teacher (KG 1)": "00000000-0000-0000-0000-0000000000b1",
    "Teacher (P1 Maths)": "00000000-0000-0000-0000-0000000000b2",
    "Teacher (no class)": "00000000-0000-0000-0000-0000000000b3",
    "Parent One": "00000000-0000-0000-0000-0000000000c1",
    "Parent Two": "00000000-0000-0000-0000-0000000000c2",
    "Deactivated parent": "00000000-0000-0000-0000-0000000000c3",
}
A, B, C, D = ("00000000-0000-0000-0000-0000000005a0", "00000000-0000-0000-0000-0000000005b0",
              "00000000-0000-0000-0000-0000000005c0", "00000000-0000-0000-0000-0000000005d0")
NAMES = {A: "Akosua (KG 1)", B: "Kofi (P1)", C: "Esi (KG 1)", D: "Yaw (N1)"}

results = []


def run(who, aal, fn):
    """Run fn(cur) as `who` inside a transaction that is rolled back."""
    with psycopg.connect(DSN, autocommit=False) as conn:
        cur = conn.cursor()
        if who == "Signed-out visitor":
            cur.execute("set local role anon")
            cur.execute("select set_config('request.jwt.claims', '{}', true)")
        else:
            claims = {"sub": U[who], "role": "authenticated", "aal": aal}
            cur.execute("set local role authenticated")
            cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
        try:
            return fn(cur)
        except psycopg.Error as e:
            return "DENIED: " + (e.diag.message_primary or str(e)).split("\n")[0]
        finally:
            conn.rollback()


def check(who, what, fn, expected, aal="aal1"):
    got = run(who, aal, fn)
    ok = (got == expected) or (expected == "DENIED" and isinstance(got, str) and got.startswith("DENIED"))
    label = who + (" (2-step)" if aal == "aal2" else "")
    results.append((ok, label, what, expected, got))


def names(cur, sql, args=()):
    cur.execute(sql, args)
    return sorted(NAMES.get(str(r[0]), str(r[0])) for r in cur.fetchall())


def count(cur, sql, args=()):
    cur.execute(sql, args)
    return cur.fetchone()[0]


def affected(cur, sql, args=()):
    cur.execute(sql, args)
    return cur.rowcount


ALL4 = sorted(NAMES.values())

# ---------------- Parents ----------------
check("Parent One", "sees only own children", lambda c: names(c, "select id from students"), [NAMES[A], NAMES[B]])
check("Parent One", "opens another family's child (Esi) by id", lambda c: count(c, "select count(*) from students where id=%s", (C,)), 0)
check("Parent One", "reads Esi's medical notes", lambda c: count(c, "select count(*) from student_medical where student_id=%s", (C,)), 0)
check("Parent One", "reads own child's medical notes", lambda c: count(c, "select count(*) from student_medical where student_id=%s", (A,)), 1)
check("Parent One", "reads Esi's emergency contacts", lambda c: count(c, "select count(*) from emergency_contacts where student_id=%s", (C,)), 0)
check("Parent One", "lists guardians (only self)", lambda c: count(c, "select count(*) from guardians"), 1)
check("Parent One", "directory shows only own children", lambda c: count(c, "select count(*) from student_directory"), 2)
check("Parent One", "edits own child's record", lambda c: affected(c, "update students set last_name='Hacked' where id=%s", (A,)), 0)
check("Parent One", "adds a student", lambda c: affected(c, "insert into students(first_name,last_name) values('X','Y')"), "DENIED")
check("Parent One", "makes self Super Admin", lambda c: affected(c, "insert into user_roles(user_id, role) values(%s,'super_admin')", (U["Parent One"],)), "DENIED")
check("Parent One", "re-activates or changes another profile", lambda c: affected(c, "update profiles set full_name='X' where id=%s", (U["Parent Two"],)), 0)
check("Parent One", "changes own is_active flag", lambda c: affected(c, "update profiles set is_active=true where id=%s", (U["Parent One"],)), "DENIED")
check("Parent One", "reads staff list", lambda c: count(c, "select count(*) from staff"), 0)
check("Parent One", "reads audit log", lambda c: count(c, "select count(*) from audit_log"), 0)
check("Parent One", "opens Esi's photo file", lambda c: count(c, "select count(*) from storage.objects where bucket_id='student-photos' and name like %s", (C + "/%",)), 0)
check("Parent One", "opens own child's photo file", lambda c: count(c, "select count(*) from storage.objects where bucket_id='student-photos' and name like %s", (A + "/%",)), 1)
check("Parent One", "opens Esi's birth certificate file", lambda c: count(c, "select count(*) from storage.objects where bucket_id='student-documents' and name like %s", (C + "/%",)), 0)
check("Parent Two", "sees only own child", lambda c: names(c, "select id from students"), [NAMES[C]])
check("Deactivated parent", "sees nothing after deactivation", lambda c: count(c, "select count(*) from students"), 0)

# ---------------- Teachers ----------------
check("Teacher (KG 1)", "sees only KG 1 pupils", lambda c: names(c, "select id from students"), [NAMES[A], NAMES[C]])
check("Teacher (KG 1)", "opens Kofi (P1) by id", lambda c: count(c, "select count(*) from students where id=%s", (B,)), 0)
check("Teacher (KG 1)", "reads KG 1 medical notes", lambda c: count(c, "select count(*) from student_medical"), 2)
check("Teacher (KG 1)", "reads guardians of own class only", lambda c: count(c, "select count(*) from guardians"), 3)
check("Teacher (KG 1)", "edits a pupil's record", lambda c: affected(c, "update students set last_name='X' where id=%s", (A,)), 0)
check("Teacher (KG 1)", "edits medical notes", lambda c: affected(c, "update student_medical set allergies='X' where student_id=%s", (A,)), 0)
check("Teacher (KG 1)", "reads documents (birth certificates)", lambda c: count(c, "select count(*) from student_documents"), 0)
check("Teacher (KG 1)", "reads audit log", lambda c: count(c, "select count(*) from audit_log"), 0)
check("Teacher (KG 1)", "imports students from CSV", lambda c: c.execute("select import_students('[]'::jsonb)") and "ran", "DENIED")
check("Teacher (KG 1)", "gives self Head Teacher role", lambda c: affected(c, "insert into user_roles values(%s,'head_teacher')", (U["Teacher (KG 1)"],)), "DENIED")
check("Teacher (P1 Maths)", "sees only P1 pupils", lambda c: names(c, "select id from students"), [NAMES[B]])
check("Teacher (no class)", "sees no pupils", lambda c: count(c, "select count(*) from students"), 0)

# ---------------- Accountant ----------------
check("Accountant", "without 2-step login: sees nothing", lambda c: count(c, "select count(*) from student_directory"), 0)
check("Accountant", "without 2-step login: guardians", lambda c: count(c, "select count(*) from guardians"), 0)
check("Accountant", "full student records", lambda c: count(c, "select count(*) from students"), 0, aal="aal2")
check("Accountant", "names and classes (directory)", lambda c: count(c, "select count(*) from student_directory"), 4, aal="aal2")
check("Accountant", "medical notes", lambda c: count(c, "select count(*) from student_medical"), 0, aal="aal2")
check("Accountant", "guardian contacts (for fees)", lambda c: count(c, "select count(*) from guardians"), 4, aal="aal2")
check("Accountant", "edits a pupil's record", lambda c: affected(c, "update students set last_name='X'"), 0, aal="aal2")
check("Accountant", "changes school settings", lambda c: affected(c, "update school_settings set phone='0'"), 0, aal="aal2")

# ---------------- Head Teacher ----------------
check("Head Teacher", "sees all pupils", lambda c: names(c, "select id from students"), ALL4)
check("Head Teacher", "reads all medical notes", lambda c: count(c, "select count(*) from student_medical"), 2)
check("Head Teacher", "edits a pupil's record", lambda c: affected(c, "update students set preferred_name='Kosi' where id=%s", (A,)), 1)
check("Head Teacher", "adds a pupil: admission number filled in",
      lambda c: (c.execute("insert into students(first_name,last_name,admission_date) values('New','Pupil','2026-12-24') returning admission_number"), c.fetchone()[0])[1],
      "DFIS/2026/0005")
check("Head Teacher", "edit is written to the audit log",
      lambda c: (c.execute("update students set preferred_name='Kosi' where id=%s", (A,)),
                 count(c, "select count(*) from audit_log where table_name='students' and action='UPDATE' and record_id=%s and user_id=%s", (A, U["Head Teacher"])))[1], 1)
check("Head Teacher", "changes school settings (Super Admin only)", lambda c: affected(c, "update school_settings set phone='0'"), 0)
check("Head Teacher", "grants a role (server function only)", lambda c: affected(c, "insert into user_roles values(%s,'super_admin')", (U["Head Teacher"],)), "DENIED")
check("Head Teacher", "edits a recorded consent", lambda c: affected(c, "update consents set granted=false"), "DENIED")
check("Head Teacher", "deletes a recorded consent", lambda c: affected(c, "delete from consents"), "DENIED")
check("Head Teacher", "rewrites the audit log", lambda c: affected(c, "delete from audit_log"), "DENIED")
check("Head Teacher", "moves Akosua to KG 2: class history kept",
      lambda c: (c.execute("update students set current_class_id=(select id from classes where name='KG 2') where id=%s", (A,)),
                 count(c, "select count(*) from enrolments where student_id=%s", (A,)))[1], 2)
check("Head Teacher", "CSV import: 2 good rows",
      lambda c: (c.execute("""select import_students('[{"first_name":"Ama","last_name":"Demo-Import","class":"KG 2","gender":"F","guardian_name":"Demo Guardian","guardian_phone":"050 111 2222"},
                                                     {"first_name":"Kwame","last_name":"Demo-Import","class":"N1","gender":"M","guardian_name":"Demo Guardian","guardian_phone":"0501112222"}]'::jsonb)"""),
                 c.fetchone()[0]["created"],
                 count(c, "select count(*) from guardians where full_name='Demo Guardian'"))[1:], (2, 1))
check("Head Teacher", "CSV import with one bad row: nothing saved",
      lambda c: c.execute("""select import_students('[{"first_name":"Ok","last_name":"Row","class":"KG 1"},{"first_name":"Bad","last_name":"Row","class":"Primary 9"}]'::jsonb)""") and "saved", "DENIED")

# ---------------- Super Admin ----------------
check("Super Admin", "without 2-step login: sees no pupils", lambda c: count(c, "select count(*) from students"), 0)
check("Super Admin", "without 2-step login: changes settings", lambda c: affected(c, "update school_settings set phone='0'"), 0)
check("Super Admin", "sees all pupils", lambda c: count(c, "select count(*) from students"), 4, aal="aal2")
check("Super Admin", "changes school settings", lambda c: affected(c, "update school_settings set phone='024 967 0807'"), 1, aal="aal2")
check("Super Admin", "reads audit log", lambda c: count(c, "select count(*) from audit_log") > 0, True, aal="aal2")
check("Super Admin", "grants roles directly in the database", lambda c: affected(c, "insert into user_roles values(%s,'teacher')", (U["Super Admin"],)), "DENIED", aal="aal2")

# ---------------- Signed out ----------------
check("Signed-out visitor", "reads students", lambda c: count(c, "select count(*) from students"), "DENIED")
check("Signed-out visitor", "reads the directory", lambda c: count(c, "select count(*) from student_directory"), "DENIED")
check("Signed-out visitor", "reads school settings", lambda c: count(c, "select count(*) from school_settings"), "DENIED")

# ---------------- Report ----------------
passed = sum(1 for r in results if r[0])
w = max(len(r[1]) for r in results)
for ok, who, what, exp, got in results:
    shown = got if not (isinstance(got, str) and got.startswith("DENIED")) else "DENIED"
    print(f"{'PASS' if ok else 'FAIL'}  {who:<{w}}  {what}  ->  {shown}" + ("" if ok else f"   (expected {exp})"))
print(f"\n{passed} of {len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
