import { z } from 'zod';
import { AiProviderIdSchema, TtsLanguageSchema, TtsSynthesizeResultSchema } from '../ai/contracts';

export const VoiceToolNameSchema = z.enum([
  'getSalesSummary',
  'getPartyBalance',
  'getLowStockItems',
  'getTopSellingItems',
  'getGstLiabilityEstimate',
  'getProfitSummary',
  'navigateTo',
  'proposePaymentEntry',
  'proposeInvoiceDraft',
  'chatReply',
]);
export type VoiceToolName = z.infer<typeof VoiceToolNameSchema>;

export const VoicePartyCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: z.string(),
  partyType: z.enum(['CUSTOMER', 'SUPPLIER', 'BOTH']),
  currentBalancePaise: z.number().int(),
});
export type VoicePartyCandidate = z.infer<typeof VoicePartyCandidateSchema>;

export const VoiceProposedPaymentSchema = z.object({
  partyId: z.string().nullable(),
  partyNameQuery: z.string(),
  candidates: z.array(VoicePartyCandidateSchema),
  direction: z.enum(['IN', 'OUT']),
  amountPaise: z.number().int().positive(),
  mode: z.enum(['CASH', 'UPI', 'BANK', 'CHEQUE']),
  paymentDate: z.number().int(),
  notes: z.string(),
});
export type VoiceProposedPayment = z.infer<typeof VoiceProposedPaymentSchema>;

export const VoiceProposedInvoiceDraftSchema = z.object({
  partyId: z.string().nullable(),
  partyNameQuery: z.string(),
  candidates: z.array(VoicePartyCandidateSchema),
  docType: z.enum(['TAX_INVOICE', 'BILL_OF_SUPPLY', 'ESTIMATE']),
  notes: z.string(),
});
export type VoiceProposedInvoiceDraft = z.infer<typeof VoiceProposedInvoiceDraftSchema>;

export const VoiceProposedActionSchema = z.object({
  confirmationToken: z.string().min(16),
  expiresAt: z.number().int(),
  actionType: z.enum(['PAYMENT_ENTRY', 'INVOICE_DRAFT']),
  requiresDisambiguation: z.boolean(),
  summaryTitle: z.string(),
  payment: VoiceProposedPaymentSchema.optional(),
  invoiceDraft: VoiceProposedInvoiceDraftSchema.optional(),
});
export type VoiceProposedAction = z.infer<typeof VoiceProposedActionSchema>;

export const VoiceNavigationActionSchema = z.object({
  route: z.enum([
    'dashboard',
    'billing',
    'parties',
    'purchases',
    'inventory',
    'ocr-queue',
    'gst-reports',
    'settings',
  ]),
  partyId: z.string().nullable().optional(),
  searchQuery: z.string().nullable().optional(),
  openNewBill: z.boolean().optional(),
});
export type VoiceNavigationAction = z.infer<typeof VoiceNavigationActionSchema>;

export const VoiceSubmitInputSchema = z.object({
  audioBase64: z.string().max(10_000_000).optional(),
  audioMimeType: z.string().max(60).default('audio/webm'),
  textTranscript: z.string().trim().max(500).optional(),
  activeRoute: z
    .enum([
      'dashboard',
      'billing',
      'parties',
      'purchases',
      'inventory',
      'ocr-queue',
      'gst-reports',
      'settings',
    ])
    .default('dashboard'),
  speakReply: z.boolean().default(true),
  preferredLanguage: TtsLanguageSchema.optional(),
});
export type VoiceSubmitInput = z.input<typeof VoiceSubmitInputSchema>;

export const VoiceTurnResponseSchema = z.object({
  transcript: z.string(),
  detectedLanguage: TtsLanguageSchema,
  replyText: z.string(),
  providerUsed: z.union([AiProviderIdSchema, z.literal('local_deterministic')]),
  latencyMs: z.number().int().min(0),
  toolExecuted: VoiceToolNameSchema.nullable(),
  navigationAction: VoiceNavigationActionSchema.nullable(),
  proposedAction: VoiceProposedActionSchema.nullable(),
  tts: TtsSynthesizeResultSchema.nullable(),
});
export type VoiceTurnResponse = z.infer<typeof VoiceTurnResponseSchema>;

export const CommitVoiceActionInputSchema = z.object({
  confirmationToken: z.string().min(16),
  speakReply: z.boolean().default(true),
  editedPayment: z
    .object({
      partyId: z.string().min(1, 'Select a party to post this entry'),
      direction: z.enum(['IN', 'OUT']),
      amountPaise: z.number().int().positive('Amount must be greater than ₹0'),
      mode: z.enum(['CASH', 'UPI', 'BANK', 'CHEQUE']),
      paymentDate: z.number().int().optional(),
      notes: z.string().trim().max(300).optional(),
    })
    .optional(),
  editedInvoiceDraft: z
    .object({
      partyId: z.string().nullable().optional(),
      docType: z.enum(['TAX_INVOICE', 'BILL_OF_SUPPLY', 'ESTIMATE']).optional(),
      notes: z.string().trim().max(300).optional(),
    })
    .optional(),
});
export type CommitVoiceActionInput = z.input<typeof CommitVoiceActionInputSchema>;

export const CommitVoiceActionResponseSchema = z.object({
  ok: z.literal(true),
  actionType: z.enum(['PAYMENT_ENTRY', 'INVOICE_DRAFT']),
  replyText: z.string(),
  paymentId: z.string().optional(),
  partyName: z.string().optional(),
  newBalancePaise: z.number().int().optional(),
  navigationAction: VoiceNavigationActionSchema.nullable().optional(),
  tts: TtsSynthesizeResultSchema.nullable(),
});
export type CommitVoiceActionResponse = z.infer<typeof CommitVoiceActionResponseSchema>;
