-- "Nastawiam pranie": the device number of each machine (shown on the payment
-- machine as "Kod urządzenia"). Shown under the button while the room's slot on
-- that machine is on or about to start, so it can be typed on the washing
-- machine site instead of scanning the QR code. When the machine has no link of
-- its own, the button opens https://pralki.ds.pg.edu.pl/transaction?device=<code>.
-- Digits only; null = no code.

alter table public.settings
  add column wash_device_code_1 text default '3351',
  add column wash_device_code_2 text default '3352',
  add column wash_device_code_3 text default '3353',
  add column wash_device_code_4 text default '3354',
  add constraint settings_wash_device_codes_check check (
    coalesce(wash_device_code_1, '0') ~ '^[0-9]{1,12}$'
    and coalesce(wash_device_code_2, '0') ~ '^[0-9]{1,12}$'
    and coalesce(wash_device_code_3, '0') ~ '^[0-9]{1,12}$'
    and coalesce(wash_device_code_4, '0') ~ '^[0-9]{1,12}$'
  );

grant update (wash_device_code_1, wash_device_code_2, wash_device_code_3, wash_device_code_4)
  on public.settings to authenticated;
