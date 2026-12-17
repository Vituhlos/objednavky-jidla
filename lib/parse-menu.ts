import { menuDate } from "./menu-weeks";
import { toLocalISODate } from "./time";

export interface ParsedMenuItem {
  day: string;
  type: "Polévka" | "Jídlo";
  code: string;
  name: string;
  allergens: string;
}

export interface ParseResult {
  weekStart: string | null;
  weeks: ParsedMenuItem[][];
  rawTextPreview: string;
  tmpPdfName?: string;
}

const DEN_MAP: Record<string, string> = {
  Pondělí: "Po",
  Úterý: "Út",
  Středa: "St",
  Čtvrtek: "Čt",
  Pátek: "Pá",
};

const DAY_HEADER = /^(Pondělí|Úterý|Středa|Čtvrtek|Pátek)(?:\s+(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4}))?$/;

const SKIP_RE: RegExp[] = [
  /^Bufet Lima/,
  /^Jídelní lístek/,
  /^Týden /,
  /^Alergeny/,
  /^Saláty a kompoty/,
  /^Studené omáčky/,
  /^Knedlíky/,
  /^Dobrou chuť/,
  /^Změna v jídelním/,
  /^info@/,
  /^\d{3} \d{3}/,
  /^\d+g:/,
  /^Tatarka|^Kečup|^BBQ/,
];

function shouldSkip(line: string): boolean {
  return SKIP_RE.some((re) => re.test(line));
}

// Extract allergen numbers from end of line, e.g. "(1a/b,3,7)" → "1,3,7"
// Also handles broken PDFs where opening "(" is missing: "1a/b,3,7)"
function extractAllergens(text: string): { name: string; allergens: string } {
  const m = text.match(/\s*\(([\d,/a-z]+)\)\s*$/i)
           ?? text.match(/\s+([\d][,/\da-z]*)\)\s*$/i);
  if (!m) return { name: text.trim(), allergens: "" };
  const raw = m[1].split(",").map((s) => {
    const num = parseInt(s.trim(), 10);
    return !isNaN(num) && num >= 1 && num <= 14 ? num : null;
  }).filter((n): n is number => n !== null);
  const unique = [...new Set(raw)].sort((a, b) => a - b);
  return {
    name: text.slice(0, text.length - m[0].length).trim(),
    allergens: unique.join(","),
  };
}

// Merge continuation lines back into single logical items.
// A new item starts with a day name, "A"/"B" soup code, or digit meal code.
function joinContinuationLines(lines: string[]): string[] {
  const result: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const isNew =
      DAY_HEADER.test(line) ||
      /^[AB]\s+\S/.test(line) ||
      /^\d+\s+\S/.test(line) ||
      shouldSkip(line) ||
      line.includes("Zavřeno");
    if (isNew || result.length === 0) {
      result.push(line);
    } else {
      result[result.length - 1] += " " + line;
    }
  }
  return result;
}

function mondayOf(year: number, month: number, day: number): string | null {
  const date = new Date(year, month - 1, day, 12);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  date.setDate(day - (date.getDay() + 6) % 7);
  return toLocalISODate(date);
}

// LIMA uvádí rok obvykle jen u konce rozsahu, např. „21.12. – 1.1. 2027“.
// U stejného měsíce může chybět i tečka za prvním dnem („4 - 8. 1. 2027“).
function parseWeekStart(rawText: string): string | null {
  const range = rawText.match(/Týden\s+(\d{1,2})\.?(?:\s*(\d{1,2})\.(?:\s*(\d{4}))?)?\s*[-–—]\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/i);
  if (!range) return null;
  const [, day, month, year, endDay, endMonth, endYear] = range.map(Number);
  const startMonth = month || (day > endDay ? (endMonth === 1 ? 12 : endMonth - 1) : endMonth);
  return mondayOf(year || endYear - Number(startMonth > endMonth), startMonth, day);
}

// Single-word Czech přílohy that LIMA sometimes separates with commas instead
// of slashes when offering a garnish alternative, e.g. "knedlík, zelí, špenát".
const PRILOHA_ALT_WORDS = new Set([
  "zelí", "špenát", "rýže", "kaše", "krokety", "hranolky",
  "bramboráčky", "bramboráky", "těstoviny", "polenta", "bulgur",
  "brambory", "knedlík",
]);

// Convert trailing comma-separated příloha alternatives to slash form so that
// splitVariants handles them uniformly.
// "Pečeně, bramborový knedlík, zelí, špenát" → "Pečeně, bramborový knedlík, zelí/ špenát"
function normalizeCommaAlts(name: string): string {
  const parts = name.split(",").map((s) => s.trim());
  if (parts.length < 3) return name;
  let i = parts.length - 1;
  while (i >= 1 && PRILOHA_ALT_WORDS.has(parts[i].toLowerCase())) i--;
  const trailingCount = parts.length - 1 - i;
  if (trailingCount < 2) return name;
  return parts.slice(0, i + 1).join(", ") + ", " + parts.slice(i + 1).join("/ ");
}

function cartesianProduct<T>(arrays: T[][]): T[][] {
  return arrays.reduce<T[][]>(
    (acc, curr) => acc.flatMap((a) => curr.map((c) => [...a, c])),
    [[]]
  );
}

// Recursively split "/" variants into separate items.
//
// Two patterns handled:
//
// 1. COMMA before slash → each comma-separated group after base may contain
//    "/" alternatives; cartesian product of all groups is returned:
//    "ptáček, rýže/ houskový knedlík"
//      → ["ptáček, rýže", "ptáček, houskový knedlík"]
//    "uzené, knedlík/ bramboráčky, zelí/ špenát"
//      → 4 items (2×2 kartézský součin)
//    "stripsy, kaše/ krokety, dip"
//      → ["stripsy, kaše, dip", "stripsy, krokety, dip"]  (dip ke všem)
//
// 2. NO comma before slash → adjective/noun variant (e.g. "vepřový/ kuřecí řízek"):
//    left adjective + shared noun are reconstructed from context:
//    "Smažený vepřový/ kuřecí řízek, kaše"
//      → ["Smažený vepřový řízek, kaše", "Smažený kuřecí řízek, kaše"]
//    Applying recursively also handles:
//    "Smažený vepřový/ kuřecí řízek, kaše/ salát"
//      → 4 items (all combinations)
function splitVariants(text: string): string[] {
  if (!text.includes("/")) return [text];

  const firstSlash = text.indexOf("/");
  const baseEnd = text.lastIndexOf(",", firstSlash);

  if (baseEnd !== -1) {
    // Comma before slash → split variantsPart do čárkou oddělených skupin,
    // každá skupina může mít vlastní lomítkové alternativy → kartézský součin.
    // Např. "knedlík/ bramboráčky, zelí/ špenát"
    //   → [["knedlík","bramboráčky"], ["zelí","špenát"]] → 4 kombinace
    const base = text.slice(0, baseEnd).trim();
    const variantsPart = text.slice(baseEnd + 1).trim();
    const groups = variantsPart.split(",").map((g) => g.trim()).filter(Boolean);
    const groupOptions = groups.map((g) => g.split("/").map((v) => v.trim()).filter(Boolean));
    const combos = cartesianProduct(groupOptions);
    if (combos.length < 2) return [text];
    return combos.flatMap((combo) => splitVariants(`${base}, ${combo.join(", ")}`));
  }

  // No comma before slash → adjective/noun variant
  // "Smažený vepřový/ kuřecí řízek, kaše"
  //   stem     = "Smažený "
  //   leftAdj  = "vepřový"
  //   rightPhr = "kuřecí řízek" (until next comma)
  //   shared   = " řízek"        (everything after first word of rightPhr)
  //   remainder= ", kaše"
  const beforeSlash = text.slice(0, firstSlash);
  const lastSpaceBefore = beforeSlash.lastIndexOf(" ");
  const stem = lastSpaceBefore === -1 ? "" : beforeSlash.slice(0, lastSpaceBefore + 1);
  const leftAdj = lastSpaceBefore === -1 ? beforeSlash : beforeSlash.slice(lastSpaceBefore + 1);

  const afterSlash = text.slice(firstSlash + 1).trimStart();
  const nextComma = afterSlash.indexOf(",");
  const rightPhrase = nextComma === -1 ? afterSlash : afterSlash.slice(0, nextComma);
  const remainder = nextComma === -1 ? "" : afterSlash.slice(nextComma);

  // Shared suffix = words after first word of rightPhrase
  // e.g. "kuřecí řízek" → rightFirst="kuřecí", shared=" řízek"
  const firstSpaceInRight = rightPhrase.indexOf(" ");
  const sharedSuffix =
    firstSpaceInRight === -1 ? "" : rightPhrase.slice(firstSpaceInRight);

  const item1 = (stem + leftAdj + sharedSuffix + remainder).trim();
  const item2 = (stem + rightPhrase + remainder).trim();

  return [...splitVariants(item1), ...splitVariants(item2)];
}

function expandVariants(
  code: string,
  name: string,
  allergens: string
): Array<{ code: string; name: string; allergens: string }> {
  return splitVariants(name).map((n) => ({ code, name: n, allergens }));
}

export function parseMenuText(rawText: string): ParseResult {
  const lines = joinContinuationLines(rawText.split("\n"));
  const weeks: ParsedMenuItem[][] = [];
  let weekStart: string | null = null;
  let currentDay: string | null = null;
  let lastDayIndex = -1;

  for (const line of lines) {
    if (shouldSkip(line)) continue;

    const header = line.match(DAY_HEADER);
    if (header) {
      // Stránka může začínat i čtvrtkem. Nový týden značí návrat na začátek
      // pracovního týdne, nikoliv zlom stránky.
      const dayIndex = Object.keys(DEN_MAP).indexOf(header[1]);
      if (!weeks.length || dayIndex < lastDayIndex || (dayIndex === 0 && lastDayIndex === 0)) weeks.push([]);
      lastDayIndex = dayIndex;
      currentDay = DEN_MAP[header[1]];
      if (header[2]) {
        const monday = mondayOf(Number(header[4]), Number(header[3]), Number(header[2]));
        if (!monday || (weekStart && monday !== menuDate(weekStart, (weeks.length - 1) * 7))) {
          return { weekStart: null, weeks: [], rawTextPreview: rawText.slice(0, 1000) };
        }
        weekStart ??= menuDate(monday, -(weeks.length - 1) * 7);
      }
      continue;
    }

    if (!currentDay) continue;
    const items = weeks[weeks.length - 1];

    if (line.includes("Zavřeno")) {
      items.push({ day: currentDay, type: "Jídlo", code: "-", name: "Zavřeno", allergens: "" });
      continue;
    }

    let m = line.match(/^([AB])\s+(.+)$/);
    if (m) {
      const { name, allergens } = extractAllergens(m[2]);
      // Soups don't have variants worth splitting
      items.push({ day: currentDay, type: "Polévka", code: m[1], name, allergens });
      continue;
    }

    m = line.match(/^(\d+)\s+(.+)$/);
    if (m) {
      const { name: cleaned, allergens } = extractAllergens(m[2]);
      const expanded = expandVariants(m[1], normalizeCommaAlts(cleaned), allergens);
      for (const variant of expanded) {
        items.push({ day: currentDay, type: "Jídlo", code: variant.code, name: variant.name, allergens: variant.allergens });
      }
    }
  }

  return {
    weekStart: weekStart ?? parseWeekStart(rawText),
    weeks: weeks.every((items) => items.length > 0) ? weeks : [],
    rawTextPreview: rawText.slice(0, 1000),
  };
}
