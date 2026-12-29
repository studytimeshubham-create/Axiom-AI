import { randomBytes } from 'node:crypto';
import {
  CommitVoiceActionInputSchema,
  CommitVoiceActionResponseSchema,
  formatPaiseToInr,
  VoiceSubmitInputSchema,
  VoiceTurnResponseSchema,
  type AiProviderId,
  type AppRouteId,
  type CommitVoiceActionInput,
  type CommitVoiceActionResponse,
  type PaymentMode,
  type TtsLanguage,
  type TtsSynthesizeResult,
  type VoiceNavigationAction,
  type VoicePartyCandidate,
  type VoiceProposedAction,
  type VoiceSubmitInput,
  type VoiceToolName,
  type VoiceTurnResponse,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';
import { getSalesSummary } from '../domain/billingService';
import { getGstPeriodReport } from '../domain/gstComplianceService';
import { listItems } from '../domain/inventoryService';
import { getKhataSummary, listParties, recordPayment } from '../domain/khataService';
import { getProfitAndLoss } from '../domain/reportsService';
import { requireActiveWorkspace } from '../domain/workspaceService';
import { RoleForbiddenError, type RoleSessionManager } from '../security/roleGuard';
import type { TTSGateway } from '../tts/ttsGateway';
import type { AIGateway } from './aiGateway';

const TOKEN_TTL_MS = 5 * 60_000; // 5 minutes

interface ParsedAiToolPlan {
  transcript: string;
  language: TtsLanguage;
  tool: VoiceToolName;
  args: Record<string, unknown>;
  replyHint?: string;
}

interface PendingConfirmation {
  token: string;
  expiresAt: number;
  language: TtsLanguage;
  actionType: 'PAYMENT_ENTRY' | 'INVOICE_DRAFT';
  defaultPartyId: string | null;
  defaultDirection: 'IN' | 'OUT';
  defaultAmountPaise: number;
  defaultMode: PaymentMode;
  defaultDocType: 'TAX_INVOICE' | 'BILL_OF_SUPPLY' | 'ESTIMATE';
  defaultNotes: string;
}

function detectLanguage(text: string, preferred?: TtsLanguage): TtsLanguage {
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu-IN'; // Gujarati Unicode block
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN'; // Devanagari Unicode block
  if (preferred) return preferred;
  const lower = text.toLowerCase();
  if (/\b(ketla|ketlu|udhar che|khata batavo|aajnu|jama kar)\b/.test(lower)) return 'gu-IN';
  if (/\b(aaj|kitne|kitna|hue|khata|khate|udhar|jama|dekhao|dikhao|banao|naya|pe|ka|ke|me|karo|kiya)\b/.test(lower)) {
    return 'hi-IN';
  }
  return 'en-IN';
}

function normalizePartyQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['"`.,?!₹]/g, ' ')
    .replace(/\b(ji|bhai|ben|saab|sahab|ka|ke|ki|ko|pe|par|me|mein|na|ne|ni|nu|khata|khate|account|udhar|jama|bill|invoice|dekhao|dikhao|banao|karo)\b/g, ' ')
    .replace(/(ji)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches party candidates across Latin, Devanagari, and Gujarati names.
 * NEVER auto-selects when multiple parties match (e.g. "Ramesh" matching Ramesh Patel & Ramesh Verma).
 */
export function matchPartyCandidates(
  dbCtx: DatabaseContext,
  rawQuery: string,
): VoicePartyCandidate[] {
  const all = listParties(dbCtx, { limit: 500 });
  const cleaned = normalizePartyQuery(rawQuery);
  const rawLower = rawQuery.trim().toLowerCase();
  if (!cleaned && !rawLower) return [];

  const tokens = cleaned.split(' ').filter((t) => t.length >= 2);
  const scored: Array<{ score: number; candidate: VoicePartyCandidate }> = [];

  for (const p of all) {
    const nameLower = p.name.toLowerCase();
    let score = 0;

    if (cleaned && nameLower === cleaned) {
      score = 100;
    } else if (cleaned && nameLower.includes(cleaned)) {
      score = 80;
    } else if (rawLower && nameLower.includes(rawLower)) {
      score = 75;
    } else if (tokens.length > 0 && tokens.every((tok) => nameLower.includes(tok))) {
      score = 60;
    } else if (tokens.length > 0 && tokens.some((tok) => tok.length >= 4 && nameLower.includes(tok))) {
      score = 40;
    }

    if (score > 0) {
      scored.push({
        score,
        candidate: {
          id: p.id,
          name: p.name,
          phone: p.phone,
          partyType: p.partyType,
          currentBalancePaise: p.netBalancePaise,
        },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.candidate.name.localeCompare(b.candidate.name));
  // If we have an exact full-name match (score 100), return just that; otherwise return all top matches
  if (scored.length > 0 && scored[0]!.score === 100) {
    return [scored[0]!.candidate];
  }
  const topScore = scored[0]?.score ?? 0;
  return scored
    .filter((s) => s.score >= Math.max(40, topScore - 20))
    .slice(0, 6)
    .map((s) => s.candidate);
}

/**
 * Deterministic multilingual intent parser (Hindi / Gujarati / Hinglish / English)
 * used as instant offline fallback when no AI key/tunnel is configured yet.
 */
function parseDeterministicCommand(
  transcript: string,
  preferredLang?: TtsLanguage,
): ParsedAiToolPlan {
  const text = transcript.trim();
  const lower = text.toLowerCase();
  const language = detectLanguage(text, preferredLang);

  // Void / Delete attempts (strictly blocked — never allowed via voice)
  if (/\b(void|delete|hatao|mita|cancel bill|reverse)\b/.test(lower)) {
    return { transcript: text, language, tool: 'chatReply', args: { forbiddenAction: 'void' } };
  }

  // Owner-only Profit & Loss / GST liability queries
  if (/\b(profit|loss|p&l|pnl|munafa|nafa|nuksan|nuksaan|net profit)\b/.test(lower)) {
    return { transcript: text, language, tool: 'getProfitSummary', args: {} };
  }
  if (/\b(gst|gstr|tax liability|itc|input tax)\b/.test(lower)) {
    return { transcript: text, language, tool: 'getGstLiabilityEstimate', args: {} };
  }

  // Write proposal: Payment IN (Jama / received) or Payment OUT (diya / paid to supplier)
  const amountMatch = text.match(/(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  const hasJama = /\b(jama|receive|received|mila|mile|aaye|aaya|credit|vasool|jamaa)\b|जमा|જમા/.test(lower);
  const hasPayout = /\b(diya|diye|paid to|pay to|payment out|bheja|chuka|chukaya)\b|दिया|ચૂકવ્યા/.test(lower);

  if (amountMatch && (hasJama || hasPayout)) {
    const numRupees = Number(amountMatch[1]!.replace(/,/g, ''));
    const amountPaise = Math.round(numRupees * 100);
    let mode: PaymentMode = 'CASH';
    if (/\b(upi|gpay|phonepe|paytm|qr)\b/.test(lower)) mode = 'UPI';
    else if (/\b(bank|neft|rtgs|imps|transfer)\b/.test(lower)) mode = 'BANK';
    else if (/\b(cheque|check|chq)\b/.test(lower)) mode = 'CHEQUE';

    const beforeAmount = text.slice(0, amountMatch.index ?? text.length);
    const partyQuery = normalizePartyQuery(beforeAmount) || normalizePartyQuery(text.replace(amountMatch[0], ''));

    return {
      transcript: text,
      language,
      tool: 'proposePaymentEntry',
      args: {
        partyName: partyQuery,
        direction: hasPayout && !hasJama ? 'OUT' : 'IN',
        amountPaise: Math.max(100, amountPaise),
        mode,
        notes: `Voice entry: "${text}"`,
      },
    };
  }

  // Write proposal: New invoice / bill draft
  if (/\b(naya bill|new bill|new invoice|bill banao|invoice banao|create bill|create invoice|estimate banao)\b/.test(lower)) {
    const partyMatch = text.match(/(?:for|naam|of|ka|ke|ko)\s+([a-zA-Z\u0900-\u097F\u0A80-\u0AFF\s]{2,40})/i);
    const cleanedParty = partyMatch ? normalizePartyQuery(partyMatch[1]!) : '';
    return {
      transcript: text,
      language,
      tool: 'proposeInvoiceDraft',
      args: {
        partyName: cleanedParty,
        docType: /\bestimate|quotation\b/.test(lower) ? 'ESTIMATE' : 'TAX_INVOICE',
        notes: `Voice draft: "${text}"`,
      },
    };
  }

  // Navigation: Open Party Khata ("Sharmaji ka khata dekhao")
  if (/\b(khata|ledger)\b/.test(lower) && /\b(dekhao|dikhao|open|show|kholo|batavo|batao)\b/.test(lower)) {
    const partyQuery = normalizePartyQuery(text);
    return {
      transcript: text,
      language,
      tool: 'navigateTo',
      args: { route: 'parties', partyName: partyQuery },
    };
  }

  // Navigation: Bills / Purchases / Low Stock / Settings
  if (/\b(bill|bills|invoice|invoices)\b/.test(lower) && /\b(dekhao|dikhao|open|show|kholo|list)\b/.test(lower)) {
    return {
      transcript: text,
      language,
      tool: 'navigateTo',
      args: { route: 'billing' },
    };
  }
  if (/\b(purchase|purchases|po|supplier bill)\b/.test(lower) && /\b(dekhao|dikhao|open|show|kholo)\b/.test(lower)) {
    return {
      transcript: text,
      language,
      tool: 'navigateTo',
      args: { route: 'purchases' },
    };
  }

  // Read tool: Low stock items
  if (/\b(low stock|kam stock|out of stock|stock kam|khatam|reorder)\b/.test(lower)) {
    return { transcript: text, language, tool: 'getLowStockItems', args: {} };
  }

  // Read tool: Top selling items
  if (/\b(top selling|best selling|sabse zyada|highest selling|top items)\b/.test(lower)) {
    return { transcript: text, language, tool: 'getTopSellingItems', args: {} };
  }

  // Read tool: Sales summary ("Aaj ke total sales kitne hue?")
  if (/\b(sale|sales|bikri|vechan|turnover|revenue|aaj ka|today)\b/.test(lower)) {
    const period = /\b(month|mahine|mahina|this month)\b/.test(lower)
      ? 'month'
      : /\b(total|all|kul)\b/.test(lower) && !/\b(aaj|today)\b/.test(lower)
        ? 'total'
        : 'today';
    return { transcript: text, language, tool: 'getSalesSummary', args: { period } };
  }

  // Read tool: Party balance / Udhar ("Ramesh pe kitna udhar hai?")
  if (/\b(udhar|udhaar|balance|baki|baaki|due|outstanding|lena|dena|khata)\b/.test(lower)) {
    const partyQuery = normalizePartyQuery(
      text.replace(/\b(kitna|kitne|ketla|ketlu|udhar|udhaar|balance|baki|baaki|hai|che|pending|due|outstanding|total|kul|sabka)\b/gi, ' '),
    );
    return { transcript: text, language, tool: 'getPartyBalance', args: { partyName: partyQuery } };
  }

  return {
    transcript: text,
    language,
    tool: 'chatReply',
    args: {},
    replyHint:
      language === 'gu-IN'
        ? 'તમે પૂછી શકો છો: "આજનું કુલ વેચાણ કેટલું થયું?", "રમેશ પર કેટલું ઉધાર છે?", અથવા "રમેશના ખાતામાં 500 જમા કરો".'
        : language === 'hi-IN'
          ? 'Aap pooch sakte hain: "Aaj ke total sales kitne hue?", "Ramesh pe kitna udhar hai?", "Sharmaji ka khata dekhao", ya "Ramesh ke khate me 500 jama karo".'
          : 'Try asking: "Today\'s total sales", "How much udhar on Ramesh?", "Show low stock items", or "Record ₹500 received from Ramesh".',
  };
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export class VoiceOrchestrator {
  private readonly pendingTokens = new Map<string, PendingConfirmation>();
  private readonly nowFn: () => number;

  constructor(
    private readonly dbCtx: DatabaseContext,
    private readonly aiGateway: AIGateway,
    private readonly ttsGateway: TTSGateway,
    private readonly roleSession: RoleSessionManager,
    options: { nowFn?: () => number } = {},
  ) {
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  private hasAnyConfiguredAiProvider(): boolean {
    const cfg = this.aiGateway.getConfig();
    return Boolean(
      (cfg.colab.enabled && cfg.colab.baseUrl) ||
        (cfg.aiStudioFree.enabled && cfg.aiStudioFree.hasApiKey) ||
        (cfg.aiStudioPaid.enabled && cfg.aiStudioPaid.hasApiKey),
    );
  }

  private buildVoiceSystemPrompt(): string {
    const parties = listParties(this.dbCtx, { limit: 40 })
      .map((p) => `${p.name} (${p.partyType})`)
      .join(', ');
    const items = listItems(this.dbCtx, { limit: 30 })
      .map((i) => i.name)
      .join(', ');

    return `You are Axiom AI, a voice accounting assistant for an Indian MSME shop.
Understand Hindi, Gujarati, Hinglish, and Indian English speech or text.
NEVER output SQL. Choose EXACTLY ONE allowed tool and respond ONLY with a JSON object matching:
{
  "transcript": "<exact transcript of what the user said>",
  "language": "hi-IN" | "gu-IN" | "en-IN",
  "tool": "getSalesSummary" | "getPartyBalance" | "getLowStockItems" | "getTopSellingItems" | "getGstLiabilityEstimate" | "getProfitSummary" | "navigateTo" | "proposePaymentEntry" | "proposeInvoiceDraft" | "chatReply",
  "args": { ... }
}
Allowed tool args:
- getSalesSummary: { "period": "today" | "month" | "total" }
- getPartyBalance: { "partyName": "<name or empty for overall khata>" }
- getLowStockItems: {}
- getTopSellingItems: {}
- getGstLiabilityEstimate: {}
- getProfitSummary: {}
- navigateTo: { "route": "dashboard"|"billing"|"parties"|"purchases"|"inventory"|"gst-reports"|"settings", "partyName"?: "<optional>" }
- proposePaymentEntry: { "partyName": "<name>", "direction": "IN"|"OUT", "amountPaise": <integer paise, e.g. 500 rupees = 50000>, "mode": "CASH"|"UPI"|"BANK"|"CHEQUE", "notes"?: "<string>" }
- proposeInvoiceDraft: { "partyName": "<name>", "docType": "TAX_INVOICE"|"BILL_OF_SUPPLY"|"ESTIMATE", "notes"?: "<string>" }
- chatReply: { "reply": "<short helpful reply in user's language>" }

Shop parties hint: ${parties || 'none'}
Shop items hint: ${items || 'none'}`;
  }

  private async planIntent(
    input: VoiceSubmitInput,
  ): Promise<{ plan: ParsedAiToolPlan; providerUsed: AiProviderId | 'local_deterministic' }> {
    const canCallAi = this.hasAnyConfiguredAiProvider();

    if (input.audioBase64 && !canCallAi) {
      throw new Error(
        'No AI provider is configured for voice audio yet. Add your Colab Gemma 4 URL or Google AI Studio API key in Settings -> AI & Voice, or type a command below.',
      );
    }

    if (canCallAi && (input.audioBase64 || input.textTranscript)) {
      try {
        const res = await this.aiGateway.generate(
          {
            systemPrompt: this.buildVoiceSystemPrompt(),
            prompt: input.textTranscript
              ? `User command (active screen: ${input.activeRoute}): ${input.textTranscript}`
              : `Transcribe this Indian shopkeeper voice command (active screen: ${input.activeRoute}) and return the JSON tool call.`,
            audioBase64: input.audioBase64,
            audioMimeType: input.audioMimeType,
            expectJson: true,
            maxTokens: 512,
          },
          'voice',
        );
        const parsed = extractJsonObject(res.text);
        if (parsed && typeof parsed.tool === 'string') {
          const transcript =
            typeof parsed.transcript === 'string' && parsed.transcript.trim()
              ? parsed.transcript.trim()
              : input.textTranscript ?? '';
          const lang: TtsLanguage =
            parsed.language === 'gu-IN' || parsed.language === 'hi-IN' || parsed.language === 'en-IN'
              ? parsed.language
              : detectLanguage(transcript, input.preferredLanguage);
          return {
            providerUsed: res.providerUsed,
            plan: {
              transcript,
              language: lang,
              tool: parsed.tool as VoiceToolName,
              args: (parsed.args as Record<string, unknown>) ?? {},
              replyHint: typeof parsed.reply === 'string' ? parsed.reply : undefined,
            },
          };
        }
      } catch (err) {
        if (!input.textTranscript) {
          throw err;
        }
        // For text commands, gracefully fall back to deterministic local intent parser if cloud AI is offline
      }
    }

    if (!input.textTranscript?.trim()) {
      throw new Error('Please speak a command or type a question.');
    }

    return {
      providerUsed: 'local_deterministic',
      plan: parseDeterministicCommand(input.textTranscript, input.preferredLanguage),
    };
  }

  private async maybeSpeak(
    speak: boolean,
    text: string,
    lang: TtsLanguage,
  ): Promise<TtsSynthesizeResult | null> {
    if (!speak || !text.trim()) return null;
    try {
      return await this.ttsGateway.synthesize({ text, lang });
    } catch {
      return null;
    }
  }

  /**
   * Executes one Voice Assistant turn:
   * - Read & Navigation tools execute immediately (respecting Role PIN boundaries).
   * - Write tools NEVER mutate SQLite; they return a one-time `confirmationToken` + M3 Confirmation Card payload.
   */
  async handleVoiceTurn(rawInput: VoiceSubmitInput): Promise<VoiceTurnResponse> {
    this.roleSession.requireUnlocked();
    const input = VoiceSubmitInputSchema.parse(rawInput);
    const startMs = this.nowFn();

    const { plan, providerUsed } = await this.planIntent(input);
    const lang = plan.language;
    const args = plan.args;

    let replyText = '';
    let navigationAction: VoiceNavigationAction | null = null;
    let proposedAction: VoiceProposedAction | null = null;
    let toolExecuted: VoiceToolName | null = plan.tool;

    switch (plan.tool) {
      case 'getSalesSummary': {
        const s = getSalesSummary(this.dbCtx);
        const period = String(args.period ?? 'today');
        if (period === 'month') {
          replyText =
            lang === 'gu-IN'
              ? `આ મહિનાનું કુલ વેચાણ ${formatPaiseToInr(s.monthSalesPaise)} છે (કુલ બાકી ${formatPaiseToInr(s.totalUnpaidPaise)}).`
              : lang === 'hi-IN'
                ? `Is mahine ki kul bikri ${formatPaiseToInr(s.monthSalesPaise)} hai. Kul baki ${formatPaiseToInr(s.totalUnpaidPaise)} hai.`
                : `This month's total sales are ${formatPaiseToInr(s.monthSalesPaise)}, with ${formatPaiseToInr(s.totalUnpaidPaise)} unpaid.`;
        } else if (period === 'total') {
          replyText =
            lang === 'gu-IN'
              ? `કુલ ${s.totalInvoicesCount} બિલમાં કુલ વેચાણ ${formatPaiseToInr(s.totalSalesPaise)} છે.`
              : lang === 'hi-IN'
                ? `Kul ${s.totalInvoicesCount} bills mein total sales ${formatPaiseToInr(s.totalSalesPaise)} hui hai.`
                : `Total sales across ${s.totalInvoicesCount} invoices are ${formatPaiseToInr(s.totalSalesPaise)}.`;
        } else {
          replyText =
            lang === 'gu-IN'
              ? `આજનું કુલ વેચાણ ${formatPaiseToInr(s.todaySalesPaise)} થયું છે. આ મહિનાનું કુલ વેચાણ ${formatPaiseToInr(s.monthSalesPaise)} છે.`
              : lang === 'hi-IN'
                ? `Aaj ke total sales ${formatPaiseToInr(s.todaySalesPaise)} hue hain. Is mahine ka total ${formatPaiseToInr(s.monthSalesPaise)} hai.`
                : `Today's total sales are ${formatPaiseToInr(s.todaySalesPaise)}. This month's total is ${formatPaiseToInr(s.monthSalesPaise)}.`;
        }
        break;
      }

      case 'getPartyBalance': {
        const query = String(args.partyName ?? '').trim();
        if (!query) {
          const ks = getKhataSummary(this.dbCtx);
          replyText =
            lang === 'hi-IN'
              ? `Kul Lena Hai (Receivable) ${formatPaiseToInr(ks.totalReceivablePaise)} hai aur Dena Hai (Payable) ${formatPaiseToInr(ks.totalPayablePaise)} hai.`
              : lang === 'gu-IN'
                ? `કુલ લેણા ${formatPaiseToInr(ks.totalReceivablePaise)} અને કુલ દેવા ${formatPaiseToInr(ks.totalPayablePaise)} છે.`
                : `Total Receivables are ${formatPaiseToInr(ks.totalReceivablePaise)} and Total Payables are ${formatPaiseToInr(ks.totalPayablePaise)}.`;
          break;
        }

        const candidates = matchPartyCandidates(this.dbCtx, query);
        if (candidates.length === 0) {
          replyText =
            lang === 'hi-IN'
              ? `"${query}" naam ki koi party Khata mein nahi mili.`
              : `No party matching "${query}" was found in Khata.`;
        } else if (candidates.length === 1) {
          const p = candidates[0]!;
          const abs = formatPaiseToInr(Math.abs(p.currentBalancePaise));
          const side =
            p.currentBalancePaise > 0
              ? 'udhar (Lena Hai)'
              : p.currentBalancePaise < 0
                ? 'payable (Dena Hai)'
                : 'settled (₹0)';
          replyText =
            lang === 'gu-IN'
              ? `${p.name} નો ખાતા બેલેન્સ ${abs} (${side}) છે.`
              : lang === 'hi-IN'
                ? `${p.name} par ${abs} ${side} hai.`
                : `${p.name} has a balance of ${abs} (${side}).`;
          navigationAction = { route: 'parties', partyId: p.id };
        } else {
          const listStr = candidates
            .map((c) => `${c.name}: ${formatPaiseToInr(Math.abs(c.currentBalancePaise))}`)
            .join(', ');
          replyText =
            lang === 'hi-IN'
              ? `"${query}" naam se ${candidates.length} parties mili hain: ${listStr}.`
              : `Found ${candidates.length} parties matching "${query}": ${listStr}.`;
        }
        break;
      }

      case 'getLowStockItems': {
        const lowItems = listItems(this.dbCtx, { lowStockOnly: true, limit: 10 });
        if (lowItems.length === 0) {
          replyText =
            lang === 'hi-IN'
              ? 'Abhi koi bhi item low stock mein nahi hai.'
              : 'All inventory items are currently above their low-stock thresholds.';
        } else {
          const names = lowItems
            .slice(0, 4)
            .map((i) => `${i.name} (${i.currentStockMilli / 1000} ${i.unit})`)
            .join(', ');
          replyText =
            lang === 'hi-IN'
              ? `${lowItems.length} items low stock mein hain: ${names}.`
              : `${lowItems.length} items are low in stock: ${names}.`;
          navigationAction = { route: 'inventory' };
        }
        break;
      }

      case 'getTopSellingItems': {
        const ws = requireActiveWorkspace(this.dbCtx);
        const rows = this.dbCtx.sqlite
          .prepare<[string], { description: string; total_paise: number }>(
            `SELECT dl.description, SUM(dl.line_total_paise) AS total_paise
             FROM document_lines dl
             INNER JOIN documents d ON d.id = dl.document_id
             WHERE d.workspace_id = ? AND d.doc_type IN ('TAX_INVOICE', 'BILL_OF_SUPPLY') AND d.status != 'VOIDED'
             GROUP BY dl.description
             ORDER BY total_paise DESC
             LIMIT 3`,
          )
          .all(ws.id);
        if (rows.length === 0) {
          replyText = 'No sales items recorded yet.';
        } else {
          const summary = rows
            .map((r, i) => `${i + 1}. ${r.description} (${formatPaiseToInr(r.total_paise)})`)
            .join(', ');
          replyText =
            lang === 'hi-IN'
              ? `Top selling items hain: ${summary}.`
              : `Top selling items are: ${summary}.`;
        }
        break;
      }

      case 'getProfitSummary': {
        // Strictly Owner-Only! Staff CANNOT access Profit & Loss via Voice!
        this.roleSession.requireOwnerRole('view Profit & Loss summary via Voice Assistant');
        const pnl = getProfitAndLoss(this.dbCtx, {});
        replyText =
          lang === 'hi-IN'
            ? `Is mahine ka Net Profit ${formatPaiseToInr(pnl.netProfitPaise)} hai (Sales ${formatPaiseToInr(pnl.netSalesRevenuePaise)}, Expenses ${formatPaiseToInr(pnl.operatingExpensesPaise)}).`
            : `This month's Net Profit is ${formatPaiseToInr(pnl.netProfitPaise)} (Revenue ${formatPaiseToInr(pnl.netSalesRevenuePaise)}, Expenses ${formatPaiseToInr(pnl.operatingExpensesPaise)}).`;
        break;
      }

      case 'getGstLiabilityEstimate': {
        // Strictly Owner-Only!
        this.roleSession.requireOwnerRole('view GST liability estimates via Voice Assistant');
        const now = new Date();
        const rep = getGstPeriodReport(this.dbCtx, {
          year: now.getFullYear(),
          month: now.getMonth() + 1,
        });
        const netTotalPaise = Math.round(rep.gstr3b.net_tax_payable.total_payable * 100);
        replyText =
          lang === 'hi-IN'
            ? `Is mahine ka anumanit Net GST Payable ${formatPaiseToInr(netTotalPaise)} hai.`
            : `Estimated Net GST Payable for this month is ${formatPaiseToInr(netTotalPaise)}.`;
        break;
      }

      case 'navigateTo': {
        const route = (args.route as AppRouteId) ?? 'dashboard';
        if ((route === 'gst-reports' || route === 'settings') && this.roleSession.getActiveRole() === 'STAFF') {
          this.roleSession.requireOwnerRole(`open ${route} via Voice Assistant`);
        }
        let partyId: string | null = null;
        let matchedName = '';
        if (route === 'parties' && typeof args.partyName === 'string' && args.partyName.trim()) {
          const matches = matchPartyCandidates(this.dbCtx, args.partyName);
          if (matches.length >= 1) {
            partyId = matches[0]!.id;
            matchedName = matches[0]!.name;
          }
        }
        navigationAction = {
          route,
          partyId,
          searchQuery: typeof args.searchQuery === 'string' ? args.searchQuery : null,
        };
        replyText = matchedName
          ? lang === 'hi-IN'
            ? `${matchedName} ka khata khol raha hoon.`
            : `Opening ${matchedName}'s Khata.`
          : lang === 'hi-IN'
            ? `${route} screen khol raha hoon.`
            : `Navigating to ${route}.`;
        break;
      }

      case 'proposePaymentEntry': {
        const direction = args.direction === 'OUT' ? 'OUT' : 'IN';
        if (direction === 'OUT') {
          this.roleSession.requireOwnerRole('record outgoing supplier payouts via Voice Assistant');
        }
        const partyQuery = String(args.partyName ?? '').trim();
        const amountPaise = Math.max(
          100,
          Math.round(Number(args.amountPaise ?? Number(args.amountRupees ?? 0) * 100) || 0),
        );
        const mode: PaymentMode =
          args.mode === 'UPI' || args.mode === 'BANK' || args.mode === 'CHEQUE' ? args.mode : 'CASH';
        const candidates = matchPartyCandidates(this.dbCtx, partyQuery);
        const exactSingle = candidates.length === 1 ? candidates[0]! : null;
        const requiresDisambiguation = candidates.length !== 1;

        const now = this.nowFn();
        const token = `vtok_${randomBytes(24).toString('hex')}`;
        const expiresAt = now + TOKEN_TTL_MS;

        this.pendingTokens.set(token, {
          token,
          expiresAt,
          language: lang,
          actionType: 'PAYMENT_ENTRY',
          defaultPartyId: exactSingle?.id ?? null,
          defaultDirection: direction,
          defaultAmountPaise: amountPaise,
          defaultMode: mode,
          defaultDocType: 'TAX_INVOICE',
          defaultNotes: String(args.notes ?? `Voice entry: ${plan.transcript}`),
        });

        proposedAction = {
          confirmationToken: token,
          expiresAt,
          actionType: 'PAYMENT_ENTRY',
          requiresDisambiguation,
          summaryTitle:
            direction === 'IN'
              ? `Receive ${formatPaiseToInr(amountPaise)} Jama (${mode})`
              : `Pay ${formatPaiseToInr(amountPaise)} Out (${mode})`,
          payment: {
            partyId: exactSingle?.id ?? null,
            partyNameQuery: partyQuery,
            candidates:
              candidates.length > 0
                ? candidates
                : listParties(this.dbCtx, { limit: 8 }).map((p) => ({
                    id: p.id,
                    name: p.name,
                    phone: p.phone,
                    partyType: p.partyType,
                    currentBalancePaise: p.netBalancePaise,
                  })),
            direction,
            amountPaise,
            mode,
            paymentDate: now,
            notes: String(args.notes ?? `Voice entry: ${plan.transcript}`),
          },
        };

        if (candidates.length > 1) {
          replyText =
            lang === 'hi-IN'
              ? `"${partyQuery}" naam se ${candidates.length} parties mili hain. Kripya sahi party chunein aur Confirm karein.`
              : `Multiple parties matched "${partyQuery}". Please select the right party and confirm.`;
        } else if (exactSingle) {
          replyText =
            lang === 'hi-IN'
              ? `${exactSingle.name} ke khate mein ${formatPaiseToInr(amountPaise)} (${mode}) entry tayyar hai. Save karne ke liye Confirm dabayein.`
              : `Ready to record ${formatPaiseToInr(amountPaise)} (${mode}) for ${exactSingle.name}. Please confirm to save.`;
        } else {
          replyText =
            lang === 'hi-IN'
              ? `${formatPaiseToInr(amountPaise)} ki entry ke liye party chunein aur Confirm dabayein.`
              : `Please select a party for the ${formatPaiseToInr(amountPaise)} entry and confirm.`;
        }
        break;
      }

      case 'proposeInvoiceDraft': {
        const partyQuery = String(args.partyName ?? '').trim();
        const candidates = matchPartyCandidates(this.dbCtx, partyQuery);
        const exactSingle = candidates.length === 1 ? candidates[0]! : null;
        const docType =
          args.docType === 'BILL_OF_SUPPLY' || args.docType === 'ESTIMATE'
            ? args.docType
            : 'TAX_INVOICE';

        const now = this.nowFn();
        const token = `vtok_${randomBytes(24).toString('hex')}`;
        const expiresAt = now + TOKEN_TTL_MS;

        this.pendingTokens.set(token, {
          token,
          expiresAt,
          language: lang,
          actionType: 'INVOICE_DRAFT',
          defaultPartyId: exactSingle?.id ?? null,
          defaultDirection: 'IN',
          defaultAmountPaise: 0,
          defaultMode: 'CASH',
          defaultDocType: docType,
          defaultNotes: String(args.notes ?? ''),
        });

        proposedAction = {
          confirmationToken: token,
          expiresAt,
          actionType: 'INVOICE_DRAFT',
          requiresDisambiguation: candidates.length > 1,
          summaryTitle: exactSingle
            ? `Open New ${docType.replace(/_/g, ' ')} for ${exactSingle.name}`
            : `Open New ${docType.replace(/_/g, ' ')}`,
          invoiceDraft: {
            partyId: exactSingle?.id ?? null,
            partyNameQuery: partyQuery,
            candidates,
            docType,
            notes: String(args.notes ?? ''),
          },
        };

        replyText = exactSingle
          ? lang === 'hi-IN'
            ? `${exactSingle.name} ke liye naya bill kholne ke liye Confirm dabayein.`
            : `Confirm to open a new bill for ${exactSingle.name}.`
          : lang === 'hi-IN'
            ? 'Naya bill draft tayyar hai. Kholne ke liye Confirm dabayein.'
            : 'New bill draft ready. Confirm to open the Billing Builder.';
        break;
      }

      default: {
        if (args.forbiddenAction === 'void') {
          if (this.roleSession.getActiveRole() === 'STAFF') {
            throw new RoleForbiddenError('Staff cannot void or delete bills via Voice Assistant.');
          }
          replyText =
            lang === 'hi-IN'
              ? 'Suraksha ke liye Voice se bill ya payment void nahi kiya ja sakta. Kripya Sales/Khata screen se manually void karein.'
              : 'For accounting safety, voiding bills or payments cannot be performed via Voice. Please void manually from the Sales or Khata screen.';
          toolExecuted = 'chatReply';
        } else {
          replyText =
            String(args.reply ?? plan.replyHint ?? '') ||
            'How can I help with your shop accounts today?';
        }
        break;
      }
    }

    const tts = await this.maybeSpeak(input.speakReply, replyText, lang);
    const latencyMs = Math.max(0, this.nowFn() - startMs);

    return VoiceTurnResponseSchema.parse({
      transcript: plan.transcript,
      detectedLanguage: lang,
      replyText,
      providerUsed,
      latencyMs,
      toolExecuted,
      navigationAction,
      proposedAction,
      tts,
    });
  }

  /**
   * Commits a previously proposed write action ONLY if the one-time confirmationToken
   * is valid, unexpired, and unused. Immediately invalidates the token before writing.
   */
  async commitConfirmedAction(
    rawInput: CommitVoiceActionInput,
  ): Promise<CommitVoiceActionResponse> {
    this.roleSession.requireUnlocked();
    const input = CommitVoiceActionInputSchema.parse(rawInput);

    const pending = this.pendingTokens.get(input.confirmationToken);
    if (!pending) {
      throw new Error('ERR_INVALID_CONFIRMATION_TOKEN: Confirmation token is invalid or already used.');
    }
    if (this.nowFn() > pending.expiresAt) {
      this.pendingTokens.delete(input.confirmationToken);
      throw new Error('ERR_EXPIRED_CONFIRMATION_TOKEN: Confirmation token has expired. Please try again.');
    }

    // Consume one-time token immediately (prevents double-submit / replay!)
    this.pendingTokens.delete(input.confirmationToken);

    if (pending.actionType === 'PAYMENT_ENTRY') {
      const partyId = input.editedPayment?.partyId ?? pending.defaultPartyId;
      if (!partyId) {
        throw new Error('Please select a specific party before confirming this Khata entry.');
      }
      const direction = input.editedPayment?.direction ?? pending.defaultDirection;
      if (direction === 'OUT') {
        this.roleSession.requireOwnerRole('record outgoing supplier payouts');
      }
      const amountPaise = input.editedPayment?.amountPaise ?? pending.defaultAmountPaise;
      const mode = input.editedPayment?.mode ?? pending.defaultMode;
      const notes = input.editedPayment?.notes ?? pending.defaultNotes;

      const result = recordPayment(
        this.dbCtx,
        {
          partyId,
          direction,
          mode,
          amountPaise,
          paymentDate: input.editedPayment?.paymentDate ?? this.nowFn(),
          referenceNo: '',
          notes,
        },
        this.roleSession.getActiveRole(),
      );

      const amountStr = formatPaiseToInr(amountPaise);
      const balStr = formatPaiseToInr(Math.abs(result.party.netBalancePaise));
      const replyText =
        pending.language === 'gu-IN'
          ? `${result.party.name} ના ખાતામાં ${amountStr} (${mode}) જમા થઈ ગયા. નવો બેલેન્સ ${balStr} છે.`
          : pending.language === 'hi-IN'
            ? `${result.party.name} ke khate mein ${amountStr} (${mode}) save ho gaye. Naya balance ${balStr} hai.`
            : `Saved ${amountStr} (${mode}) for ${result.party.name}. Updated balance is ${balStr}.`;

      const tts = await this.maybeSpeak(input.speakReply, replyText, pending.language);
      return CommitVoiceActionResponseSchema.parse({
        ok: true,
        actionType: 'PAYMENT_ENTRY',
        replyText,
        paymentId: result.paymentId,
        partyName: result.party.name,
        newBalancePaise: result.party.netBalancePaise,
        navigationAction: { route: 'parties', partyId: result.party.id },
        tts,
      });
    }

    // INVOICE_DRAFT opens the Sales Billing builder pre-focused on the chosen party
    const partyId = input.editedInvoiceDraft?.partyId ?? pending.defaultPartyId;
    const replyText =
      pending.language === 'hi-IN'
        ? 'Sales Billing screen khol raha hoon.'
        : 'Opening Sales Billing builder.';
    const tts = await this.maybeSpeak(input.speakReply, replyText, pending.language);
    return CommitVoiceActionResponseSchema.parse({
      ok: true,
      actionType: 'INVOICE_DRAFT',
      replyText,
      navigationAction: { route: 'billing', partyId, openNewBill: true },
      tts,
    });
  }

  cancelProposedAction(confirmationToken: string): { ok: true } {
    this.pendingTokens.delete(confirmationToken);
    return { ok: true };
  }
}
