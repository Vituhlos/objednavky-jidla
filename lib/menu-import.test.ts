import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "menu-import-")), "test.db");
const { confirmMenuUpload } = await import("./menu-import");
const { getClosedDates, getFullMenu, getMenuDates } = await import("./menu");
const { getDb } = await import("./db");

const weeks = ["2026-12-21", "2026-12-28", "2027-01-04"].map((weekStart, i) => ({
  weekStart,
  items: [
    { day: "Po", type: "Jídlo" as const, code: "1", name: ["Řízek", "Pečeně", "Rizoto"][i], allergens: "" },
    { day: "St", type: "Jídlo" as const, code: "-", name: "Zavřeno", allergens: "" },
  ],
}));

describe("Uložení jídelníčků", () => {
  it("ukládá jednotlivé týdny odděleně a zavřené dny nenabízí k objednání", () => {
    confirmMenuUpload(weeks.slice(0, 2));
    confirmMenuUpload(weeks.slice(2));
    expect(weeks.map((w) => getFullMenu(w.weekStart).Po.meals[0].name)).toEqual(["Řízek", "Pečeně", "Rizoto"]);
    expect(getMenuDates()).toEqual(weeks.map((w) => w.weekStart));
    expect(getClosedDates().sort()).toEqual(["2026-12-23", "2026-12-30", "2027-01-06"]);
  });

  it("odmítne překryv, neplatný den a cizí soubor", () => {
    expect(() => confirmMenuUpload([weeks[0], weeks[0]])).toThrow();
    expect(() => confirmMenuUpload([{ ...weeks[0], weekStart: "2026-12-22" }])).toThrow();
    expect(() => confirmMenuUpload([{ ...weeks[0], tmpPdfName: "../test.pdf" }])).toThrow();
  });

  it("při selhání druhého týdne vrátí i změny prvního", () => {
    const db = getDb();
    db.exec(`CREATE TRIGGER fail_second BEFORE INSERT ON menu_items
      WHEN NEW.week_start = '2027-02-08' BEGIN SELECT RAISE(ABORT, 'test rollback'); END`);
    expect(() => confirmMenuUpload([
      { ...weeks[0], weekStart: "2027-02-01" },
      { ...weeks[1], weekStart: "2027-02-08" },
    ])).toThrow("test rollback");
    expect(getFullMenu("2027-02-01")).toEqual({});
  });
});

describe("Záložky jídelníčku", () => {
  it("odliší možnosti importu od uložených nabídek a po smazání záložku skryje", async () => {
    const { getMenuWeekOptions, addMenuItem, deleteMenuItem, closeDay, deleteMenuForWeek } = await import("./menu");
    const { addClosure } = await import("./closures");
    const current = "2028-01-03";
    const options = () => getMenuWeekOptions(current);
    const tabs = () => options().filter((week) => week.hasMenu).map((week) => week.weekStart);
    closeDay("Po", current);
    addClosure("2028-01-10", "2028-01-14", "Dovolená");
    expect(options().map((w) => w.weekStart)).toEqual([current, "2028-01-10", "2028-01-17", "2028-01-24"]);
    expect(tabs()).toEqual([]);
    const item = addMenuItem({ weekStart: "2028-01-24", day: "St", name: "Rizoto", code: "1", type: "Jídlo", price: 110 });
    expect(tabs()).toEqual(["2028-01-24"]);
    deleteMenuItem(item.id);
    expect(tabs()).toEqual([]);
    confirmMenuUpload([{ ...weeks[0], weekStart: "2028-01-17" }, { ...weeks[1], weekStart: "2028-01-24" }]);
    expect(tabs()).toEqual(["2028-01-17", "2028-01-24"]);
    deleteMenuForWeek("2028-01-17");
    expect(tabs()).toEqual(["2028-01-24"]);
  });
});
