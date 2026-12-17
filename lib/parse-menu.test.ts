import { describe, expect, it } from "vitest";
import { parseMenuText } from "./parse-menu";
import { assignMenuWeeks, menuWeekLabel } from "./menu-weeks";

describe("Import jídelníčku LIMA", () => {
  it("rozdělí datované dny přes Nový rok a zachová varianty, alergeny a zavřeno", () => {
    const parsed = parseMenuText(`Týden 21.12. – 1.1. 2027
Pondělí 21.12.2026
A Frankfurtská s párečky (1a,3,7,9)
Úterý 22.12.2026
1 Kuřecí čína, rýže/ hranolky (1a/b,3,7)
Středa 23.12.2026
Zavřeno
Čtvrtek 24.12.2026
Zavřeno
Pátek 25.12.2026
Zavřeno
Alergeny: 1. Lepek
Pondělí 28.12.2026
2 Hovězí na česneku, houskový knedlík/ rýže 1a/b,3,7)
Úterý 29.12.2026
1 Rizoto, sýr
Středa 30.12.2026
Zavřeno
Čtvrtek 31.12.2026
Zavřeno
Pátek 1.1.2027
Zavřeno
Saláty a kompoty:
150g: salát`);
    expect(parsed.weekStart).toBe("2026-12-21");
    const weeks = assignMenuWeeks(parsed.weekStart!, parsed.weeks);
    expect(weeks.map((w) => w.weekStart)).toEqual(["2026-12-21", "2026-12-28"]);
    expect(weeks[0].items[0]).toMatchObject({ day: "Po", type: "Polévka", name: "Frankfurtská s párečky" });
    expect(weeks[1].items[1]).toMatchObject({ name: "Hovězí na česneku, rýže", allergens: "1,3,7" });
    for (const week of weeks) {
      expect(week.items).toHaveLength(6);
      expect(week.items.filter((i) => i.name === "Zavřeno").map((i) => i.day)).toEqual(["St", "Čt", "Pá"]);
    }
    expect(menuWeekLabel(weeks[1].weekStart)).toBe("28. 12. 2026 – 1. 1. 2027");
  });

  it.each([
    ["4 - 8. 1. 2027", "2027-01-04"],
    ["4.-8.5.2026", "2026-05-04"],
    ["30.3. - 3. 4. 2026", "2026-03-30"],
    ["21.12. – 1.1. 2027", "2026-12-21"],
    ["28.12.2026–1.1.2027", "2026-12-28"],
    ["28.-1.01.2027", "2026-12-28"],
  ])("čte rozsah %s a spojí stránky téhož týdne", (range, monday) => {
    const parsed = parseMenuText(`Týden ${range}\nStředa\n1 Guláš\nAlergeny: 1. Lepek\nČtvrtek\nA Vývar`);
    expect(parsed.weekStart).toBe(monday);
    expect(parsed.weeks).toHaveLength(1);
    expect(parsed.weeks[0].map((i) => i.day)).toEqual(["St", "Čt"]);
  });

  it("bez dat oddělí opakované týdny a posune je společně", () => {
    const parsed = parseMenuText("Pondělí\n1 Řízek\nPátek\nZavřeno\nPondělí\n1 Špíz");
    expect(parsed.weekStart).toBeNull();
    const weeks = assignMenuWeeks("2027-03-22", parsed.weeks);
    expect(weeks.map((w) => w.weekStart)).toEqual(["2027-03-22", "2027-03-29"]);
  });
});
