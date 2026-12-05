import { ConvexError } from "convex/values";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function todayISO(nowMs = Date.now()) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function assertDateRange(startDate: string, endDate: string, nowMs = Date.now()) {
  for (const d of [startDate, endDate]) {
    if (!ISO_DATE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) {
      throw new ConvexError({ code: "BAD_REQUEST", message: `Invalid date: ${d}` });
    }
  }
  if (endDate < startDate) throw new ConvexError({ code: "BAD_REQUEST", message: "End date is before start date." });
  if (startDate < todayISO(nowMs)) throw new ConvexError({ code: "BAD_REQUEST", message: "Start date is in the past." });
  const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000;
  if (days > 60) throw new ConvexError({ code: "BAD_REQUEST", message: "Loans can be at most 60 days." });
}

/** Two inclusive date ranges overlap unless one ends before the other starts. */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return !(aEnd < bStart || bEnd < aStart);
}

export function daysBetween(fromISO: string, toISO: string) {
  return Math.round((Date.parse(toISO) - Date.parse(fromISO)) / 86_400_000);
}
