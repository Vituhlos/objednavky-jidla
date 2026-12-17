"use client";

import { useCallback, useRef, useState } from "react";
import { actionConfirmMenuImport } from "@/app/actions";
import type { ParseResult } from "@/lib/parse-menu";
import { assignMenuWeeks, hasWeekConflict } from "@/lib/menu-weeks";

interface MenuDocument {
  filename: string;
  result: ParseResult;
  target: string;
}

export type MenuImportState =
  | { phase: "idle" | "select" | "uploading" | "saving" }
  | { phase: "preview"; documents: MenuDocument[] }
  | { phase: "error"; message: string };

interface UseMenuImportOptions {
  activeWeekStart: string;
  startTransition: (callback: () => void | Promise<void>) => void;
  onImported: (weekStart: string) => void;
}

export function previewWeeks({ result, target }: MenuDocument) {
  return assignMenuWeeks(target, result.weeks).map((week) => ({ ...week, tmpPdfName: result.tmpPdfName }));
}

export function useMenuImport({ activeWeekStart, startTransition, onImported }: UseMenuImportOptions) {
  const [importState, setImportState] = useState<MenuImportState>({ phase: "idle" });
  const upload = useRef<AbortController | null>(null);
  const openImport = useCallback(() => setImportState({ phase: "select" }), []);
  const closeImport = useCallback(() => {
    upload.current?.abort();
    setImportState({ phase: "idle" });
  }, []);

  const handleFiles = async (files: FileList) => {
    const selected = Array.from(files);
    if (!selected.length) return;
    if (selected.some((file) => !file.name.toLowerCase().endsWith(".pdf"))) {
      setImportState({ phase: "error", message: "Vyberte pouze soubory PDF." });
      return;
    }

    const controller = new AbortController();
    upload.current = controller;
    setImportState({ phase: "uploading" });
    try {
      const documents: MenuDocument[] = [];
      for (const file of selected) {
        const body = new FormData();
        body.append("file", file);
        const response = await fetch("/api/menu/import", { method: "POST", body, signal: controller.signal });
        const result = await response.json() as ParseResult & { error?: string };
        if (!response.ok) {
          setImportState({ phase: "error", message: `${file.name} – ${result.error ?? "PDF nelze načíst."}` });
          return;
        }
        documents.push({ filename: file.name, result, target: result.weekStart ?? activeWeekStart });
      }
      if (!controller.signal.aborted) setImportState({ phase: "preview", documents });
    } catch {
      if (!controller.signal.aborted) setImportState({ phase: "error", message: "Síťová chyba. Zkuste to znovu." });
    }
  };

  const selectWeek = (index: number, target: string) => {
    if (importState.phase !== "preview") return;
    const documents = importState.documents.map((doc, i) => i === index ? { ...doc, target } : doc);
    setImportState({ phase: "preview", documents });
  };

  const confirmImport = () => {
    if (importState.phase !== "preview") return;
    const weeks = importState.documents.flatMap(previewWeeks);
    if (hasWeekConflict(weeks)) return;
    setImportState({ phase: "saving" });
    startTransition(async () => {
      try {
        await actionConfirmMenuImport(weeks);
        setImportState({ phase: "idle" });
        onImported(weeks.map((week) => week.weekStart).sort()[0]);
      } catch {
        setImportState({ phase: "error", message: "Uložení se nezdařilo. Zkontrolujte jídelníček a zkuste to znovu." });
      }
    });
  };

  return {
    importState,
    isImportOpen: importState.phase !== "idle",
    openImport,
    closeImport,
    retryImport: openImport,
    handleFiles,
    selectWeek,
    confirmImport,
  };
}
