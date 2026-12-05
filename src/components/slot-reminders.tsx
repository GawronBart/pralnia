"use client";

import { useEffect, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { alarmIntentUrl } from "@/lib/reminder-links";
import type { ReminderBlock } from "@/lib/slot-reminders";

/**
 * "Ustaw budzik" (Android only: the clock app, 10 minutes before the block) and
 * "Dodaj do kalendarza" (Android: Google Calendar; elsewhere the .ics file, which
 * Safari on the iPhone offers to add to Calendar).
 */
export function SlotReminders({ block, t }: { block: ReminderBlock; t: Dictionary["slotReminders"] }) {
  // Known only in the browser: before that, the page shows what fits everyone.
  const [android, setAndroid] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setAndroid(/android/i.test(navigator.userAgent)));
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="flex flex-wrap gap-2" data-testid="slot-reminders">
      {android && (
        <a href={alarmIntentUrl(block.title, block.startsAt, block.googleUrl)} className="btn-small" data-testid="set-alarm">
          {t.alarm}
        </a>
      )}
      <a
        href={android ? block.googleUrl : block.icsUrl}
        className="btn-small"
        data-testid="add-to-calendar"
        {...(android ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        {t.calendar}
      </a>
    </div>
  );
}
