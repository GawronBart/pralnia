-- The synced schedule (rooms in every hour, the sheet's raw entries) is read
-- directly only by admins (/admin/grafik, the overview). Residents get what
-- they may see through functions that check it: booking_grid (bookings mode,
-- from today on), my_sheet_entries (their room), start_drying.
drop policy schedule_slots_select on public.schedule_slots;
create policy schedule_slots_select on public.schedule_slots
  for select to authenticated
  using ((select public.current_user_has_access()) and (select public.is_admin()));
