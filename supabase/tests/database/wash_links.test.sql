-- "Nastawiam pranie": links to the dormitory washing machine site in the settings.
begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

select is(
  (select wash_url || ' ' || wash_help_url || ' ' || wash_help_url_en from public.settings),
  'https://pralki.ds.pg.edu.pl/ https://pralki.ds.pg.edu.pl/pl/help https://pralki.ds.pg.edu.pl/en/help',
  'the site and its instructions by default'
);
select is(
  (select num_nulls(wash_url_machine_1, wash_url_machine_2, wash_url_machine_3, wash_url_machine_4) from public.settings),
  4,
  'no links to single machines by default'
);

select throws_ok(
  $$update public.settings set wash_url = 'http://pralki.ds.pg.edu.pl/'$$,
  '23514', null, 'only https links'
);
select throws_ok(
  $$update public.settings set wash_url_machine_2 = 'https://pralki.ds.pg.edu.pl/a b'$$,
  '23514', null, 'no spaces in a link'
);
select lives_ok(
  $$update public.settings set wash_url = null, wash_url_machine_3 = 'https://pralki.ds.pg.edu.pl/m/3'$$,
  'an empty site link (no button) and a machine link are fine'
);

-- Device numbers of the machines ("Kod urządzenia" on the payment machine).
select is(
  (select concat_ws(' ', wash_device_code_1, wash_device_code_2, wash_device_code_3, wash_device_code_4) from public.settings),
  '3351 3352 3353 3354',
  'device numbers 3351-3354 by default'
);
select throws_ok(
  $$update public.settings set wash_device_code_3 = '33a3'$$,
  '23514', null, 'a device number has digits only'
);
select throws_ok(
  $$update public.settings set wash_device_code_1 = ''$$,
  '23514', null, 'no empty device number (null = none)'
);
select lives_ok(
  $$update public.settings set wash_device_code_2 = null, wash_device_code_4 = '0042'$$,
  'no number, or one with leading zeros, is fine'
);
select ok(
  has_column_privilege('authenticated', 'public.settings', 'wash_device_code_3', 'update'),
  'admins can change them (RLS lets only admins update settings)'
);

select * from finish();
rollback;
