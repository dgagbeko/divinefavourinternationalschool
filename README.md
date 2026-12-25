# Divine Favour International School website

The website for Divine Favour International School, Low-Cost, Jasikan, Oti Region, Ghana.
Live at **https://www.divinefavourschool.com**.

It is a plain HTML and CSS site with no build step, hosted free on GitHub Pages from the `main` branch.

## Pages

| File | Page |
|---|---|
| `index.html` | Home |
| `about.html` | About us: story, mission and vision, core values, founders |
| `admissions.html` | Why choose us, classes, a day at school, Now enrolling and the Apply now form |
| `gallery.html` | Photos |
| `fees.html` | Pay school fees (Mobile Money) and Sponsorships |
| `contact.html` | Contact details |
| `404.html` | Shown when a page is not found |

The header, footer and Get in touch box are repeated in each page, so change them in every file.

## Common edits

- **Class ages:** the orange labels in the "Our classes" section of `admissions.html` (currently placeholders).
- **Photos:** `assets/img/`. Blurred page backgrounds are in `assets/img/bg/`.
- **Admission form:** replace `assets/docs/divine-favour-admission-form.pdf`, keeping the same file name.
- **Colours and fonts:** the variables at the top of `styles.css`.

## Domain

`CNAME` tells GitHub Pages to serve the site at www.divinefavourschool.com. Don't delete it.

## School portal (`/portal/`)

A private school management system for staff and parents, at `/portal/`. It is built on Supabase (database, sign-in, private files and one server function) and hidden from search engines.

| Folder | What's in it |
|---|---|
| `portal/` | The portal's pages and code. Plain HTML, CSS and JavaScript, no build step. `portal/config.js` holds the Supabase address and **public** key. |
| `supabase/migrations/` | The database, in order. Run them in the Supabase SQL Editor. |
| `supabase/functions/admin-users/` | The only code allowed to create accounts and change roles. It runs on Supabase. |
| `supabase/bootstrap_first_super_admin.sql` | Run once to make the first Super Admin. |
| `supabase/tests/` | Permission tests and a local test stack. Fictional data only. |
| `docs/portal/` | Setup guide, Phase reports and the draft privacy notice. |

**Never** put real pupils' data, the database password, or the `service_role` / secret key in this repository.

Start with `docs/portal/SETUP-GUIDE.md`.
