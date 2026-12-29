import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as schema from '@axiom/shared/schema';
import { AIGateway } from '../src/main/ai/aiGateway';
import { VoiceOrchestrator } from '../src/main/ai/voiceOrchestrator';
import { initDatabase } from '../src/main/db/database';
import { createSalesDocument } from '../src/main/domain/billingService';
import { createItem } from '../src/main/domain/inventoryService';
import { createParty, getPartyStatement } from '../src/main/domain/khataService';
import { saveWorkspace } from '../src/main/domain/workspaceService';
import { RoleForbiddenError, RoleSessionManager } from '../src/main/security/roleGuard';
import { TTSGateway } from '../src/main/tts/ttsGateway';

const tempDirs: string[] = [];

function createVoiceHarness() {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-slice11-'));
  tempDirs.push(dir);
  const dbCtx = initDatabase(join(dir, 'axiom.sqlite'));
  const roleSession = new RoleSessionManager(dbCtx);
  const aiGateway = new AIGateway(dbCtx);
  const ttsGateway = new TTSGateway(aiGateway.store);
  let now = 1_767_000_000_000;
  const orchestrator = new VoiceOrchestrator(dbCtx, aiGateway, ttsGateway, roleSession, {
    nowFn: () => now,
  });

  saveWorkspace(dbCtx, {
    tradeName: 'Vraj Sales & Services',
    legalName: 'Vraj Sales & Services',
    taxpayerType: 'REGULAR_GST',
    gstin: '24AABCU9603R1ZT',
    stateCode: '24',
    addressLine1: 'Kalol GIDC',
    addressLine2: '',
    city: 'Vadodara',
    pincode: '390001',
    phone: '9999999999',
    email: 'vraj@shop.in',
    upiVpa: 'vraj@upi',
    invoicePrefix: 'INV',
    fyStartMonth: 4,
  });

  const rice = createItem(dbCtx, {
    name: 'Basmati Rice 5kg',
    sku: 'RICE-5',
    hsnSac: '1006',
    unit: 'PKT',
    salePricePaise: 50000,
    purchasePricePaise: 40000,
    gstRateBps: 500,
    cessRateBps: 0,
    taxInclusive: false,
    openingStockMilli: 3_000, // Low stock!
    lowStockThresholdMilli: 10_000,
  });

  const rameshPatel = createParty(dbCtx, {
    name: 'Ramesh Patel',
    partyType: 'CUSTOMER',
    phone: '9825011111',
    stateCode: '24',
    billingAddress: '',
    openingBalancePaise: 150_000, // ₹1,500 Lena Hai
    creditLimitPaise: 0,
    notes: '',
  });

  const sharmaji = createParty(dbCtx, {
    name: 'Sharmaji General Store',
    partyType: 'CUSTOMER',
    phone: '9825022222',
    stateCode: '24',
    billingAddress: '',
    openingBalancePaise: 0,
    creditLimitPaise: 0,
    notes: '',
  });

  createSalesDocument(dbCtx, {
    docType: 'TAX_INVOICE',
    partyId: sharmaji.id,
    placeOfSupplyState: '24',
    isRcm: false,
    applyRoundOff: true,
    amountPaidPaise: 0,
    paymentMode: 'CASH',
    paymentReferenceNo: '',
    notes: '',
    lines: [
      {
        itemId: rice.id,
        description: 'Basmati Rice 5kg',
        hsnSac: '1006',
        qtyMilli: 2_000,
        unit: 'PKT',
        unitPricePaise: 50000,
        discountType: 'FLAT',
        discountValue: 0,
        gstRateBps: 500,
        cessRateBps: 0,
        taxInclusive: false,
      },
    ],
  });

  return {
    dbCtx,
    roleSession,
    orchestrator,
    rameshPatel,
    sharmaji,
    advanceTime: (ms: number) => {
      now += ms;
    },
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Slice 11: Multilingual Voice Assistant Safety, Disambiguation & Role Guard', () => {
  it('answers sales/khata/low-stock queries and navigates directly to Sharmaji Khata', async () => {
    const { dbCtx, orchestrator, sharmaji } = createVoiceHarness();
    try {
      const salesRes = await orchestrator.handleVoiceTurn({
        textTranscript: 'Aaj ke total sales kitne hue?',
        activeRoute: 'dashboard',
        speakReply: false,
      });
      expect(salesRes.toolExecuted).toBe('getSalesSummary');
      expect(salesRes.detectedLanguage).toBe('hi-IN');
      expect(salesRes.replyText).toContain('1,050');

      const navRes = await orchestrator.handleVoiceTurn({
        textTranscript: 'Sharmaji ka khata dekhao',
        activeRoute: 'dashboard',
        speakReply: false,
      });
      expect(navRes.toolExecuted).toBe('navigateTo');
      expect(navRes.navigationAction?.route).toBe('parties');
      expect(navRes.navigationAction?.partyId).toBe(sharmaji.id);

      const stockRes = await orchestrator.handleVoiceTurn({
        textTranscript: 'Low stock items dekhao',
        activeRoute: 'dashboard',
        speakReply: false,
      });
      expect(stockRes.toolExecuted).toBe('getLowStockItems');
      expect(stockRes.replyText).toContain('Basmati Rice');
    } finally {
      dbCtx.close();
    }
  });

  it('NEVER mutates SQLite on proposePaymentEntry until confirmed with valid one-time unexpired token', async () => {
    const { dbCtx, orchestrator, rameshPatel, advanceTime } = createVoiceHarness();
    try {
      const paymentsBefore = dbCtx.db.select().from(schema.payments).all().length;
      const balBefore = getPartyStatement(dbCtx, rameshPatel.id).closingBalancePaise;
      expect(balBefore).toBe(150_000);

      // Step 1: Voice proposes ₹500 Jama -> ZERO DB write yet
      const proposal = await orchestrator.handleVoiceTurn({
        textTranscript: 'Ramesh ke khate me 500 jama karo',
        activeRoute: 'dashboard',
        speakReply: false,
      });
      expect(proposal.toolExecuted).toBe('proposePaymentEntry');
      expect(proposal.proposedAction).not.toBeNull();
      expect(proposal.proposedAction!.confirmationToken).toMatch(/^vtok_/);
      expect(proposal.proposedAction!.payment?.partyId).toBe(rameshPatel.id);
      expect(proposal.proposedAction!.payment?.amountPaise).toBe(50_000);
      expect(dbCtx.db.select().from(schema.payments).all().length).toBe(paymentsBefore);
      expect(getPartyStatement(dbCtx, rameshPatel.id).closingBalancePaise).toBe(150_000);

      // Step 2: Cancelling invalidates the token cleanly
      orchestrator.cancelProposedAction(proposal.proposedAction!.confirmationToken);
      await expect(
        orchestrator.commitConfirmedAction({
          confirmationToken: proposal.proposedAction!.confirmationToken,
          speakReply: false,
        }),
      ).rejects.toThrow(/ERR_INVALID_CONFIRMATION_TOKEN/);
      expect(getPartyStatement(dbCtx, rameshPatel.id).closingBalancePaise).toBe(150_000);

      // Step 3: Expired token is rejected
      const expProp = await orchestrator.handleVoiceTurn({
        textTranscript: 'Ramesh ke khate me 500 jama karo',
        activeRoute: 'dashboard',
        speakReply: false,
      });
      advanceTime(6 * 60_000); // > 5 min TTL
      await expect(
        orchestrator.commitConfirmedAction({
          confirmationToken: expProp.proposedAction!.confirmationToken,
          speakReply: false,
        }),
      ).rejects.toThrow(/ERR_EXPIRED_CONFIRMATION_TOKEN/);

      // Step 4: Valid confirmation commits ₹500 Jama and rejects replay
      const validProp = await orchestrator.handleVoiceTurn({
        textTranscript: 'Ramesh ke khate me 500 UPI jama karo',
        activeRoute: 'dashboard',
        speakReply: false,
      });
      const committed = await orchestrator.commitConfirmedAction({
        confirmationToken: validProp.proposedAction!.confirmationToken,
        speakReply: false,
        editedPayment: {
          partyId: rameshPatel.id,
          direction: 'IN',
          amountPaise: 50_000,
          mode: 'UPI',
        },
      });
      expect(committed.ok).toBe(true);
      expect(committed.newBalancePaise).toBe(100_000); // ₹1,500 - ₹500 = ₹1,000
      expect(getPartyStatement(dbCtx, rameshPatel.id).closingBalancePaise).toBe(100_000);

      // Replay fails immediately
      await expect(
        orchestrator.commitConfirmedAction({
          confirmationToken: validProp.proposedAction!.confirmationToken,
          speakReply: false,
        }),
      ).rejects.toThrow(/ERR_INVALID_CONFIRMATION_TOKEN/);
    } finally {
      dbCtx.close();
    }
  });

  it('refuses auto-selection and returns both candidates when multiple parties match "Ramesh"', async () => {
    const { dbCtx, orchestrator, rameshPatel } = createVoiceHarness();
    try {
      const rameshVerma = createParty(dbCtx, {
        name: 'Ramesh Verma',
        partyType: 'CUSTOMER',
        phone: '9825033333',
        stateCode: '24',
        billingAddress: '',
        openingBalancePaise: 80_000,
        creditLimitPaise: 0,
        notes: '',
      });

      const turn = await orchestrator.handleVoiceTurn({
        textTranscript: 'Ramesh ke khate me 500 jama karo',
        activeRoute: 'dashboard',
        speakReply: false,
      });
      expect(turn.proposedAction).not.toBeNull();
      expect(turn.proposedAction!.requiresDisambiguation).toBe(true);
      expect(turn.proposedAction!.payment?.partyId).toBeNull();
      const ids = turn.proposedAction!.payment!.candidates.map((c) => c.id);
      expect(ids).toContain(rameshPatel.id);
      expect(ids).toContain(rameshVerma.id);
    } finally {
      dbCtx.close();
    }
  });

  it('blocks Staff users from voice-triggering Owner-only P&L, GST liability, payouts, or voids', async () => {
    const { dbCtx, roleSession, orchestrator } = createVoiceHarness();
    try {
      roleSession.configurePins({
        ownerName: 'Owner',
        ownerPin: '1234',
        enableStaff: true,
        staffName: 'Counter Staff',
        staffPin: '5678',
      });
      roleSession.unlockWithPin({ pin: '5678' });

      await expect(
        orchestrator.handleVoiceTurn({
          textTranscript: 'Is mahine ka net profit kitna hai?',
          activeRoute: 'dashboard',
          speakReply: false,
        }),
      ).rejects.toThrow(RoleForbiddenError);

      await expect(
        orchestrator.handleVoiceTurn({
          textTranscript: 'GST liability kitni hai?',
          activeRoute: 'dashboard',
          speakReply: false,
        }),
      ).rejects.toThrow(RoleForbiddenError);

      await expect(
        orchestrator.handleVoiceTurn({
          textTranscript: 'Ramesh ko 2000 diya',
          activeRoute: 'dashboard',
          speakReply: false,
        }),
      ).rejects.toThrow(RoleForbiddenError);

      await expect(
        orchestrator.handleVoiceTurn({
          textTranscript: 'Void last bill',
          activeRoute: 'dashboard',
          speakReply: false,
        }),
      ).rejects.toThrow(RoleForbiddenError);
    } finally {
      dbCtx.close();
    }
  });
});
