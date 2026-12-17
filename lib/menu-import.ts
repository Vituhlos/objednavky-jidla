import fs from "fs";
import path from "path";
import { z } from "zod";
import { getDb } from "./db";
import { setMenuForWeek } from "./menu";
import { hasWeekConflict, menuWeekLabel, type ImportWeek } from "./menu-weeks";

const uploadSchema = z.array(z.object({
  weekStart: z.iso.date().refine((iso) => new Date(`${iso}T12:00:00`).getDay() === 1),
  tmpPdfName: z.string().regex(/^tmp_\d+_[a-z0-9]{1,6}\.pdf$/).optional(),
  items: z.array(z.object({
    day: z.enum(["Po", "Út", "St", "Čt", "Pá"]),
    type: z.enum(["Polévka", "Jídlo"]),
    code: z.string(),
    name: z.string().min(1),
    allergens: z.string(),
  })).min(1),
})).min(1);

export function confirmMenuUpload(input: (ImportWeek & { tmpPdfName?: string })[]) {
  const weeks = uploadSchema.parse(input);
  return saveMenuImport(weeks.map(({ tmpPdfName, ...week }) => ({ ...week, pdf: tmpPdfName })));
}

// Web předává jméno dočasné kopie, IMAP přímo obsah přílohy.
export function saveMenuImport(weeks: (ImportWeek & { pdf?: string | Buffer })[]) {
  if (!weeks.length || hasWeekConflict(weeks)) throw new Error("Chybějící nebo duplicitní týden jídelníčku.");
  const sorted = [...weeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  getDb().transaction(() => {
    for (const { weekStart, items } of sorted) {
      setMenuForWeek(weekStart, menuWeekLabel(weekStart), items);
    }
  })();

  // Originál je ke stažení u každého týdne. Dočasný soubor smažeme až po
  // zkopírování všech týdnů, aby zůstal dostupný i pro druhou stránku.
  const dir = path.join(process.cwd(), "data", "pdfs");
  const temporary = new Set<string>();
  for (const { weekStart, pdf } of sorted) {
    if (!pdf) continue;
    try {
      const dest = path.join(dir, `${weekStart}.pdf`);
      if (typeof pdf === "string") {
        const source = path.join(dir, pdf);
        fs.copyFileSync(source, dest);
        temporary.add(source);
      } else {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(dest, pdf);
      }
    } catch (error) {
      console.warn("[menu] PDF jídelníčku se nepodařilo uložit:", error);
    }
  }
  for (const source of temporary) {
    try { fs.unlinkSync(source); } catch (error) { console.warn("[menu] Úklid PDF selhal:", error); }
  }
  return {
    weekStart: sorted[0].weekStart,
    weekLabel: sorted.map((week) => menuWeekLabel(week.weekStart)).join(", "),
    itemCount: sorted.reduce((total, week) => total + week.items.length, 0),
  };
}
