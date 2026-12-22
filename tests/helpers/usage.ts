//! What this device has counted, read from the store the way the usage library keeps it. The
//! suites run on localhost, where the shelf keeps its counts under the name "local".

import type { Page } from "@playwright/test";

type Period = { readonly counted: Record<string, number>; readonly local: Record<string, number> };

/** Every counter on the device with its total, across days and whether or not it may be sent. */
export const counts = (page: Page): Promise<Record<string, number>> =>
  page.evaluate(() => {
    const raw = localStorage.getItem("tally:fun:local:counts");
    if (raw === null) return {};
    const { periods } = JSON.parse(raw) as { periods: Record<string, Period> };
    const totals: Record<string, number> = {};
    for (const p of Object.values(periods)) {
      for (const part of [p.counted, p.local]) {
        for (const [name, n] of Object.entries(part)) totals[name] = (totals[name] ?? 0) + n;
      }
    }
    return totals;
  });
