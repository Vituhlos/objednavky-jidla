"use client";

import { useRef, useState } from "react";
import MIcon from "../MIcon";
import { PreviewTable } from "./PreviewTable";
import { countWord } from "@/lib/format";
import type { MenuWeek } from "@/app/jidelnicek/page";
import { hasWeekConflict, menuWeekLabel } from "@/lib/menu-weeks";
import { previewWeeks, type MenuImportState } from "./useMenuImport";

interface MenuImportDialogProps {
  isOpen: boolean;
  state: MenuImportState;
  weeks: MenuWeek[];
  isPending: boolean;
  onClose: () => void;
  onFiles: (files: FileList) => void;
  onRetry: () => void;
  onSelectWeek: (index: number, weekStart: string) => void;
  onConfirm: () => void;
}

/**
 * Import jídelníčku z PDF.
 *
 * Fáze jsou stavy jednoho dialogu, ne samostatná okna — uživatel neztrácí
 * kontext mezi nahráním a potvrzením. Náhled desítek položek si bere širší
 * sheet než samotný výběr souboru.
 *
 * Stav přetahování a odkaz na skrytý `input[type=file]` patří sem, ne
 * koordinátorovi: mimo tenhle dialog nemají co dělat.
 */
export function MenuImportDialog({
  isOpen,
  state,
  weeks,
  isPending,
  onClose,
  onFiles,
  onRetry,
  onSelectWeek,
  onConfirm,
}: MenuImportDialogProps) {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;
  const targets = state.phase === "preview" ? state.documents.flatMap(previewWeeks) : [];
  const conflict = hasWeekConflict(targets);
  const replaced = targets.filter(({ weekStart }) => weeks.some(
    (week) => week.weekStart === weekStart && week.hasMenu
  ));

  return (
    <div className="modal-overlay" onClick={state.phase === "saving" ? undefined : onClose}>
      <div
        className={`modal-sheet${state.phase === "preview" ? " !w-full sm:!w-[760px]" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-sheet__header">
          <h3 className="modal-sheet__title" id="import-modal-title">
            {state.phase === "preview" ? "Náhled importu" : "Importovat PDF jídelníčku"}
          </h3>
          <button
            aria-label="Zavřít"
            disabled={state.phase === "saving"}
            className="w-11 h-11 rounded-full glass-btn inline-flex items-center justify-center text-stone-500 font-bold"
            onClick={onClose}
            type="button"
          >
            <MIcon name="close" size={16} />
          </button>
        </div>
        <div className="modal-sheet__body">
          {state.phase === "select" && (
            <>
              <button
                type="button"
                className={`w-full flex flex-col items-center gap-3 p-8 rounded-2xl border-2 border-dashed cursor-pointer transition ${isDragging ? "border-amber-400 bg-amber-50/50" : "border-white/50 glass-soft"}`}
                onClick={() => fileInputRef.current?.click()}
                onDragLeave={() => setIsDragging(false)}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDrop={(e) => { e.preventDefault(); setIsDragging(false); onFiles(e.dataTransfer.files); }}
              >
                <MIcon name="upload_file" size={32} style={{ color: "#D97706" }} />
                <span className="text-[13px] text-stone-600">Přetáhněte sem jedno nebo více PDF nebo klikněte pro výběr</span>
              </button>
              <input accept=".pdf" multiple onChange={(e) => { if (e.target.files) onFiles(e.target.files); }} ref={fileInputRef} hidden type="file" />
              <p className="text-[12px] text-stone-500 text-center">Dvoutýdenní jídelníček se rozdělí automaticky.</p>
            </>
          )}
          {state.phase === "uploading" && <p role="status">Načítám jídelníčky…</p>}
          {state.phase === "error" && (
            <div role="alert" className="p-4 rounded-2xl bg-red-50 border border-red-200 text-[13px] text-red-700">
              <strong>Chyba:</strong> {state.message}
              <button className="ml-3 text-[12px] font-semibold text-red-600 underline" onClick={onRetry} type="button">Zkusit znovu</button>
            </div>
          )}
          {state.phase === "preview" && (
            <>
              {state.documents.map((doc, index) => {
                const options = weeks.map((week) => week.weekStart);
                if (doc.result.weekStart && !options.includes(doc.result.weekStart)) options.push(doc.result.weekStart);
                return (
                  <section key={index} className="space-y-2 text-[13px] text-stone-700">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <strong className="break-all">{doc.filename}</strong>
                      <label className="flex flex-wrap items-center gap-2 text-[12px]">
                        {doc.result.weeks.length > 1 ? "První týden" : "Uložit na týden"}
                        <select
                          className="modal-select !w-auto max-w-full"
                          value={doc.target}
                          onChange={(event) => onSelectWeek(index, event.target.value)}
                        >
                          {options.sort().map((start) => (
                            <option key={start} value={start}>{menuWeekLabel(start)}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {!doc.result.weekStart && <p role="alert">Datum se nepodařilo rozpoznat. Zkontrolujte vybraný týden.</p>}
                    {previewWeeks(doc).map(({ weekStart, items }, i) => (
                      <details key={i} open={targets.length === 1} className="glass-soft rounded-2xl px-3">
                        <summary className="cursor-pointer py-3">
                          <strong>{menuWeekLabel(weekStart)}</strong> · {countWord(items.length, "položka", "položky", "položek")}
                        </summary>
                        <div className="pb-3"><PreviewTable items={items} /></div>
                      </details>
                    ))}
                  </section>
                );
              })}
              {conflict ? (
                <p role="alert" className="text-[13px] text-red-700">Dvě PDF míří na stejný týden. Změňte výběr týdne.</p>
              ) : replaced.length > 0 && (
                <p role="status" className="text-[13px] text-amber-800">
                  Import přepíše nabídku na {replaced.map(({ weekStart }) => menuWeekLabel(weekStart)).join(", ")}.
                </p>
              )}
            </>
          )}
          {state.phase === "saving" && (
            <p className="text-[13px] text-stone-500 text-center py-4">Ukládám jídelníček…</p>
          )}
        </div>
        {state.phase === "preview" && (
          <div className="modal-sheet__footer">
            <button className="modal-btn modal-btn--secondary" onClick={onClose} type="button">Zrušit</button>
            <button className="modal-btn modal-btn--primary" disabled={isPending || conflict} onClick={onConfirm} type="button">
              {isPending ? "Ukládám…" : targets.length === 1 ? "Uložit jídelníček" : `Uložit ${countWord(targets.length, "týden", "týdny", "týdnů")}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
