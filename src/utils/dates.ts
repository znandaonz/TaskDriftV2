import {
  addDays,
  differenceInCalendarDays,
  format,
  isBefore,
  isSameDay,
  isToday,
  isTomorrow,
  startOfDay,
} from "date-fns";

const UTC_MIDNIGHT_RE = /^(\d{4})-(\d{2})-(\d{2})T00:00:00(?:\.000)?Z$/;
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Converts a YYYY-MM-DD date picker string to UTC noon ISO string ("...T12:00:00Z")
 * so that it never shifts calendar day across user timezones.
 */
export function toUtcNoonIsoFromDateInput(dateStr: string): string | null {
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  const match = DATE_ONLY_RE.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
}

/**
 * Parses a task's ISO due_date string into a local-calendar Date object without shifting days.
 */
export function parseDueDateLocal(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const dateOnly = DATE_ONLY_RE.exec(iso);
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12, 0, 0);
  }
  const midnight = UTC_MIDNIGHT_RE.exec(iso);
  if (midnight) {
    return new Date(Number(midnight[1]), Number(midnight[2]) - 1, Number(midnight[3]), 12, 0, 0);
  }
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function toDateInputValue(iso: string | null | undefined): string {
  const d = parseDueDateLocal(iso);
  if (!d) return "";
  return format(d, "yyyy-MM-dd");
}

export function isTaskOverdue(iso: string | null | undefined, done: boolean): boolean {
  if (done || !iso) return false;
  const d = parseDueDateLocal(iso);
  if (!d) return false;
  return isBefore(startOfDay(d), startOfDay(new Date()));
}

export function isTaskDueToday(iso: string | null | undefined): boolean {
  const d = parseDueDateLocal(iso);
  if (!d) return false;
  return isToday(d);
}

export function isTaskDueTodayOrOverdue(iso: string | null | undefined, done: boolean): boolean {
  if (done || !iso) return false;
  return isTaskDueToday(iso) || isTaskOverdue(iso, done);
}

export function isTaskUpcoming7Days(iso: string | null | undefined, done: boolean): boolean {
  if (done || !iso) return false;
  const d = parseDueDateLocal(iso);
  if (!d) return false;
  const todayStart = startOfDay(new Date());
  const diff = differenceInCalendarDays(startOfDay(d), todayStart);
  return diff >= 0 && diff <= 6;
}

export function formatDueBadge(iso: string | null | undefined): string {
  const d = parseDueDateLocal(iso);
  if (!d) return "";
  if (isToday(d)) return "Today";
  if (isTomorrow(d)) return "Tomorrow";
  const todayStart = startOfDay(new Date());
  const diff = differenceInCalendarDays(startOfDay(d), todayStart);
  if (diff === -1) return "Yesterday";
  if (d.getFullYear() === todayStart.getFullYear()) {
    return format(d, "EEE d MMM");
  }
  return format(d, "d MMM yyyy");
}

export function formatUpcomingDayHeader(date: Date): string {
  if (isToday(date)) return `Today · ${format(date, "EEE d MMM")}`;
  if (isTomorrow(date)) return `Tomorrow · ${format(date, "EEE d MMM")}`;
  return format(date, "EEE d MMM");
}

export function getUpcoming7Days(): Date[] {
  const today = startOfDay(new Date());
  return Array.from({ length: 7 }, (_, i) => addDays(today, i));
}

export function isTaskOnLocalDay(iso: string | null | undefined, day: Date): boolean {
  const d = parseDueDateLocal(iso);
  if (!d) return false;
  return isSameDay(d, day);
}
