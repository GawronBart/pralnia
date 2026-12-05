-- DS3 also has rooms like 414A1 or 401A2 (digits + letter + digit).
-- Keep in sync with ROOM_CODE_PATTERN in supabase/functions/_shared/rooms.ts.
alter table public.rooms drop constraint rooms_code_check;
alter table public.rooms add constraint rooms_code_check
  check (code ~ '^[0-9]+([A-Z][0-9]?)?$');
