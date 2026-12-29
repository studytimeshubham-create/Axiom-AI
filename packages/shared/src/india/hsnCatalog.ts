export interface HsnSacEntry {
  code: string;
  description: string;
  gstRateBps: number;
  category: 'HSN' | 'SAC';
}

/**
 * Bundled offline Indian HSN/SAC reference catalog for common kirana, retail,
 * wholesale, hardware, textile, electronics, and MSME service businesses.
 */
export const INDIAN_HSN_SAC_CATALOG: readonly HsnSacEntry[] = [
  // Kirana, Groceries & Food
  { code: '1006', description: 'Rice (Unbranded / Branded Packaged)', gstRateBps: 500, category: 'HSN' },
  { code: '1101', description: 'Wheat or Meslin Flour (Atta / Maida)', gstRateBps: 500, category: 'HSN' },
  { code: '0713', description: 'Dried Leguminous Vegetables / Pulses (Dal)', gstRateBps: 500, category: 'HSN' },
  { code: '1701', description: 'Cane or Beet Sugar', gstRateBps: 500, category: 'HSN' },
  { code: '1507', description: 'Edible Soya / Groundnut / Mustard Oil', gstRateBps: 500, category: 'HSN' },
  { code: '0902', description: 'Tea (Loose / Packaged)', gstRateBps: 500, category: 'HSN' },
  { code: '0904', description: 'Spices (Pepper, Chilli, Masala)', gstRateBps: 500, category: 'HSN' },
  { code: '0401', description: 'Fresh Milk & Cream (Exempt)', gstRateBps: 0, category: 'HSN' },
  { code: '0405', description: 'Butter & Ghee', gstRateBps: 1200, category: 'HSN' },
  { code: '1905', description: 'Biscuits, Bread, Cakes & Bakery Products', gstRateBps: 1800, category: 'HSN' },
  { code: '2106', description: 'Namkeen, Bhujia, Food Preparations', gstRateBps: 1200, category: 'HSN' },
  { code: '2201', description: 'Packaged Drinking Water', gstRateBps: 1800, category: 'HSN' },
  { code: '2202', description: 'Aerated Soft Drinks & Beverages', gstRateBps: 2800, category: 'HSN' },

  // FMCG, Personal Care & Household
  { code: '3401', description: 'Bath Soap, Organic Surface-Active Products', gstRateBps: 1800, category: 'HSN' },
  { code: '3402', description: 'Washing Powder & Detergents', gstRateBps: 1800, category: 'HSN' },
  { code: '3305', description: 'Hair Oil, Shampoo & Hair Preparations', gstRateBps: 1800, category: 'HSN' },
  { code: '3306', description: 'Toothpaste & Oral Hygiene Products', gstRateBps: 1800, category: 'HSN' },
  { code: '3004', description: 'Medicaments / Generic Medicines', gstRateBps: 1200, category: 'HSN' },

  // Textiles, Garments & Footwear
  { code: '5208', description: 'Woven Fabrics of Cotton', gstRateBps: 500, category: 'HSN' },
  { code: '6109', description: 'T-Shirts, Singlets & Vests (Knitted)', gstRateBps: 500, category: 'HSN' },
  { code: '6203', description: 'Men & Boys Suits, Trousers & Shirts', gstRateBps: 1200, category: 'HSN' },
  { code: '6204', description: 'Women & Girls Sarees, Kurtis & Dresses', gstRateBps: 500, category: 'HSN' },
  { code: '6402', description: 'Footwear (Rubber / Plastic)', gstRateBps: 1200, category: 'HSN' },

  // Hardware, Electricals & Construction
  { code: '2523', description: 'Portland Cement & Building Cement', gstRateBps: 2800, category: 'HSN' },
  { code: '3208', description: 'Paints, Varnishes & Enamels', gstRateBps: 1800, category: 'HSN' },
  { code: '3917', description: 'PVC Pipes, Tubes & Fittings', gstRateBps: 1800, category: 'HSN' },
  { code: '7214', description: 'Iron / Steel Bars & TMT Rods', gstRateBps: 1800, category: 'HSN' },
  { code: '7318', description: 'Screws, Bolts, Nuts & Fasteners', gstRateBps: 1800, category: 'HSN' },
  { code: '8536', description: 'Electrical Switches, Sockets & MCBs', gstRateBps: 1800, category: 'HSN' },
  { code: '8544', description: 'Insulated Wires & Electrical Cables', gstRateBps: 1800, category: 'HSN' },
  { code: '9405', description: 'LED Bulbs, Tube Lights & Fixtures', gstRateBps: 1200, category: 'HSN' },

  // Electronics, Mobiles & Stationery
  { code: '8517', description: 'Mobile Phones & Telecom Accessories', gstRateBps: 1800, category: 'HSN' },
  { code: '8471', description: 'Computers, Laptops & Peripherals', gstRateBps: 1800, category: 'HSN' },
  { code: '4820', description: 'Notebooks, Registers & Diaries', gstRateBps: 1200, category: 'HSN' },
  { code: '9608', description: 'Ball Point Pens & Markers', gstRateBps: 1800, category: 'HSN' },

  // Jewellery & Precious Metals
  { code: '7113', description: 'Gold / Silver Jewellery Articles', gstRateBps: 300, category: 'HSN' },

  // Common MSME Services (SAC)
  { code: '9983', description: 'Professional, Technical & Consulting Services', gstRateBps: 1800, category: 'SAC' },
  { code: '9987', description: 'Maintenance, Repair & Installation Services', gstRateBps: 1800, category: 'SAC' },
  { code: '9965', description: 'Goods Transport / Freight Services (GTA)', gstRateBps: 500, category: 'SAC' },
  { code: '9988', description: 'Job Work & Manufacturing Services', gstRateBps: 1200, category: 'SAC' },
  { code: '9963', description: 'Restaurant & Catering Services', gstRateBps: 500, category: 'SAC' },
] as const;

export const INDIAN_GST_SLABS_BPS = [0, 10, 25, 300, 500, 1200, 1800, 2800] as const;

export const ITEM_UNITS = ['PCS', 'KG', 'GM', 'LTR', 'BOX', 'DOZ', 'MTR', 'PKT'] as const;
export type ItemUnit = (typeof ITEM_UNITS)[number];

export function searchHsnSac(query: string, limit = 15): HsnSacEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return INDIAN_HSN_SAC_CATALOG.slice(0, limit);
  const matches: HsnSacEntry[] = [];
  for (const entry of INDIAN_HSN_SAC_CATALOG) {
    if (
      entry.code.toLowerCase().includes(q) ||
      entry.description.toLowerCase().includes(q)
    ) {
      matches.push(entry);
      if (matches.length >= limit) break;
    }
  }
  return matches;
}
