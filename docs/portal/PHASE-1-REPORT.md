# Phase 1 report: database, sign-in, roles, settings, students, guardians, staff, classes, CSV import

Date: 24/12/2026. Branch: `portal-phase-1`.

## What was built

- **Database** (4 migration files in `supabase/migrations/`): 21 tables, with Row Level Security switched on for every one. Classes, class levels, subjects, terms and number formats are all editable data. The starting data covers Crèche to Primary 1 switched on, and Primary 2 to JHS 3 ready but switched off.
- **Permissions in the database**:
  - Super Admin and Accountant powers only work after two-step login.
  - Teachers see only pupils in their assigned classes.
  - Parents see only their own children.
  - The Accountant sees pupils' names and classes only, with no medical notes.
  - Medical notes are in their own locked-down table.
- **Audit log**: written automatically for every change to pupils, guardians, medical notes, consent, staff, assignments, roles, accounts, classes and settings. It can't be edited or deleted from the portal.
- **Automatic numbers**: admission numbers (for example `DFIS/2026/0001`) and staff numbers, in formats set in Settings.
- **Class history**: kept automatically whenever a pupil changes class.
- **Consent**: kept as a permanent history, with photo consent separate.
- **Private storage**: pupil photos and documents are opened through 2–10 minute links. Photos are shrunk on the phone before upload, to save data.
- **Server function** `admin-users`: invites people, changes roles, deactivates accounts, resends invites and password resets, and resets lost authenticators. It is the only place with the secret key.
- **Portal** (`/portal/`): sign-in, forgotten password, choosing a password from an invitation, two-step login set-up and codes, dashboards for each role, Students, Parents & guardians, Staff, Classes & terms, School settings, Portal accounts, Import students (CSV), Audit log and My account.
  - It is designed for phones first, with DD/MM/YYYY dates.
  - It signs people out automatically after inactivity (30 minutes, adjustable).
  - It shows a clear offline warning.
  - It is hidden from search engines.
  - It refuses to run inside another website.
- **Public website**: a "Portal" link in the header, the mobile menu and the footer of every page, and `robots.txt` blocks `/portal/`.

## How it was tested

- A local copy of PostgreSQL 16 ran the real migrations, using fictional demo data only (`supabase/tests/demo_data.sql`).
- The **real** PostgREST data engine (the one Supabase uses) and the **real** server function in Deno, Supabase's runtime, ran against it.
- A small local stand-in played the part of Supabase's login service. It is in `supabase/tests/local-stack/`, so the tests can be rerun for later phases.

### Database permission tests: 61 of 61 passed

Each check signs in as a role, exactly as Supabase does, and tries to read or change records, including another family's child and another class.

| Result | Who | Tried to | Outcome |
|---|---|---|---|
| PASS | Parent One | sees only own children | ['Akosua (KG 1)', 'Kofi (P1)'] |
| PASS | Parent One | opens another family's child (Esi) by id | 0 |
| PASS | Parent One | reads Esi's medical notes | 0 |
| PASS | Parent One | reads own child's medical notes | 1 |
| PASS | Parent One | reads Esi's emergency contacts | 0 |
| PASS | Parent One | lists guardians (only self) | 1 |
| PASS | Parent One | directory shows only own children | 2 |
| PASS | Parent One | edits own child's record | 0 |
| PASS | Parent One | adds a student | DENIED |
| PASS | Parent One | makes self Super Admin | DENIED |
| PASS | Parent One | re-activates or changes another profile | 0 |
| PASS | Parent One | changes own is_active flag | DENIED |
| PASS | Parent One | reads staff list | 0 |
| PASS | Parent One | reads audit log | 0 |
| PASS | Parent One | opens Esi's photo file | 0 |
| PASS | Parent One | opens own child's photo file | 1 |
| PASS | Parent One | opens Esi's birth certificate file | 0 |
| PASS | Parent Two | sees only own child | ['Esi (KG 1)'] |
| PASS | Deactivated parent | sees nothing after deactivation | 0 |
| PASS | Teacher (KG 1) | sees only KG 1 pupils | ['Akosua (KG 1)', 'Esi (KG 1)'] |
| PASS | Teacher (KG 1) | opens Kofi (P1) by id | 0 |
| PASS | Teacher (KG 1) | reads KG 1 medical notes | 2 |
| PASS | Teacher (KG 1) | reads guardians of own class only | 3 |
| PASS | Teacher (KG 1) | edits a pupil's record | 0 |
| PASS | Teacher (KG 1) | edits medical notes | 0 |
| PASS | Teacher (KG 1) | reads documents (birth certificates) | 0 |
| PASS | Teacher (KG 1) | reads audit log | 0 |
| PASS | Teacher (KG 1) | imports students from CSV | DENIED |
| PASS | Teacher (KG 1) | gives self Head Teacher role | DENIED |
| PASS | Teacher (P1 Maths) | sees only P1 pupils | ['Kofi (P1)'] |
| PASS | Teacher (no class) | sees no pupils | 0 |
| PASS | Accountant | without 2-step login: sees nothing | 0 |
| PASS | Accountant | without 2-step login: guardians | 0 |
| PASS | Accountant (2-step) | full student records | 0 |
| PASS | Accountant (2-step) | names and classes (directory) | 4 |
| PASS | Accountant (2-step) | medical notes | 0 |
| PASS | Accountant (2-step) | guardian contacts (for fees) | 4 |
| PASS | Accountant (2-step) | edits a pupil's record | 0 |
| PASS | Accountant (2-step) | changes school settings | 0 |
| PASS | Head Teacher | sees all pupils | ['Akosua (KG 1)', 'Esi (KG 1)', 'Kofi (P1)', 'Yaw (N1)'] |
| PASS | Head Teacher | reads all medical notes | 2 |
| PASS | Head Teacher | edits a pupil's record | 1 |
| PASS | Head Teacher | adds a pupil: admission number filled in | DFIS/2026/0005 |
| PASS | Head Teacher | edit is written to the audit log | 1 |
| PASS | Head Teacher | changes school settings (Super Admin only) | 0 |
| PASS | Head Teacher | grants a role (server function only) | DENIED |
| PASS | Head Teacher | edits a recorded consent | DENIED |
| PASS | Head Teacher | deletes a recorded consent | DENIED |
| PASS | Head Teacher | rewrites the audit log | DENIED |
| PASS | Head Teacher | moves Akosua to KG 2: class history kept | 2 |
| PASS | Head Teacher | CSV import: 2 good rows | (2, 1) |
| PASS | Head Teacher | CSV import with one bad row: nothing saved | DENIED |
| PASS | Super Admin | without 2-step login: sees no pupils | 0 |
| PASS | Super Admin | without 2-step login: changes settings | 0 |
| PASS | Super Admin (2-step) | sees all pupils | 4 |
| PASS | Super Admin (2-step) | changes school settings | 1 |
| PASS | Super Admin (2-step) | reads audit log | True |
| PASS | Super Admin (2-step) | grants roles directly in the database | DENIED |
| PASS | Signed-out visitor | reads students | DENIED |
| PASS | Signed-out visitor | reads the directory | DENIED |
| PASS | Signed-out visitor | reads school settings | DENIED |

### Browser tests (phone-sized screen): 37 of 37 passed

- PASS Wrong password shows a plain-English error
- PASS Head Teacher: dashboard loads with counts
- PASS Head Teacher: sees all 4 pupils
- PASS Head Teacher: pupil record shows family and medical notes
- PASS Head Teacher: consent and class history tabs work
- PASS Add pupil: missing fields are flagged
- PASS Add pupil: impossible date 31/02/2021 is rejected
- PASS Add pupil: saved with automatic admission number
- PASS Link a new guardian to the pupil
- PASS Moving class asks for confirmation, then saves
- PASS CSV import: unknown class 'Primary 9' is caught before import
- PASS CSV import: 2 pupils imported
- PASS Classes & terms: years, terms and subjects load
- PASS Audit log records the Head Teacher's changes, with name
- PASS Head Teacher cannot open School settings
- PASS Teacher: dashboard shows My classes (KG 1)
- PASS Teacher: student list shows only KG 1 pupils
- PASS Teacher: typing a P1 pupil's address shows 'Record not available'
- PASS Teacher: menu has no Staff, Settings, Accounts or Import
- PASS Parent: sees exactly own two children
- PASS Parent: cannot see Edit buttons
- PASS Parent: another family's child shows 'Record not available'
- PASS Parent: guardian directory is empty apart from self
- PASS Deactivated account gets no access
- PASS Accountant: forced to set up two-step login first
- PASS Accountant: correct code unlocks the dashboard
- PASS Accountant: student list is names and classes only
- PASS Super Admin: two-step code required, then dashboard
- PASS Super Admin: Portal accounts list loads through the server function
- PASS Super Admin: invite a staff member (email sent, account linked)
- PASS New account shows as Invited with Teacher role
- PASS Super Admin: deactivate an account
- PASS Settings: out-of-range timeout is refused
- PASS Settings: Super Admin saves school settings
- PASS Automatic sign-out after 30 minutes without activity
- PASS Deactivated Parent Two can no longer sign in
- PASS Forgot password sends a reset email

### Bugs the tests caught and I fixed

1. Picking a CSV file before the class list had loaded skipped the class check. Rows are now rechecked when the classes arrive, and Import stays disabled until then.
2. The class-name check ignored digits, so "KG 1" and "KG 2" looked the same. The browser and the database now compare names the same way (so "N1", "Nursery 1" and "nursery1" all match).
3. The Portal accounts list failed on the server because the roles table links to accounts twice ("whose role" and "granted by"). The query now names the right link.
4. Two-step QR codes could fail to display if the image contained certain characters. The image is now escaped properly.
5. History tables (consent, audit log, class history) now refuse edits outright instead of silently changing nothing.

## What is unfinished or untested (honest list)

- **Not yet run on a real Supabase project.** Everything ran locally with the real database rules, the real PostgREST and the real server function. The login service was a stand-in. The first live deployment (setup guide, Parts A–H) is the real test of:
  - invitation and reset emails (which need Resend set up)
  - real authenticator codes
  - the dashboard steps for deploying the server function
- **Photo and document uploads were not tested end to end.** File storage isn't part of the local stand-in. The storage permission rules themselves *were* tested in the database checks (a parent can't open another child's photo or birth certificate), but the upload button has only been checked for code errors.
- **Inactivity sign-out** was tested by setting the last-activity time back 31 minutes, not by waiting.
- **Starting data to check:** term dates, admission number format, and the learning areas for each level. These are placeholders until you or the Head Teacher confirm them. Learning areas will be checked against NaCCA before Phase 4.
- **Saving without internet ("not yet saved" queue):** planned for Phase 2, with attendance and scores. In Phase 1, forms show a clear "No internet connection… Nothing has been saved yet" message and keep what was typed.
- **Exports of photos and documents for backups:** planned for Phase 5. Database backups are automatic on Supabase Pro.
- **Not in Phase 1** (by design): admissions, attendance, pick-up log, daily notes (Phase 2); fees (Phase 3); assessment and report cards (Phase 4); parent communication, timetable and reports (Phase 5).
