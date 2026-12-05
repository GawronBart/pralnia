-- The app is internal to the dorm: no privacy rules and no consent screen any
-- more. The recorded consents stay (profiles.privacy_version and
-- profiles.privacy_accepted_at, constraint profiles_privacy_check); the app no
-- longer reads or writes them, and nobody can record a new one.
revoke execute on function public.accept_privacy(text) from authenticated;
