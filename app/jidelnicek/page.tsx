import {
  getFullMenu,
  getMenuWeekLabel,
  getTodayDayCode,
  getMondayISO,
  getMenuWeekOptions,
  withOrderableBounds,
  type ClosureContext,
} from "@/lib/menu";
import { menuDate, menuWeekLabel } from "@/lib/menu-weeks";
import { getHolidayName } from "@/lib/holidays";
import { getClosureForDate } from "@/lib/closures";
import MenuPage from "@/app/components/MenuPage";
import { getSettings } from "@/lib/settings";
import type { MenuItem } from "@/lib/types";
import path from "path";
import fs from "fs";

export const dynamic = "force-dynamic";

const DAY_ORDER = ["Po", "Út", "St", "Čt", "Pá"] as const;

function buildHolidayMap(weekStart: string): Record<string, string | null> {
  return Object.fromEntries(
    DAY_ORDER.map((dayCode, index) => [dayCode, getHolidayName(menuDate(weekStart, index))])
  );
}

// Per-day closure label (from settings) for a week — null when the day isn't covered.
// Empty label becomes a generic text so the UI always has something to show.
function buildClosureMap(weekStart: string): Record<string, { label: string; icon: string } | null> {
  return Object.fromEntries(
    DAY_ORDER.map((dayCode, index) => {
      const closure = getClosureForDate(menuDate(weekStart, index));
      return [dayCode, closure ? { label: closure.label || "Dovolená", icon: closure.icon } : null];
    })
  );
}

export type WeekClosure = ClosureContext;

// A closure is a property of a SPAN, not of a day. When it swallows the whole
// displayed week there is nothing per-day left to say, so the page states it once.
// Returns null unless all five weekdays are covered by the *same* closure.
function buildWeekClosure(weekStart: string): WeekClosure | null {
  const closures = DAY_ORDER.map((_, i) => getClosureForDate(menuDate(weekStart, i)));
  const first = closures[0];
  if (!first || closures.some((c) => c?.id !== first.id)) return null;
  return withOrderableBounds(first);
}

export interface MenuWeek {
  weekStart: string;
  tabLabel: string;
  weekLabel: string | null;
  menu: Record<string, { soups: MenuItem[]; meals: MenuItem[] }>;
  holidayNames: Record<string, string | null>;
  closureLabels: Record<string, { label: string; icon: string } | null>;
  weekClosure: WeekClosure | null;
  hasMenu: boolean;
  hasPdf: boolean;
  isCurrent: boolean;
}

export default async function JidelnicekPage() {
  const currentWeekStart = getMondayISO();
  const nextWeekStart = menuDate(currentWeekStart, 7);
  const pdfsDir = path.join(process.cwd(), "data", "pdfs");

  const weeks: MenuWeek[] = getMenuWeekOptions(currentWeekStart).map(({ weekStart, hasMenu }) => ({
    hasMenu,
    weekStart,
    tabLabel:
      weekStart === currentWeekStart ? "Aktuální týden"
      : weekStart === nextWeekStart ? "Příští týden"
      : menuWeekLabel(weekStart, false),
    weekLabel: getMenuWeekLabel(weekStart),
    menu: getFullMenu(weekStart),
    holidayNames: buildHolidayMap(weekStart),
    closureLabels: buildClosureMap(weekStart),
    weekClosure: buildWeekClosure(weekStart),
    hasPdf: hasMenu && fs.existsSync(path.join(pdfsDir, `${weekStart}.pdf`)),
    isCurrent: weekStart === currentWeekStart,
  }));

  const settings = getSettings();

  return (
    <MenuPage
      defaultMealPrice={parseInt(settings.defaultMealPrice) || 110}
      defaultSoupPrice={parseInt(settings.defaultSoupPrice) || 30}
      todayCode={getTodayDayCode()}
      weeks={weeks}
    />
  );
}
