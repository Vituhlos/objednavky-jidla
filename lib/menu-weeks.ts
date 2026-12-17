import { toLocalISODate } from "./time";
import type { ParsedMenuItem } from "./parse-menu";

export function menuDate(weekStart: string, dayOffset: number): string {
  const [year, month, day] = weekStart.split("-").map(Number);
  return toLocalISODate(new Date(year, month - 1, day + dayOffset, 12));
}

export function menuWeekLabel(weekStart: string, withYear = true): string {
  const [year, month, day] = weekStart.split("-").map(Number);
  const [endYear, endMonth, endDay] = menuDate(weekStart, 4).split("-").map(Number);
  const start = month === endMonth ? `${day}.–`
    : `${day}. ${month}. ${withYear && year !== endYear ? year + " " : ""}– `;
  return `${start}${endDay}. ${endMonth}.${withYear ? " " + endYear : ""}`;
}

export interface ImportWeek {
  weekStart: string;
  items: ParsedMenuItem[];
}

// Ruční volba jiného pondělí posune celý dokument, včetně druhého týdne.
export function assignMenuWeeks(weekStart: string, weeks: ParsedMenuItem[][]): ImportWeek[] {
  return weeks.map((items, i) => ({ weekStart: menuDate(weekStart, i * 7), items }));
}

export function hasWeekConflict(weeks: ImportWeek[]): boolean {
  return new Set(weeks.map((week) => week.weekStart)).size !== weeks.length;
}
