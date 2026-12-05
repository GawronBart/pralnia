-- "Nastawiam pranie": links to the dormitory washing machine site in the settings.
begin;
create extension if not exists pgtap with schema extensions;

select plan(5);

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

select * from finish();
rollback;
