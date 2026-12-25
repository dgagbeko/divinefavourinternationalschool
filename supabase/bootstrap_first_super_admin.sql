-- RUN ONCE, after the four migrations, to make the FIRST Super Admin.
-- Everyone after that is invited from inside the portal (Portal accounts › Invite).
--
-- Before running:
--   1. Supabase dashboard › Authentication › Users › "Add user" › "Send invitation",
--      and invite your own email address.
--   2. Replace BOTH copies of YOUR-EMAIL@EXAMPLE.COM below with that address,
--      and YOUR FULL NAME with your name.
--   3. Paste this into the SQL Editor and click Run.

insert into public.profiles (id, full_name, email)
select id, 'YOUR FULL NAME', email
from auth.users
where lower(email) = lower('YOUR-EMAIL@EXAMPLE.COM')
on conflict (id) do nothing;

insert into public.user_roles (user_id, role)
select id, 'super_admin'
from auth.users
where lower(email) = lower('YOUR-EMAIL@EXAMPLE.COM')
on conflict do nothing;

-- Check: this should show one row with your name and super_admin.
select p.full_name, p.email, r.role
from public.profiles p join public.user_roles r on r.user_id = p.id
where r.role = 'super_admin';
