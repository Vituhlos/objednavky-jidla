import { countWord } from "./format";
import { ImapFlow } from "imapflow";
import pdfParse from "pdf-parse";
import { resolve4 } from "dns/promises";
import { getSettings } from "./settings";
import { parseMenuText } from "./parse-menu";
import { assignMenuWeeks, type ImportWeek } from "./menu-weeks";
import { saveMenuImport } from "./menu-import";
import { logAudit } from "./audit";

export interface ImapCheckResult {
  found: boolean;
  weekLabel?: string;
  weekStart?: string;
  itemCount?: number;
  error?: string;
}

interface BodyNode {
  type?: string;
  disposition?: string;
  dispositionParameters?: { filename?: string };
  parameters?: { name?: string };
  part?: string;
  childNodes?: BodyNode[];
}

function findPdfParts(node: BodyNode): BodyNode[] {
  const filename = node.dispositionParameters?.filename ?? node.parameters?.name ?? "";
  if (node.type === "application/pdf" || filename.toLowerCase().endsWith(".pdf")) return [node];
  return node.childNodes?.flatMap(findPdfParts) ?? [];
}

export async function checkImapForMenu(): Promise<ImapCheckResult> {
  const s = getSettings();

  if (s.imapEnabled !== "true") return { found: false, error: "IMAP není zapnuto." };
  if (!s.imapHost || !s.imapUser || !s.imapPass) return { found: false, error: "IMAP přihlašovací údaje nejsou nastaveny." };

  // Vynutíme IPv4 — imapflow jinak zkouší IPv6 první, které na Unraidu nefunguje
  let resolvedHost = s.imapHost;
  try {
    const [ipv4] = await resolve4(s.imapHost);
    resolvedHost = ipv4;
    console.log(`[imap] Připojuji na ${ipv4} (${s.imapHost})`);
  } catch (e) {
    console.warn(`[imap] DNS resolve4 selhalo: ${e instanceof Error ? e.message : e}`);
  }

  const client = new ImapFlow({
    host: resolvedHost,
    port: parseInt(s.imapPort) || 993,
    secure: true,
    auth: { user: s.imapUser, pass: s.imapPass },
    logger: false,
    tls: { servername: s.imapHost },
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    socketTimeout: 60000,
  });

  try {
    await client.connect();

    const lock = await client.getMailboxLock("INBOX");
    try {
      const searchQuery: Record<string, unknown> = { seen: false };
      if (s.imapSender) searchQuery.from = s.imapSender;

      const uids = (await client.search(
        searchQuery as Parameters<typeof client.search>[0],
        { uid: true }
      )) as number[] | false;

      const uidList = uids || [];
      console.log(`[imap] Nalezeno ${uidList.length} nepřečtených mailů.`);

      if (uidList.length === 0) return { found: false };

      // Projdeme maily a hledáme PDF přílohu
      for (const uid of uidList) {
        const msgInfo = await client.fetchOne(
          String(uid),
          { uid: true, envelope: true, bodyStructure: true },
          { uid: true }
        );
        if (!msgInfo || !msgInfo.bodyStructure) continue;

        const subject = (msgInfo as { envelope?: { subject?: string } }).envelope?.subject ?? "(bez předmětu)";
        console.log(`[imap] Kontroluji mail UID ${uid}: ${subject}`);

        const weeks: (ImportWeek & { pdf: Buffer })[] = [];
        for (const part of findPdfParts(msgInfo.bodyStructure as unknown as BodyNode)) {
          const { content } = await client.download(String(uid), part.part ?? "1", { uid: true });
          const chunks: Buffer[] = [];
          for await (const chunk of content) chunks.push(chunk);
          const pdf = Buffer.concat(chunks);
          const parsed = parseMenuText((await pdfParse(pdf)).text);
          if (!parsed.weekStart || !parsed.weeks.length) continue;
          for (const week of assignMenuWeeks(parsed.weekStart, parsed.weeks)) {
            weeks.push({ ...week, pdf });
          }
        }
        if (!weeks.length) continue;
        const result = saveMenuImport(weeks);

        // Označíme jako přečtený
        await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });

        logAudit({ action: "menu_imap_import", details: `Import z e-mailu: ${result.weekLabel} (${countWord(result.itemCount, "položka", "položky", "položek")})` });
        return { found: true, ...result };
      }

      return { found: false };

    } finally {
      lock.release();
    }

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[imap] Chyba:", msg);
    return { found: false, error: msg };
  } finally {
    try { await client.logout(); } catch { /* ignore */ }
  }
}
