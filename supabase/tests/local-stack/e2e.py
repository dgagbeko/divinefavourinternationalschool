"""Browser tests of the portal against the local stack (real database rules, real server function)."""
import json, os, re, sys, time, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:9000/portal/"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots")
os.makedirs(OUT, exist_ok=True)
PW = "Demo-pass-2026"
results = []
console_errors = []


def ok(name, cond, detail=""):
    results.append((bool(cond), name, detail))
    print(("PASS " if cond else "FAIL ") + name + (f"  ({detail})" if detail and not cond else ""), flush=True)


def new_page(browser, phone=True):
    ctx = browser.new_context(viewport={"width": 390, "height": 844} if phone else {"width": 1280, "height": 860},
                              device_scale_factor=1)
    page = ctx.new_page()
    page.on("console", lambda m: m.type == "error" and console_errors.append(m.text))
    page.on("pageerror", lambda e: console_errors.append("PAGEERROR " + str(e)))
    return ctx, page


def login(page, email, pw=PW):
    page.goto(BASE)
    page.get_by_label("Email address").fill(email)
    page.get_by_label("Password").fill(pw)
    page.get_by_role("button", name="Sign in").click()


def shot(page, name, full=True):
    page.wait_for_timeout(300)
    page.screenshot(path=f"{OUT}/{name}.png", full_page=full)


with sync_playwright() as p:
    b = p.chromium.launch()

    # ---------- Sign-in page ----------
    ctx, page = new_page(b)
    page.goto(BASE)
    expect(page.get_by_role("heading", name="School portal")).to_be_visible()
    shot(page, "01-login-phone")
    login(page, "head@demo.test", "wrong-password-1")
    expect(page.get_by_role("alert")).to_contain_text("don't match")
    ok("Wrong password shows a plain-English error", True)
    ctx.close()

    # ---------- Head Teacher ----------
    ctx, page = new_page(b)
    login(page, "head@demo.test")
    expect(page.get_by_text("Pupils enrolled")).to_be_visible(timeout=10000)
    ok("Head Teacher: dashboard loads with counts", page.locator(".stat .num").first.inner_text() == "4")
    shot(page, "02-head-dashboard-phone")
    page.goto(BASE + "#/students")
    expect(page.get_by_text("4 pupils")).to_be_visible()
    ok("Head Teacher: sees all 4 pupils", True)
    shot(page, "03-students-list-phone")
    page.get_by_role("link", name=re.compile("Akosua")).click()
    expect(page.get_by_role("heading", name="Akosua Demo-Mensah")).to_be_visible()
    page.get_by_role("tab", name="Family").click()
    expect(page.get_by_text("Demo Parent One")).to_be_visible()
    page.get_by_role("tab", name="Medical").click()
    expect(page.get_by_text("Groundnuts")).to_be_visible()
    ok("Head Teacher: pupil record shows family and medical notes", True)
    shot(page, "04-student-medical-phone")
    page.get_by_role("tab", name="Consent").click()
    expect(page.get_by_text("Keep and use the child's records")).to_be_visible()
    page.get_by_role("tab", name="Class history").click()
    expect(page.get_by_role("cell", name="KG 1").first).to_be_visible()
    ok("Head Teacher: consent and class history tabs work", True)

    # add a pupil: validation then success
    page.goto(BASE + "#/students/new")
    page.get_by_role("button", name="Save pupil").click()
    expect(page.get_by_text("Please fix the highlighted fields.")).to_be_visible()
    ok("Add pupil: missing fields are flagged", page.get_by_text("Enter the first name.").is_visible())
    page.get_by_label("First name").fill("Abena")
    page.get_by_label("Last name (surname)").fill("Demo-Boateng")
    page.get_by_label("Date of birth").fill("31/02/2021")
    page.get_by_label("Class").select_option(label="Nursery 2")
    page.get_by_role("button", name="Save pupil").click()
    ok("Add pupil: impossible date 31/02/2021 is rejected", page.get_by_text("Use DD/MM/YYYY").first.is_visible())
    page.get_by_label("Date of birth").fill("05/08/2022")
    page.get_by_role("button", name="Save pupil").click()
    expect(page.get_by_role("heading", name="Abena Demo-Boateng")).to_be_visible(timeout=10000)
    toast = page.locator(".toast").inner_text()
    ok("Add pupil: saved with automatic admission number", "DFIS/2026/" in toast, toast)
    # link a new guardian
    page.get_by_role("button", name="Link guardian").click()
    page.get_by_role("tab", name="New guardian").click()
    page.get_by_label("Full name").fill("Demo Auntie Boateng")
    page.get_by_label("Phone (WhatsApp if possible)").fill("024 555 0101")
    page.get_by_label("Relationship to the child").select_option("Aunt")
    page.get_by_role("button", name="Link", exact=True).click()
    expect(page.locator(".card").get_by_text("Demo Auntie Boateng")).to_be_visible()
    ok("Link a new guardian to the pupil", True)
    shot(page, "05-student-family-phone")
    # edit: move class with confirmation
    page.get_by_role("button", name="Edit details").click()
    page.get_by_label("Class").select_option(label="KG 1")
    page.get_by_role("button", name="Save", exact=True).click()
    expect(page.get_by_role("heading", name="Move to another class?")).to_be_visible()
    page.get_by_role("button", name="Yes, continue").click()
    expect(page.locator(".photo-edit").get_by_text("KG 1")).to_be_visible()
    ok("Moving class asks for confirmation, then saves", True)

    # CSV import: one bad row blocks, then success
    csv_bad = "First name,Last name,Class,Date of birth,Guardian name,Guardian phone\nKwesi,Demo-Import,KG 2,01/02/2021,Demo Import Mum,050 999 0000\nEfua,Demo-Import,Primary 9,1/2/2021,,\n"
    open(os.path.join(OUT, "bad.csv"), "w").write(csv_bad)
    page.goto(BASE + "#/import")
    page.locator("input[type=file]").set_input_files(os.path.join(OUT, "bad.csv"))
    expect(page.get_by_text("1 with problems")).to_be_visible()
    ok("CSV import: unknown class 'Primary 9' is caught before import", page.get_by_role("button", name=re.compile("Import 2 pupils")).is_disabled())
    shot(page, "06-import-check-phone")
    open(os.path.join(OUT, "good.csv"), "w").write(csv_bad.replace("Primary 9", "N1"))
    page.locator("input[type=file]").set_input_files(os.path.join(OUT, "good.csv"))
    expect(page.get_by_text("All rows look fine")).to_be_visible()
    page.get_by_role("button", name="Import 2 pupils").click()
    expect(page.get_by_text("2 pupils imported.")).to_be_visible(timeout=10000)
    ok("CSV import: 2 pupils imported", True)

    page.goto(BASE + "#/academics")
    expect(page.get_by_role("heading").filter(has_text="2026/2027").first).to_be_visible()
    shot(page, "07-academics-phone")
    page.get_by_role("tab", name="Subjects").click()
    expect(page.get_by_text("Numeracy")).to_be_visible()
    ok("Classes & terms: years, terms and subjects load", True)
    page.goto(BASE + "#/audit")
    expect(page.get_by_text(re.compile("Abena|Demo-Boateng")).first).to_be_visible()
    ok("Audit log records the Head Teacher's changes, with name", page.get_by_role("cell", name="Demo Head Teacher").first.is_visible())
    shot(page, "08-audit-phone", full=False)
    page.goto(BASE + "#/settings")
    ok("Head Teacher cannot open School settings", page.get_by_text("Only a Super Admin can change school settings.").is_visible())
    ctx.close()

    # ---------- Teacher ----------
    ctx, page = new_page(b)
    login(page, "kg1.teacher@demo.test")
    expect(page.get_by_role("heading", name="My classes")).to_be_visible(timeout=10000)
    ok("Teacher: dashboard shows My classes (KG 1)", page.get_by_text("KG 1").first.is_visible())
    shot(page, "09-teacher-dashboard-phone")
    page.goto(BASE + "#/students")
    page.wait_for_selector(".row-link")
    names = page.locator(".row-link .title").all_inner_texts()
    ok("Teacher: student list shows only KG 1 pupils", all(n in ("Akosua Demo-Mensah", "Esi Demo-Owusu", "Abena Demo-Boateng") for n in names) and "Kofi Demo-Mensah" not in names, ", ".join(names))
    page.goto(BASE + "#/students/00000000-0000-0000-0000-0000000005b0")
    expect(page.get_by_role("heading", name="Record not available")).to_be_visible()
    ok("Teacher: typing a P1 pupil's address shows 'Record not available'", True)
    nav = page.locator(".drawer, .sidenav").first
    page.locator(".menu-btn").click()
    links = page.locator(".drawer a").all_inner_texts()
    ok("Teacher: menu has no Staff, Settings, Accounts or Import", not any(x in " ".join(links) for x in ("Staff", "School settings", "Portal accounts", "Import")), "; ".join(links))
    ctx.close()

    # ---------- Parent ----------
    ctx, page = new_page(b)
    login(page, "parent.one@demo.test")
    expect(page.get_by_role("heading", name="My children")).to_be_visible(timeout=10000)
    kids = page.locator(".row-link .title").all_inner_texts()
    ok("Parent: sees exactly own two children", sorted(kids) == ["Akosua Demo-Mensah", "Kofi Demo-Mensah"], ", ".join(kids))
    shot(page, "10-parent-dashboard-phone")
    page.get_by_role("link", name=re.compile("Akosua")).click()
    expect(page.get_by_role("heading", name="Akosua Demo-Mensah")).to_be_visible()
    ok("Parent: cannot see Edit buttons", page.get_by_role("button", name="Edit details").count() == 0)
    page.get_by_role("tab", name="Medical").click()
    expect(page.get_by_text("Groundnuts")).to_be_visible()
    shot(page, "11-parent-child-medical-phone")
    page.goto(BASE + "#/students/00000000-0000-0000-0000-0000000005c0")
    expect(page.get_by_role("heading", name="Record not available")).to_be_visible()
    ok("Parent: another family's child shows 'Record not available'", True)
    page.goto(BASE + "#/guardians")
    page.wait_for_timeout(800)
    ok("Parent: guardian directory is empty apart from self", page.locator(".row-link").count() <= 1)
    ctx.close()

    # ---------- Deactivated parent ----------
    ctx, page = new_page(b)
    login(page, "parent.left@demo.test")
    expect(page.get_by_role("heading", name="No access yet")).to_be_visible(timeout=10000)
    ok("Deactivated account gets no access", True)
    ctx.close()

    # ---------- Accountant: must set up two-step login ----------
    ctx, page = new_page(b)
    login(page, "accounts@demo.test")
    expect(page.get_by_role("heading", name="Set up two-step login")).to_be_visible(timeout=10000)
    ok("Accountant: forced to set up two-step login first", True)
    shot(page, "12-accountant-mfa-setup-phone")
    page.get_by_label("6-digit code").fill("000000")
    page.get_by_role("button", name="Turn on two-step login").click()
    expect(page.get_by_role("alert")).to_contain_text("didn't work")
    page.get_by_label("6-digit code").fill("123456")
    page.get_by_role("button", name="Turn on two-step login").click()
    expect(page.get_by_text("Pupils enrolled")).to_be_visible(timeout=10000)
    ok("Accountant: correct code unlocks the dashboard", True)
    page.goto(BASE + "#/students")
    expect(page.get_by_text("names and classes only")).to_be_visible()
    ok("Accountant: student list is names and classes only", page.locator("a.row-link[href^='#/students/']").count() == 0)
    ctx.close()

    # ---------- Super Admin: two-step code, accounts, settings ----------
    ctx, page = new_page(b, phone=False)
    login(page, "superadmin@demo.test")
    expect(page.get_by_role("heading", name="Enter your code")).to_be_visible(timeout=10000)
    page.get_by_label("6-digit code").fill("123456")
    page.get_by_role("button", name="Continue").click()
    expect(page.get_by_text("Pupils enrolled")).to_be_visible(timeout=10000)
    ok("Super Admin: two-step code required, then dashboard", True)
    shot(page, "13-superadmin-dashboard-desktop", full=False)
    page.goto(BASE + "#/users")
    expect(page.get_by_role("cell", name=re.compile("Demo Parent One"))).to_be_visible(timeout=15000)
    ok("Super Admin: Portal accounts list loads through the server function", True)
    shot(page, "14-accounts-desktop", full=False)
    # add a staff member and invite them
    page.goto(BASE + "#/staff")
    page.get_by_role("button", name="Add staff member").click()
    page.get_by_label("Full name").fill("Demo New Caregiver")
    page.get_by_label("Position").fill("Caregiver")
    page.get_by_label("Email").fill("caregiver@demo.test")
    page.get_by_role("button", name="Save").click()
    expect(page.get_by_role("heading", name="Demo New Caregiver")).to_be_visible()
    page.get_by_role("button", name="Assign class").click()
    page.get_by_label("Class", exact=True).select_option(label="Crèche")
    page.get_by_role("button", name="Assign", exact=True).click()
    expect(page.get_by_text("Crèche").first).to_be_visible()
    page.get_by_role("button", name="Give portal access").click()
    page.get_by_role("button", name="Send invitation").click()
    expect(page.get_by_text("Invitation sent to caregiver@demo.test")).to_be_visible(timeout=15000)
    sent = json.loads(urllib.request.urlopen("http://localhost:9000/__test/sent").read())
    ok("Super Admin: invite a staff member (email sent, account linked)", any(s["email"] == "caregiver@demo.test" for s in sent))
    page.goto(BASE + "#/users")
    expect(page.get_by_role("cell", name=re.compile("Demo New Caregiver"))).to_be_visible(timeout=15000)
    row = page.get_by_role("row", name=re.compile("Demo New Caregiver"))
    ok("New account shows as Invited with Teacher role", "Invited" in row.inner_text() and "Teacher" in row.inner_text(), row.inner_text())
    # deactivate a parent through the server function
    page.get_by_role("row", name=re.compile("Demo Parent Two")).get_by_role("button", name="Deactivate").click()
    page.get_by_role("button", name="Yes", exact=True).click()
    expect(page.get_by_text("Account deactivated")).to_be_visible(timeout=15000)
    ok("Super Admin: deactivate an account", True)
    page.goto(BASE + "#/settings")
    page.get_by_label("Phone").first.fill("024 967 0807")
    page.get_by_label("Sign out automatically after this many minutes without activity").fill("3")
    page.get_by_role("button", name="Save settings").click()
    ok("Settings: out-of-range timeout is refused", page.get_by_text("between 5 and 240").first.is_visible())
    page.get_by_label("Sign out automatically after this many minutes without activity").fill("30")
    page.get_by_role("button", name="Save settings").click()
    expect(page.get_by_text("Settings saved.")).to_be_visible()
    ok("Settings: Super Admin saves school settings", True)
    # automatic sign-out after inactivity
    page.goto(BASE + "#/dashboard")
    page.evaluate("localStorage.setItem('df_last_activity', String(Date.now() - 31*60*1000)); document.dispatchEvent(new Event('visibilitychange'))")
    expect(page.get_by_text("signed out after 30 minutes without activity")).to_be_visible(timeout=10000)
    ok("Automatic sign-out after 30 minutes without activity", True)
    ctx.close()

    # deactivated Parent Two cannot sign in any more
    ctx, page = new_page(b)
    login(page, "parent.two@demo.test")
    page.wait_for_timeout(1500)
    ok("Deactivated Parent Two can no longer sign in", page.get_by_role("heading", name="My children").count() == 0)
    ctx.close()

    # Forgot password
    ctx, page = new_page(b)
    page.goto(BASE)
    page.get_by_role("button", name="Forgot your password?").click()
    page.get_by_label("Email address").fill("parent.one@demo.test")
    page.get_by_role("button", name="Send reset link").click()
    expect(page.get_by_text("a reset link is on its way")).to_be_visible()
    ok("Forgot password sends a reset email", True)
    ctx.close()
    b.close()

print()
print(f"{sum(r[0] for r in results)} of {len(results)} browser checks passed")
errs = [e for e in console_errors if "storage not emulated" not in e and "400 (Bad Request)" not in e and "401" not in e and "422" not in e]
print("Console errors:", len(errs))
for e in errs[:15]:
    print("  ", e[:200])
