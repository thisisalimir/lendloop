import { ConvexError } from "convex/values";

export const CATEGORY_LABELS: Record<string, string> = {
  "power-tools": "Power tools",
  "hand-tools": "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
};

export const CONDITION_LABELS: Record<string, string> = { new: "New", good: "Good", fair: "Fair", worn: "Worn" };

/** Shows the server's friendly message for ConvexErrors, and a generic one for anything unexpected. */
export function errorMessage(e: unknown) {
  if (e instanceof ConvexError) {
    const data = e.data as { message?: string } | string;
    return typeof data === "string" ? data : (data.message ?? "Something went wrong.");
  }
  return "Something went wrong. Please try again.";
}

export function timeAgo(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600";

const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "2026-12-06" -> "6 Dec 2026" in the viewer's locale. Dates are calendar days, so format them in UTC. */
export function formatDate(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : dateFmt.format(d);
}

export const alertClass = "rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700";

export const btn = {
  primary:
    `rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-50 ${focusRing}`,
  secondary:
    `rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-100 active:bg-stone-200 disabled:opacity-50 ${focusRing}`,
  danger: `rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 active:bg-red-100 disabled:opacity-50 ${focusRing}`,
};

export const input =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus-visible:border-emerald-600 focus-visible:outline-2 focus-visible:outline-emerald-600/40";

export const labelClass = "block text-xs font-medium text-stone-600";
