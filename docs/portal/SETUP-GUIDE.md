# Divine Favour School Portal: setup guide (Phase 1)

Written for a non-developer. Follow the parts in order. It takes about 1½ hours, most of it waiting for email and DNS checks.

Supabase changes its screens from time to time. If a button has a slightly different name, look for the closest match in the same menu.

**You will need:**
- a computer with a web browser (setup is much easier on a computer than on a phone)
- a password manager, or a safe notebook
- your phone, with **Google Authenticator** or **Microsoft Authenticator** installed from the Play Store
- your Porkbun login (for divinefavourschool.com)
- your GitHub login (for dgagbeko/divinefavourinternationalschool)
- a payment card for Supabase Pro (US$25 a month)

---

## Part A. Create the Supabase project (15 minutes)

1. Go to **supabase.com** and click **Start your project**. Sign up with the email you want to own the account. Use a strong, unique password and turn on two-step login for your Supabase account when it offers.
2. Create an **organization**: name it `Divine Favour International School`, type **Company**, plan **Pro**. Enter the card.
3. Click **New project**:
   - **Name:** `divine-favour-portal`
   - **Database password:** click **Generate a password**, then **copy it into your password manager now**. You need it only for emergencies, but it can't be shown again.
   - **Region:** **West EU (London)** or **West EU (Ireland)**. These are the closest Supabase regions to Ghana.
4. Click **Create new project** and wait about 2 minutes until the dashboard finishes setting up.

## Part B. Build the database (10 minutes)

The database is built by four files in the repository, in the folder `supabase/migrations/`. Run them **in this order**:

1. `20261225000100_core_schema.sql`
2. `20261225000200_functions.sql`
3. `20261225000300_row_level_security.sql`
4. `20261225000400_storage_and_defaults.sql`

For each file:

1. On GitHub, open the file and click the **Raw** button. Select all the text (Ctrl+A) and copy it (Ctrl+C).
2. In Supabase, click **SQL Editor** in the left menu, then **+ New query**.
3. Paste (Ctrl+V) and click **Run** (bottom right).
4. You should see **Success. No rows returned**. If you see red text, stop and send me the message. Don't run the next file.

**Check:** click **Table Editor**. You should see about 21 tables, such as `students`, `guardians` and `staff`. Click `class_levels`: it shows Crèche to JHS 3, with the levels the school doesn't offer yet switched off.

## Part C. Sign-in settings (15 minutes)

In the left menu, click **Authentication**.

1. **Sign In / Providers** (or **Providers › Email**):
   - **Email** is **enabled**.
   - **Allow new users to sign up**: **OFF**. Only the school creates accounts.
   - **Confirm email**: **ON**.
   - **Minimum password length:** `10`. **Password requirements:** letters and digits.
   - If you see **Prevent use of leaked passwords**, turn it **ON**.
   - Click **Save**.
2. **URL Configuration**:
   - **Site URL:** `https://www.divinefavourschool.com/portal/`
   - **Redirect URLs:** add `https://www.divinefavourschool.com/portal/` and `https://divinefavourschool.com/portal/`
   - Click **Save**.
3. **Multi-Factor** (or **MFA**): make sure **TOTP (Authenticator app)** is **enabled**. It usually is by default.

## Part D. Email that actually reaches parents (30 minutes, mostly waiting)

Supabase's built-in email sends only 2 emails an hour, and only to members of your Supabase team. **Parents and teachers would never get their invitations.** Connect a free email service:

1. Go to **resend.com** and sign up. The free plan is 3,000 emails a month, with at most 100 a day.
2. In Resend, click **Domains › Add domain** and enter `divinefavourschool.com`. Resend shows 3 or 4 DNS records (types **TXT** and **MX**).
3. In **Porkbun**, open **Domain Management › DNS** for divinefavourschool.com. Add each record exactly as Resend shows it:
   - Copy the **Type**, **Host** and **Answer/Value**.
   - **Do not touch the GitHub records** you added earlier (the CNAME `www` and the four A records).
   - **Do not touch the existing MX/TXT forwarding records.** If Resend asks for an MX on a sub-host like `send`, that is separate and safe.
4. Back in Resend, click **Verify**. It can take from a few minutes to a few hours.
5. In Resend, click **API Keys › Create API key** (permission: **Sending access**). Copy the key.
6. In Supabase, click **Authentication › Emails › SMTP Settings** and turn on **Enable custom SMTP**:
   - **Sender email:** `portal@divinefavourschool.com`
   - **Sender name:** `Divine Favour School`
   - **Host:** `smtp.resend.com` · **Port:** `465`
   - **Username:** `resend` · **Password:** the API key from step 5
   - Click **Save**.
7. In **Authentication › Rate Limits**, set **Emails sent per hour** to `100`.
8. In **Authentication › Emails › Templates**, open **Invite user** and replace the subject and message with:
   - **Subject:** `Your Divine Favour School portal invitation`
   - **Message:**
     ```html
     <p>Hello,</p>
     <p>Divine Favour International School has created a portal account for you.</p>
     <p><a href="{{ .ConfirmationURL }}">Accept the invitation and choose your password</a></p>
     <p>The link works once. If it has expired, ask the school office to send a new one.</p>
     <p>Divine Favour International School, Low-Cost, Jasikan · 024 967 0807</p>
     ```
   Then open **Reset password** and use:
   - **Subject:** `Reset your Divine Favour School portal password`
   - **Message:** the same layout, with the link text `Choose a new password`, and add: "If you didn't ask for this, you can ignore this email."

## Part E. The accounts server function (10 minutes)

This function is the only thing allowed to create accounts and change roles. It holds the secret key on Supabase's servers, never in the website.

1. In Supabase, click **Edge Functions › Deploy a new function › Via Editor**.
2. **Name it exactly** `admin-users`.
3. On GitHub, open `supabase/functions/admin-users/index.ts`, click **Raw**, copy everything, and paste it over the example code in the editor.
4. Click **Deploy function**.
5. Click **Edge Functions › Secrets** (or **Manage secrets**) and add:
   - `PORTAL_URL` = `https://www.divinefavourschool.com/portal/`
   - `ALLOWED_ORIGINS` = `https://www.divinefavourschool.com,https://divinefavourschool.com`

   You don't need to add any keys. Supabase gives the function its own keys automatically.
6. Leave **Verify JWT** (or **Enforce JWT verification**) **ON**.

## Part F. Make yourself the first Super Admin (10 minutes)

1. In Supabase, click **Authentication › Users › Add user › Send invitation** and enter **your own email**.
2. In the repository, open `supabase/bootstrap_first_super_admin.sql`. Copy it into a **new SQL Editor query**, replace `YOUR-EMAIL@EXAMPLE.COM` (in 2 places) and `YOUR FULL NAME`, then click **Run**. The last result shows one row with your name and `super_admin`.
3. **Don't open the invitation email yet.** First do Part G, so the link has somewhere to go.

## Part G. Connect the website's portal to the database (5 minutes)

1. In Supabase, click **Project Settings › API** (it may be called **API Keys** or **Data API**). Copy:
   - the **Project URL**, which looks like `https://abcdefgh.supabase.co`
   - the **anon public** key. If you only see a **publishable** key (`sb_publishable_…`), copy that instead.

   **Never copy the `service_role` or `secret` key anywhere.**
2. On GitHub, open `portal/config.js` on the `portal-phase-1` branch, then click the pencil (✏️ **Edit**). Replace `https://YOUR-PROJECT-REF.supabase.co` and `YOUR-ANON-PUBLIC-KEY` with what you copied. Click **Commit changes**.
3. Open a pull request from `portal-phase-1` into `main` and **Merge** it. GitHub Pages publishes it within about 2 minutes.

## Part H. First sign-in (10 minutes)

1. Open the invitation email and click **Accept the invitation**. The portal opens: choose a password (at least 10 characters, with letters and numbers).
2. The portal asks you to **set up two-step login**. Open Google Authenticator, tap **+ › Scan a QR code**, scan the code, and type the 6 digits.
3. You land on the dashboard.
4. In the authenticator app's settings, turn on **backup** or **transfer**, so a lost phone doesn't lock you out. If it does, another Super Admin can reset your two-step login.

**Then, in the portal:**
- **School settings:** check the details, and set the admission number format (for example `DFIS/{YYYY}/{SEQ:4}`).
- **Classes & terms:** set the **real term dates**. The starting dates are placeholders. Also check the subjects.
- **Portal accounts › Invite:** invite Elijah as a second **Super Admin**, so the school is never locked out.
- **Staff:** add staff, assign classes, then **Give portal access**.
- **Import students:** download the template, fill it in Excel or Google Sheets, save as CSV, and import.
- On each pupil's **Family** tab, link guardians. On the guardian's page, **Invite to the parent portal** (this needs their email).
- On each pupil's **Consent** tab, record the consent from the signed admission form.

## Part I. Backups, and how to restore one

**What's automatic:** Supabase Pro makes a **daily backup of the database, kept for 7 days**.

**Photos and documents are not in that backup.** They live in Supabase Storage, which is stored separately with its own redundancy. Phase 5 will add an export for files.

**Your own monthly copy (recommended):** on the 1st of each month:
1. Go to **Database › Backups**.
2. If a **Download** button is offered, download the newest backup and keep it in a private Google Drive folder that only the proprietors can open. It contains children's data, so never email it or put it on GitHub.

**To restore after a mistake** (for example, many records deleted by accident):
1. Tell all staff to stop using the portal.
2. In Supabase, go to **Database › Backups**, choose the day **before** the mistake, and click **Restore**. Confirm.
3. The portal is unavailable for a few minutes. Everything since that backup is lost, so note what needs re-entering.
4. Sign in and check a few records, then tell staff they can continue.

**Practise once before go-live:** create a free second project called `df-restore-test`, run the four migrations, add a few fictional records, and use **Restore** on it. That way you know the steps before you ever need them on the real project.

## Part J. Data protection (Ghana Data Protection Act, 2012, Act 843)

- **Register the school** with the Data Protection Commission (dataprotection.org.gh) before go-live. Every organisation that holds personal data must register; it costs **GH¢156 for small organisations** and is renewed every two years.
- Have the **privacy notice** (`docs/portal/PRIVACY-NOTICE-DRAFT.md`) reviewed by a lawyer or the DPC, then publish it on the website and give a copy to parents.
- Add **consent boxes** to the paper admission form (keeping records, photos inside the school, photos online, emergency medical care), and record each answer in the portal's **Consent** tab.
- **Never** put real pupils' details in the repository, in test projects or in screenshots shared outside the school.

## If something goes wrong

| What you see | What to do |
|---|---|
| "Portal not set up yet" | `portal/config.js` still has the placeholders. Redo Part G, step 2. |
| Invitation or reset emails don't arrive | Check Part D: is the Resend domain **Verified**? Is custom SMTP saved? Ask the person to check their spam folder. |
| "Email link is invalid or has expired" | Links work once and expire. In **Portal accounts**, click **Resend invite** or **Send reset link**. |
| A teacher sees no pupils | In **Staff › (teacher) › Assign class**, assign them to their class for the **current** year. |
| A parent sees no children | On the pupil's **Family** tab, link that guardian. Then on the guardian page, make sure **Portal access** shows. |
| "Something went wrong on the server" in Portal accounts | In Supabase, open **Edge Functions › admin-users › Logs** and send me the latest red line. |
| A Super Admin lost their phone | Another Super Admin goes to **Portal accounts › Reset 2-step** for that person. |
