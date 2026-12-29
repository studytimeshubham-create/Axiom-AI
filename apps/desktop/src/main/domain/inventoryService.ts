import { and, desc, eq, isNull } from 'drizzle-orm';
import * as schema from '@axiom/shared/schema';
import {
  AdjustStockInputSchema,
  CreateItemInputSchema,
  DeleteItemInputSchema,
  generateUuidV7,
  GetMovementsInputSchema,
  InventorySummaryDtoSchema,
  ItemWithStockDtoSchema,
  ListItemsInputSchema,
  nextHlcTimestamp,
  SearchAutocompleteInputSchema,
  StockMovementDtoSchema,
  UpdateItemInputSchema,
  type AdjustStockInput,
  type CreateItemInput,
  type InventorySummaryDto,
  type ItemWithStockDto,
  type ListItemsInput,
  type SearchAutocompleteInput,
  type StockMovementDto,
  type UpdateItemInput,
} from '@axiom/shared';
import type { DatabaseContext } from '../db/database';
import { requireActiveWorkspace } from './workspaceService';

interface RawItemWithStockRow {
  id: string;
  workspace_id: string;
  name: string;
  sku: string;
  hsn_sac: string;
  unit: string;
  sale_price_paise: number;
  purchase_price_paise: number;
  gst_rate_bps: number;
  cess_rate_bps: number;
  tax_inclusive: number;
  low_stock_threshold_milli: number;
  updated_at: number;
  current_stock_milli: number;
}

function mapRawItem(row: RawItemWithStockRow): ItemWithStockDto {
  const currentStockMilli = Number(row.current_stock_milli ?? 0);
  const threshold = Number(row.low_stock_threshold_milli ?? 0);
  const isLowStock = threshold > 0 && currentStockMilli <= threshold;
  return ItemWithStockDtoSchema.parse({
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    sku: row.sku,
    hsnSac: row.hsn_sac,
    unit: row.unit,
    salePricePaise: row.sale_price_paise,
    purchasePricePaise: row.purchase_price_paise,
    gstRateBps: row.gst_rate_bps,
    cessRateBps: row.cess_rate_bps,
    taxInclusive: row.tax_inclusive === 1,
    lowStockThresholdMilli: threshold,
    currentStockMilli,
    isLowStock,
    updatedAt: row.updated_at,
  });
}

function getItemWithStockById(dbCtx: DatabaseContext, itemId: string): ItemWithStockDto {
  const row = dbCtx.sqlite
    .prepare<[string], RawItemWithStockRow>(
      `
      SELECT
        i.id, i.workspace_id, i.name, i.sku, i.hsn_sac, i.unit,
        i.sale_price_paise, i.purchase_price_paise, i.gst_rate_bps,
        i.cess_rate_bps, i.tax_inclusive, i.low_stock_threshold_milli, i.updated_at,
        COALESCE((SELECT SUM(sm.qty_delta_milli) FROM stock_movements sm WHERE sm.item_id = i.id), 0) AS current_stock_milli
      FROM items i
      WHERE i.id = ? AND i.deleted_at IS NULL
      LIMIT 1
      `,
    )
    .get(itemId);

  if (!row) {
    throw new Error(`Item not found: ${itemId}`);
  }
  return mapRawItem(row);
}

export function createItem(
  dbCtx: DatabaseContext,
  rawInput: CreateItemInput,
): ItemWithStockDto {
  const input = CreateItemInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const now = Date.now();
  const itemId = generateUuidV7(now);
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);

  const tx = dbCtx.sqlite.transaction(() => {
    dbCtx.db
      .insert(schema.items)
      .values({
        id: itemId,
        workspaceId: ws.id,
        name: input.name,
        nameLower: input.name.toLowerCase(),
        sku: input.sku,
        hsnSac: input.hsnSac,
        unit: input.unit,
        salePricePaise: input.salePricePaise,
        purchasePricePaise: input.purchasePricePaise,
        gstRateBps: input.gstRateBps,
        cessRateBps: input.cessRateBps,
        taxInclusive: input.taxInclusive ? 1 : 0,
        lowStockThresholdMilli: input.lowStockThresholdMilli,
        hlcTs,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    if (input.openingStockMilli > 0) {
      dbCtx.db
        .insert(schema.stockMovements)
        .values({
          id: generateUuidV7(now),
          workspaceId: ws.id,
          itemId,
          sourceType: 'OPENING',
          sourceId: null,
          qtyDeltaMilli: input.openingStockMilli,
          unitCostPaise: input.purchasePricePaise,
          notes: 'Opening stock',
          occurredAt: now,
          hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
        })
        .run();
    }
  });

  tx();
  return getItemWithStockById(dbCtx, itemId);
}

export function updateItem(
  dbCtx: DatabaseContext,
  rawInput: UpdateItemInput,
): ItemWithStockDto {
  const input = UpdateItemInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const now = Date.now();
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);

  const result = dbCtx.db
    .update(schema.items)
    .set({
      name: input.name,
      nameLower: input.name.toLowerCase(),
      sku: input.sku,
      hsnSac: input.hsnSac,
      unit: input.unit,
      salePricePaise: input.salePricePaise,
      purchasePricePaise: input.purchasePricePaise,
      gstRateBps: input.gstRateBps,
      cessRateBps: input.cessRateBps,
      taxInclusive: input.taxInclusive ? 1 : 0,
      lowStockThresholdMilli: input.lowStockThresholdMilli,
      hlcTs,
      updatedAt: now,
    })
    .where(
      and(
        eq(schema.items.id, input.id),
        eq(schema.items.workspaceId, ws.id),
        isNull(schema.items.deletedAt),
      ),
    )
    .run();

  if (result.changes === 0) {
    throw new Error(`Item not found: ${input.id}`);
  }

  return getItemWithStockById(dbCtx, input.id);
}

export function softDeleteItem(dbCtx: DatabaseContext, rawId: { id: string }): { ok: true } {
  const { id } = DeleteItemInputSchema.parse(rawId);
  const ws = requireActiveWorkspace(dbCtx);
  const now = Date.now();
  const hlcTs = nextHlcTimestamp(dbCtx.deviceId, now);

  const result = dbCtx.db
    .update(schema.items)
    .set({ deletedAt: now, hlcTs, updatedAt: now })
    .where(
      and(
        eq(schema.items.id, id),
        eq(schema.items.workspaceId, ws.id),
        isNull(schema.items.deletedAt),
      ),
    )
    .run();

  if (result.changes === 0) {
    throw new Error(`Item not found: ${id}`);
  }
  return { ok: true };
}

export function adjustItemStock(
  dbCtx: DatabaseContext,
  rawInput: AdjustStockInput,
): ItemWithStockDto {
  const input = AdjustStockInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const item = getItemWithStockById(dbCtx, input.itemId);
  const now = Date.now();

  dbCtx.db
    .insert(schema.stockMovements)
    .values({
      id: generateUuidV7(now),
      workspaceId: ws.id,
      itemId: item.id,
      sourceType: 'ADJUSTMENT',
      sourceId: null,
      qtyDeltaMilli: input.qtyDeltaMilli,
      unitCostPaise: input.unitCostPaise ?? item.purchasePricePaise,
      notes: input.notes,
      occurredAt: now,
      hlcTs: nextHlcTimestamp(dbCtx.deviceId, now),
    })
    .run();

  return getItemWithStockById(dbCtx, item.id);
}

export function listItems(
  dbCtx: DatabaseContext,
  rawInput: ListItemsInput = {},
): ItemWithStockDto[] {
  const input = ListItemsInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const limit = input.limit ?? 200;
  const query = (input.query ?? '').trim().toLowerCase();

  let sql = `
    SELECT
      i.id, i.workspace_id, i.name, i.sku, i.hsn_sac, i.unit,
      i.sale_price_paise, i.purchase_price_paise, i.gst_rate_bps,
      i.cess_rate_bps, i.tax_inclusive, i.low_stock_threshold_milli, i.updated_at,
      COALESCE(s.stock_milli, 0) AS current_stock_milli
    FROM items i
    LEFT JOIN (
      SELECT item_id, SUM(qty_delta_milli) AS stock_milli
      FROM stock_movements
      WHERE workspace_id = ?
      GROUP BY item_id
    ) s ON s.item_id = i.id
    WHERE i.workspace_id = ? AND i.deleted_at IS NULL
  `;

  const params: Array<string | number> = [ws.id, ws.id];

  if (query) {
    const likePattern = `%${query}%`;
    sql += ` AND (i.name_lower LIKE ? OR LOWER(i.sku) LIKE ? OR i.hsn_sac LIKE ?)`;
    params.push(likePattern, likePattern, likePattern);
  }

  if (input.lowStockOnly) {
    sql += ` AND i.low_stock_threshold_milli > 0 AND COALESCE(s.stock_milli, 0) <= i.low_stock_threshold_milli`;
  }

  sql += ` ORDER BY i.name_lower ASC LIMIT ?`;
  params.push(limit);

  const rows = dbCtx.sqlite.prepare(sql).all(...params) as RawItemWithStockRow[];
  return rows.map(mapRawItem);
}

/**
 * High-speed prefix-first autocomplete optimized for 10,000+ SKUs (< 30ms target).
 * Uses B-tree range scan on (workspace_id, name_lower) / sku / hsn_sac, then fetches
 * stock totals strictly for the matched IDs via idx_stock_movements_item.
 */
export function searchItemsAutocomplete(
  dbCtx: DatabaseContext,
  rawInput: SearchAutocompleteInput,
): ItemWithStockDto[] {
  const input = SearchAutocompleteInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);
  const limit = input.limit ?? 20;
  const q = input.query.trim().toLowerCase();

  if (!q) {
    return listItems(dbCtx, { limit });
  }

  const upperBound = `${q}\uffff`;
  // 1) Fast indexed prefix scan on name_lower, sku, or hsn_sac
  const prefixRows = dbCtx.sqlite
    .prepare(
      `
      SELECT
        i.id, i.workspace_id, i.name, i.sku, i.hsn_sac, i.unit,
        i.sale_price_paise, i.purchase_price_paise, i.gst_rate_bps,
        i.cess_rate_bps, i.tax_inclusive, i.low_stock_threshold_milli, i.updated_at,
        COALESCE((SELECT SUM(sm.qty_delta_milli) FROM stock_movements sm WHERE sm.item_id = i.id), 0) AS current_stock_milli
      FROM items i
      WHERE i.workspace_id = ? AND i.deleted_at IS NULL
        AND (
          (i.name_lower >= ? AND i.name_lower < ?)
          OR (i.sku >= ? AND i.sku < ?)
          OR (i.hsn_sac >= ? AND i.hsn_sac < ?)
        )
      ORDER BY i.name_lower ASC
      LIMIT ?
      `,
    )
    .all(
      ws.id,
      q,
      upperBound,
      input.query.trim(),
      `${input.query.trim()}\uffff`,
      q,
      upperBound,
      limit,
    ) as RawItemWithStockRow[];

  if (prefixRows.length >= limit) {
    return prefixRows.map(mapRawItem);
  }

  // 2) Fallback substring match only if prefix scan returned fewer than limit
  const existingIds = new Set(prefixRows.map((r) => r.id));
  const remaining = limit - prefixRows.length;
  const like = `%${q}%`;
  const subRows = dbCtx.sqlite
    .prepare(
      `
      SELECT
        i.id, i.workspace_id, i.name, i.sku, i.hsn_sac, i.unit,
        i.sale_price_paise, i.purchase_price_paise, i.gst_rate_bps,
        i.cess_rate_bps, i.tax_inclusive, i.low_stock_threshold_milli, i.updated_at,
        COALESCE((SELECT SUM(sm.qty_delta_milli) FROM stock_movements sm WHERE sm.item_id = i.id), 0) AS current_stock_milli
      FROM items i
      WHERE i.workspace_id = ? AND i.deleted_at IS NULL
        AND (i.name_lower LIKE ? OR LOWER(i.sku) LIKE ? OR i.hsn_sac LIKE ?)
      ORDER BY i.name_lower ASC
      LIMIT ?
      `,
    )
    .all(ws.id, like, like, like, limit) as RawItemWithStockRow[];

  const combined = [...prefixRows];
  for (const row of subRows) {
    if (!existingIds.has(row.id) && combined.length < limit) {
      combined.push(row);
      if (combined.length >= prefixRows.length + remaining) break;
    }
  }
  return combined.map(mapRawItem);
}

export function getItemMovements(
  dbCtx: DatabaseContext,
  rawInput: { itemId: string; limit?: number },
): StockMovementDto[] {
  const input = GetMovementsInputSchema.parse(rawInput);
  const ws = requireActiveWorkspace(dbCtx);

  const rows = dbCtx.db
    .select()
    .from(schema.stockMovements)
    .where(
      and(
        eq(schema.stockMovements.workspaceId, ws.id),
        eq(schema.stockMovements.itemId, input.itemId),
      ),
    )
    .orderBy(desc(schema.stockMovements.occurredAt))
    .limit(input.limit ?? 100)
    .all();

  return rows.map((row) =>
    StockMovementDtoSchema.parse({
      id: row.id,
      itemId: row.itemId,
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      qtyDeltaMilli: row.qtyDeltaMilli,
      unitCostPaise: row.unitCostPaise,
      notes: row.notes,
      occurredAt: row.occurredAt,
    }),
  );
}

export function getInventorySummary(dbCtx: DatabaseContext): InventorySummaryDto {
  const ws = requireActiveWorkspace(dbCtx);
  const rows = dbCtx.sqlite
    .prepare<[string, string], { purchase_price_paise: number; low_stock_threshold_milli: number; stock_milli: number }>(
      `
      SELECT
        i.purchase_price_paise,
        i.low_stock_threshold_milli,
        COALESCE(s.stock_milli, 0) AS stock_milli
      FROM items i
      LEFT JOIN (
        SELECT item_id, SUM(qty_delta_milli) AS stock_milli
        FROM stock_movements
        WHERE workspace_id = ?
        GROUP BY item_id
      ) s ON s.item_id = i.id
      WHERE i.workspace_id = ? AND i.deleted_at IS NULL
      `,
    )
    .all(ws.id, ws.id);

  let lowStockCount = 0;
  let outOfStockCount = 0;
  let totalStockValuePaiseBig = 0n;

  for (const r of rows) {
    const stock = Number(r.stock_milli ?? 0);
    if (stock <= 0) {
      outOfStockCount += 1;
    }
    if (r.low_stock_threshold_milli > 0 && stock <= r.low_stock_threshold_milli) {
      lowStockCount += 1;
    }
    if (stock > 0 && r.purchase_price_paise > 0) {
      // Exact integer BigInt half-up division by 1000 milli-units
      totalStockValuePaiseBig += (BigInt(stock) * BigInt(r.purchase_price_paise) + 500n) / 1000n;
    }
  }

  return InventorySummaryDtoSchema.parse({
    totalItems: rows.length,
    lowStockCount,
    outOfStockCount,
    totalStockValuePaise: Number(totalStockValuePaiseBig),
  });
}
