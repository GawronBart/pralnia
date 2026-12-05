import { createECDH, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { decrypt } from "http_ece";
import {
  adminClient,
  freshRoom,
  login,
  psql,
  residentIn,
  runReminders,
  waitForMail,
} from "./helpers";

const TEST_ADMIN = "s000001@student.pg.edu.pl";
const REMINDER = "Zabierz pranie z suszarki";
const AGAIN = "Pranie nadal wisi na suszarce";

test.describe.configure({ mode: "serial" });

let savedSettings: string;
test.beforeAll(() => {
  savedSettings = psql("select row_to_json(s)::text from settings s");
  // Tests must not depend on the time of day: no quiet hours, the first reminder
  // a minute ago (Warsaw), the day starting at midnight, then after 12, 3 and 10 h,
  // admins with the third reminder.
  psql(`update settings set quiet_hours_start = '00:00', quiet_hours_end = '00:00',
        collect_reminder_time = ((now() at time zone 'Europe/Warsaw') - interval '1 minute')::time(0),
        day_boundary_time = '00:00', repeat_interval_minutes = '{720,180,600}', admin_escalation_reminder = 3`);
});
test.afterAll(() => {
  const s = JSON.parse(savedSettings);
  psql(`update settings set quiet_hours_start = '${s.quiet_hours_start}', quiet_hours_end = '${s.quiet_hours_end}',
        collect_reminder_time = '${s.collect_reminder_time}', day_boundary_time = '${s.day_boundary_time}',
        repeat_interval_minutes = '{${s.repeat_interval_minutes.join(",")}}',
        admin_escalation_reminder = ${s.admin_escalation_reminder}`);
});

/**
 * A phone of a fresh room whose laundry went up at noon `daysAgo` days ago (Warsaw):
 * 1 = yesterday, so the first reminder (a minute ago) is due; 2 = the sixth (12, 3,
 * 10, 10, 10 h later), with admins.
 * `setup` (e.g. a push subscription) runs while the entry is still fresh, so the
 * every-minute reminders cron cannot act on it before the test is ready.
 */
async function overdueLaundry(
  browser: import("@playwright/test").Browser,
  daysAgo: number,
  setup?: (userId: string) => Promise<void>,
) {
  const room = await freshRoom();
  const { page, userId } = await residentIn(browser, room);
  const sessionId = psql(
    `insert into drying_sessions (room_code, created_by, started_at)
     values ('${room}', '${userId}', now()) returning id`,
  ).split("\n")[0];
  await setup?.(userId);
  psql(`update drying_sessions
           set started_at = (((now() at time zone 'Europe/Warsaw')::date - ${daysAgo}) + time '12:00') at time zone 'Europe/Warsaw'
         where id = '${sessionId}'`);
  return { page, room, userId, sessionId };
}

function deliveries(sessionId: string) {
  return psql(
    `select string_agg(d.kind || ':' || l.channel || ':' || l.status, ',' order by l.id)
       from notification_dispatches d join notification_deliveries l on l.dispatch_id = d.id
      where d.session_id = '${sessionId}'`,
  );
}

test("a phone without push gets no email (it has none); the reminder is claimed once", async ({ browser }) => {
  const { sessionId } = await overdueLaundry(browser, 1);

  await runReminders();
  await runReminders();
  expect(psql(`select count(*) from notification_dispatches where kind = 'reminder' and session_id = '${sessionId}'`)).toBe("1");
  expect(deliveries(sessionId)).toBe("");
});

test("reminders speak the language chosen in the app", async ({ browser }) => {
  const room = await freshRoom();
  const { page, userId } = await residentIn(browser, room);
  await page.goto("/profil");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
  expect(psql(`select locale from profiles where id = '${userId}'`)).toBe("en");

  // The reminders function writes to this phone in its language (texts: tests/unit/reminders.test.ts).
  const sessionId = psql(`insert into drying_sessions (room_code, created_by, started_at)
        values ('${room}', '${userId}', now() - interval '13 hours') returning id`).split("\n")[0];
  expect(psql(`select locale from session_recipients('${sessionId}') where user_id = '${userId}'`)).toBe("en");
});

test("subscribed phones get an encrypted push", async ({ browser }) => {
  // A mock push service on the host; the Edge Function reaches it via host.docker.internal.
  let respondWith = 201;
  const received: { headers: IncomingMessage["headers"]; body: Buffer }[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      received.push({ headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(respondWith).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(4555, "127.0.0.1", resolve));

  try {
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    const authSecret = randomBytes(16);
    const { room, userId, sessionId } = await overdueLaundry(browser, 1, async (userId) => {
      const { error } = await adminClient()
        .from("push_subscriptions")
        .insert({
          user_id: userId,
          endpoint: `http://host.docker.internal:4555/push/${userId}`,
          p256dh: ecdh.getPublicKey().toString("base64url"),
          auth: authSecret.toString("base64url"),
        });
      expect(error).toBeNull();
    });

    await runReminders();
    await expect.poll(() => received.length, { timeout: 15_000 }).toBeGreaterThan(0);
    const push = received[0];
    expect(push.headers["content-encoding"]).toBe("aes128gcm");
    expect(String(push.headers.authorization)).toMatch(/^vapid t=.+, k=.+/);
    const payload = JSON.parse(
      decrypt(push.body, { version: "aes128gcm", privateKey: ecdh, authSecret }).toString("utf8"),
    );
    expect(payload).toMatchObject({ title: REMINDER, url: "/" });
    expect(payload.body).toContain(room);

    // The phone unsubscribed (410): the subscription is dropped (no email: phones have none).
    respondWith = 410;
    // A day later (the laundry moved a day back) the 2nd (12 h) and 3rd (3 h more)
    // have passed and the 4th (10 h more) has not: a late run sends only the 3rd,
    // with the "still there" text and the same tag.
    psql(`update drying_sessions set started_at = started_at - interval '1 day' where id = '${sessionId}'`);
    await runReminders();
    await expect.poll(() => psql(`select count(*) from push_subscriptions where user_id = '${userId}'`)).toBe("0");
    expect(
      psql(`select string_agg(d.kind || d.seq || ':' || l.channel || ':' || l.status, ',' order by l.id)
              from notification_dispatches d join notification_deliveries l on l.dispatch_id = d.id
             where d.session_id = '${sessionId}' and d.kind = 'reminder'`),
    ).toBe("reminder1:push:sent,reminder3:push:failed");
    expect(received).toHaveLength(2);
    const again = JSON.parse(
      decrypt(received[1].body, { version: "aes128gcm", privateKey: ecdh, authSecret }).toString("utf8"),
    );
    expect(again).toMatchObject({ title: AGAIN, tag: payload.tag });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a refused push is logged with the push service's answer", async ({ browser }) => {
  const answer = "the VAPID credentials in the authorization header do not correspond to the credentials used to create the subscriptions.";
  const server: Server = createServer((req, res) => {
    req.resume();
    req.on("end", () => res.writeHead(403, { "Content-Type": "text/plain" }).end(answer));
  });
  await new Promise<void>((resolve) => server.listen(4555, "127.0.0.1", resolve));

  try {
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    const { userId, sessionId } = await overdueLaundry(browser, 1, async (userId) => {
      const { error } = await adminClient()
        .from("push_subscriptions")
        .insert({
          user_id: userId,
          endpoint: `http://host.docker.internal:4555/push/${userId}`,
          p256dh: ecdh.getPublicKey().toString("base64url"),
          auth: randomBytes(16).toString("base64url"),
        });
      expect(error).toBeNull();
    });

    await runReminders();
    await expect.poll(() => deliveries(sessionId)).toBe("reminder:push:failed");
    expect(
      psql(`select l.detail from notification_dispatches d join notification_deliveries l on l.dispatch_id = d.id
             where d.session_id = '${sessionId}' and l.channel = 'push'`),
    ).toBe(`HTTP 403: ${answer}`);
    // 403 is not "unsubscribed": the subscription stays (the app renews it after a key change).
    expect(psql(`select count(*) from push_subscriptions where user_id = '${userId}'`)).toBe("1");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a device subscribed with an old key is re-subscribed with the current one", async ({ browser }) => {
  const room = await freshRoom();
  const { page, userId } = await residentIn(browser, room);
  const run = randomBytes(6).toString("hex");
  const oldEndpoint = `https://fcm.googleapis.com/fcm/send/e2e-${run}-old`;
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const keys = { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") };
  const { error } = await adminClient()
    .from("push_subscriptions")
    .insert({ user_id: userId, endpoint: oldEndpoint, ...keys });
  expect(error).toBeNull();

  // A fake push manager (headless Chromium has no push service): the device
  // holds a subscription made with an old key; state survives reloads.
  await page.context().addInitScript(
    ({ run, oldEndpoint, keys }) => {
      const storeKey = `fake-push-${run}`;
      const state = JSON.parse(localStorage.getItem(storeKey) ?? "null") ?? {
        endpoint: oldEndpoint,
        key: [4, 1, 2, 3],
        subscribes: 0,
        unsubscribed: [] as string[],
      };
      const save = () => localStorage.setItem(storeKey, JSON.stringify(state));
      save();
      const current = () =>
        state.endpoint && {
          endpoint: state.endpoint,
          options: { applicationServerKey: new Uint8Array(state.key).buffer },
          toJSON: () => ({ endpoint: state.endpoint, keys }),
          unsubscribe: async () => {
            state.unsubscribed.push(state.endpoint);
            state.endpoint = null;
            save();
            return true;
          },
        };
      const registration = {
        pushManager: {
          getSubscription: async () => current() || null,
          subscribe: async (options: { applicationServerKey: ArrayBuffer }) => {
            state.subscribes++;
            state.endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${run}-new-${state.subscribes}`;
            state.key = [...new Uint8Array(options.applicationServerKey)];
            save();
            return current();
          },
        },
      };
      Object.defineProperty(navigator, "serviceWorker", {
        value: {
          getRegistration: async () => registration,
          register: async () => registration,
          ready: Promise.resolve(registration),
        },
      });
      Object.defineProperty(Notification, "permission", { get: () => "granted" });
    },
    { run, oldEndpoint, keys },
  );

  const fake = async () =>
    JSON.parse((await page.evaluate((k) => localStorage.getItem(k), `fake-push-${run}`)) ?? "{}");

  await page.goto("/profil");
  await expect(page.getByTestId("notifications-card")).toContainText("Włączone na tym urządzeniu");
  await expect.poll(async () => (await fake()).subscribes).toBe(1);
  expect((await fake()).unsubscribed).toEqual([oldEndpoint]);
  await expect
    .poll(() => psql(`select string_agg(endpoint, ',') from push_subscriptions where user_id = '${userId}'`))
    .toBe(`https://fcm.googleapis.com/fcm/send/e2e-${run}-new-1`);

  // Now on the current key: the next visit leaves the subscription alone.
  await page.reload();
  await expect(page.getByTestId("notifications-card")).toContainText("Włączone na tym urządzeniu");
  expect((await fake()).subscribes).toBe(1);
});

test("admins get escalations and reports, and see who is late", async ({ browser }) => {
  // Make sure the test admin has an account (admin_recipients reads profiles).
  const adminContext = await browser.newContext({ ...test.info().project.use });
  const admin = await adminContext.newPage();
  await login(admin, TEST_ADMIN);

  const { room, userId, sessionId } = await overdueLaundry(browser, 2);
  await runReminders();
  const escalation = await waitForMail(TEST_ADMIN, "Pranie wisi za długo");
  expect(escalation.some((m) => m.Snippet.includes(`Pokój ${room}`))).toBe(true);

  const collected = psql(
    `insert into drying_sessions (room_code, created_by, started_at, collected_at)
     values ('${room}', '${userId}', now() - interval '3 hours', now() - interval '1 hour') returning id`,
  ).split("\n")[0];
  psql(`insert into still_hanging_reports (session_id, reported_by, note) values ('${collected}', '${userId}', 'test e2e ${room}')`);
  await runReminders();
  const report = await waitForMail(TEST_ADMIN, "Zgłoszenie: pranie dalej wisi");
  expect(report.some((m) => m.Snippet.includes(`test e2e ${room}`))).toBe(true);

  await admin.goto("/admin");
  const late = admin.locator(`[data-testid="late-session"][data-session-id="${sessionId}"]`);
  await expect(late).toContainText(`Pokój ${room}`);
  await expect(late).toContainText("1 przypomnienie");
  await expect(late).toContainText("zgłoszone adminom");
});

test("the profile explains the notification state", async ({ browser }) => {
  const room = await freshRoom();
  // Headless Chromium blocks notifications unless the permission is granted.
  const { page: blocked } = await residentIn(browser, room);
  await blocked.goto("/profil");
  await expect(blocked.getByTestId("notifications-card")).toContainText("Zablokowane");
  await expect(blocked.getByTestId("notifications-card")).not.toContainText("mailem");

  // Headless Chromium keeps Notification.permission at "denied" even when granted,
  // so simulate a browser that has not been asked yet.
  const { page: allowed } = await residentIn(browser, room);
  await allowed.context().addInitScript(() =>
    Object.defineProperty(Notification, "permission", { get: () => "default" }),
  );
  await allowed.goto("/profil");
  await expect(allowed.getByTestId("notifications-card").getByRole("button")).toHaveText(
    "Włącz powiadomienia",
  );
});

test("the laundry on the rack shows when the next reminder comes", async ({ browser }) => {
  const { page } = await residentIn(browser, await freshRoom());
  await page.getByRole("link", { name: "Wywieszam pranie" }).click();
  await page.getByRole("button", { name: "Wywieszam pranie" }).click();
  await expect(page.getByTestId("active-session")).toHaveCount(1);
  // Hung today: the first one tomorrow at the set time (beforeAll).
  const time = psql("select to_char(collect_reminder_time, 'HH24:MI') from settings");
  await expect(page.getByTestId("active-session").getByTestId("reminder-at")).toHaveText(
    new RegExp(`^Przypomnienie: \\S+ ${time}$`),
  );
  await page.goto("/suszarka");
  await expect(page.getByTestId("reminder-at")).toHaveText(new RegExp(`^Przypomnienie: \\S+ ${time}$`));

  // After the first one: the next, 12 h later.
  const { page: later } = await overdueLaundry(browser, 1);
  await runReminders();
  const next = psql("select to_char(collect_reminder_time + interval '12 hours', 'HH24:MI') from settings");
  await later.goto("/");
  await expect(later.getByTestId("reminder-at")).toHaveText(new RegExp(`^Przypomnienie: \\S+ ${next}$`));
});

test("laundry collected between reminders gets no more", async ({ browser }) => {
  const { sessionId } = await overdueLaundry(browser, 1);
  await runReminders();
  psql(`update drying_sessions set collected_at = now(), started_at = started_at - interval '1 day' where id = '${sessionId}'`);
  await runReminders();
  expect(psql(`select string_agg(seq::text, ',') from notification_dispatches where kind = 'reminder' and session_id = '${sessionId}'`))
    .toBe("1");
});

test("a reminder falling in the quiet hours waits for their end", async ({ browser }) => {
  // Quiet hours from an hour ago to an hour from now: the first reminder (a minute ago) waits.
  const settings = (sql: string) => psql(`update settings set ${sql}`);
  try {
    const { sessionId } = await overdueLaundry(browser, 1, async () => {
      settings(`quiet_hours_start = ((now() at time zone 'Europe/Warsaw') - interval '1 hour')::time(0),
                quiet_hours_end = ((now() at time zone 'Europe/Warsaw') + interval '1 hour')::time(0)`);
    });
    await runReminders();
    const count = () => psql(`select count(*) from notification_dispatches where kind = 'reminder' and session_id = '${sessionId}'`);
    expect(count()).toBe("0");
    expect(
      psql(`select to_char(next_at at time zone 'Europe/Warsaw', 'HH24:MI') = to_char(quiet_hours_end, 'HH24:MI')
              from collect_reminders(array['${sessionId}'::uuid]), settings`),
    ).toBe("t");
    // The quiet hours over: it goes out.
    settings(`quiet_hours_start = '00:00', quiet_hours_end = '00:00'`);
    await runReminders();
    expect(count()).toBe("1");
  } finally {
    settings(`quiet_hours_start = '00:00', quiet_hours_end = '00:00'`);
  }
});
