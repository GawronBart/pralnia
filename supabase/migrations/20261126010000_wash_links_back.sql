-- Back again (removed on 29.10, see 20261029000000). "Nastawiam pranie": a plain link to the dormitory washing machine site of PG
-- (log in with the PG account, pay, get a code for the machine). Nothing is
-- sent there and nothing is stored when someone opens it.
--   * wash_url: the button; null = no button.
--   * wash_help_url / wash_help_url_en: the "Instrukcja" link (null EN = the Polish one).
--   * wash_url_machine_1..4: optional addresses of single machines (from the QR code
--     next to the machine), used while the room's slot on that machine is on or about to start.

alter table public.settings
  add column wash_url text default 'https://pralki.ds.pg.edu.pl/',
  add column wash_help_url text default 'https://pralki.ds.pg.edu.pl/pl/help',
  add column wash_help_url_en text default 'https://pralki.ds.pg.edu.pl/en/help',
  add column wash_url_machine_1 text,
  add column wash_url_machine_2 text,
  add column wash_url_machine_3 text,
  add column wash_url_machine_4 text,
  add constraint settings_wash_links_check check (
    coalesce(wash_url, 'https://x') ~ '^https://\S+$' and char_length(coalesce(wash_url, '')) <= 500
    and coalesce(wash_help_url, 'https://x') ~ '^https://\S+$' and char_length(coalesce(wash_help_url, '')) <= 500
    and coalesce(wash_help_url_en, 'https://x') ~ '^https://\S+$' and char_length(coalesce(wash_help_url_en, '')) <= 500
    and coalesce(wash_url_machine_1, 'https://x') ~ '^https://\S+$' and char_length(coalesce(wash_url_machine_1, '')) <= 500
    and coalesce(wash_url_machine_2, 'https://x') ~ '^https://\S+$' and char_length(coalesce(wash_url_machine_2, '')) <= 500
    and coalesce(wash_url_machine_3, 'https://x') ~ '^https://\S+$' and char_length(coalesce(wash_url_machine_3, '')) <= 500
    and coalesce(wash_url_machine_4, 'https://x') ~ '^https://\S+$' and char_length(coalesce(wash_url_machine_4, '')) <= 500
  );

grant update (wash_url, wash_help_url, wash_help_url_en,
              wash_url_machine_1, wash_url_machine_2, wash_url_machine_3, wash_url_machine_4)
  on public.settings to authenticated;
