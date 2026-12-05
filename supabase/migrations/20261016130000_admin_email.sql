-- The app administrator. Gets the admin role on first login (or immediately,
-- if the account already exists). Test admins belong in seed.sql only.
insert into public.admin_emails (email)
values ('s210523@student.pg.edu.pl')
on conflict (email) do nothing;
