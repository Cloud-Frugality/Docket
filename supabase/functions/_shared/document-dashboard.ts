// The Home dashboard's numbers, worked out from rows the function has already
// read, and the day boundaries the Documents date filter needs. Everything is
// in the organisation's time zone. Pure, so the tests run this file.

/** The zone's offset from UTC at that instant, in minutes (Johannesburg is 120). */
function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

/** The instant a yyyy-mm-dd day starts in the zone, as an ISO string. */
export function zoneDayStartUtc(day: string, timeZone: string): string {
  const midnightUtc = Date.parse(`${day}T00:00:00Z`);
  const offset = zoneOffsetMinutes(new Date(midnightUtc), timeZone);
  return new Date(midnightUtc - offset * 60_000).toISOString();
}

/** The day after a yyyy-mm-dd day. */
export function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** The yyyy-mm an instant falls in, in the zone. */
export function monthOf(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}`;
}

/** The last `count` months up to and including today's, oldest first. */
export function recentMonths(today: string, count: number): string[] {
  const [year, month] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export interface DashboardDocument {
  id: string;
  status: string;
  category: string;
  created_at: string;
}

export interface DashboardNumbers {
  byStatus: Record<string, number>;
  /** One row per month, oldest first: how many documents of each category were started. */
  perMonth: { month: string; counts: Record<string, number> }[];
  /** Days from starting a document to its final approval, averaged; null when none are approved yet. */
  averageDaysToApproval: number | null;
  approvedCount: number;
}

/**
 * The dashboard from the caller's documents. `approvedAt` holds when each
 * approved document's value step was signed off.
 */
export function dashboardNumbers(
  docs: readonly DashboardDocument[],
  approvedAt: ReadonlyMap<string, string>,
  today: string,
  timeZone: string,
  months = 12,
): DashboardNumbers {
  const byStatus: Record<string, number> = {};
  const window = recentMonths(today, months);
  const perMonth = window.map((month) => ({ month, counts: {} as Record<string, number> }));
  let days = 0;
  let approvedCount = 0;
  for (const doc of docs) {
    byStatus[doc.status] = (byStatus[doc.status] ?? 0) + 1;
    const row = perMonth.find((r) => r.month === monthOf(doc.created_at, timeZone));
    if (row) row.counts[doc.category] = (row.counts[doc.category] ?? 0) + 1;
    const signedOff = approvedAt.get(doc.id);
    if (signedOff) {
      days += (Date.parse(signedOff) - Date.parse(doc.created_at)) / 86_400_000;
      approvedCount++;
    }
  }
  return {
    byStatus,
    perMonth,
    averageDaysToApproval: approvedCount ? Math.round((days / approvedCount) * 10) / 10 : null,
    approvedCount,
  };
}
