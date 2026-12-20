/**
 * Combo product order-draft tests.
 *
 * Inserts temporary menu items (prefix `test-combo-`) for a fake vendor,
 * runs computeVendorOrderDraft, and verifies the server-side combo snapshot:
 * component names/qty/price come from the menu, never the client.
 *
 * Usage: npx tsx scripts/test-combo-draft.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { computeVendorOrderDraft } from '../server/payments.js';
import { MenuItemModel } from '../server/models.js';
import type { Vendor } from '../src/shared/types.js';

let passed = 0;
let failed = 0;
function assert(name: string, cond: boolean, detail = '') {
  if (cond) {
    passed++;
    console.log(`  PASS ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

const VENDOR_ID = 'test-combo-vendor';

const vendor = {
  id: VENDOR_ID,
  slug: 'test-combo',
  status: 'active',
  settings: {
    restaurantName: 'Combo Test Kitchen',
    taxPercentage: 5,
    orderTypes: { dineIn: true, takeaway: true, delivery: true, deliveryFee: 0, freeDeliveryAbove: 0 },
    paymentMethods: { cash: true, card: true, upi: true },
    specialOffers: [],
    currencySymbol: '₹',
  },
} as unknown as Vendor;

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI not set');
    process.exit(1);
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });

  const base = {
    vendorId: VENDOR_ID,
    available: true,
    category: 'Mains',
  };
  try {
    await MenuItemModel.deleteMany({ vendorId: VENDOR_ID });
    await MenuItemModel.insertMany([
      { ...base, _id: 'test-combo-burger', name: 'Burger', price: 150 },
      { ...base, _id: 'test-combo-fries', name: 'Fries', price: 80 },
      { ...base, _id: 'test-combo-drink', name: 'Soft Drink', price: 40 },
      { ...base, _id: 'test-combo-soldout', name: 'Sold Out Item', price: 999, available: false },
      {
        ...base,
        _id: 'test-combo-meal',
        name: 'Burger Combo',
        price: 250,
        productType: 'combo',
        comboItems: [
          { menuItemId: 'test-combo-burger', qty: 1 },
          { menuItemId: 'test-combo-fries', qty: 2 },
          { menuItemId: 'test-combo-drink', qty: 1 },
        ],
      },
      {
        ...base,
        _id: 'test-combo-bad',
        name: 'Broken Combo',
        price: 100,
        productType: 'combo',
        comboItems: [{ menuItemId: 'test-combo-soldout', qty: 1 }],
      },
      {
        ...base,
        _id: 'test-combo-nested',
        name: 'Nested Combo',
        price: 100,
        productType: 'combo',
        comboItems: [{ menuItemId: 'test-combo-meal', qty: 1 }],
      },
    ]);

    // 1. Combo snapshots components with live menu prices.
    const r1 = await computeVendorOrderDraft(vendor, {
      customerName: 'Combo Tester',
      orderType: 'dine_in',
      tableNumber: 'T1',
      paymentMethod: 'cash',
      items: [{ menuItemId: 'test-combo-meal', qty: 2 }],
    });
    assert('combo draft succeeds', Boolean(r1.draft), r1.error);
    const item = r1.draft?.items[0];
    assert('isCombo flag set', item?.isCombo === true);
    assert('combo has 3 components', item?.comboItems?.length === 3, JSON.stringify(item?.comboItems));
    assert(
      'component names snapshotted',
      item?.comboItems?.map((c) => c.name).join(',') === 'Burger,Fries,Soft Drink'
    );
    assert(
      'component qty multiplied by order qty',
      item?.comboItems?.find((c) => c.name === 'Fries')?.qty === 4
    );
    assert(
      'comboOriginalTotal = (150 + 2*80 + 40) * 2 = 700',
      item?.comboOriginalTotal === 700,
      String(item?.comboOriginalTotal)
    );
    assert('lineTotal uses combo price', item?.lineTotal === 500, String(item?.lineTotal));

    // 2. Client cannot inject component prices — draft ignores any client fields.
    const r2 = await computeVendorOrderDraft(vendor, {
      customerName: 'Combo Tester',
      orderType: 'dine_in',
      tableNumber: 'T1',
      paymentMethod: 'cash',
      items: [
        {
          menuItemId: 'test-combo-meal',
          qty: 1,
          // @ts-expect-error client-supplied junk must be ignored
          comboItems: [{ menuItemId: 'test-combo-burger', qty: 1, unitPrice: 1 }],
        },
      ],
    });
    assert('client combo payload ignored', r2.draft?.items[0]?.comboItems?.length === 3);

    // 3. Combo containing an unavailable component is skipped entirely.
    const r3 = await computeVendorOrderDraft(vendor, {
      customerName: 'Combo Tester',
      orderType: 'dine_in',
      tableNumber: 'T1',
      paymentMethod: 'cash',
      items: [{ menuItemId: 'test-combo-bad', qty: 1 }],
    });
    assert('unavailable component drops combo', r3.draft === undefined || r3.draft.items.length === 0);

    // 4. Nested combos are rejected.
    const r4 = await computeVendorOrderDraft(vendor, {
      customerName: 'Combo Tester',
      orderType: 'dine_in',
      tableNumber: 'T1',
      paymentMethod: 'cash',
      items: [{ menuItemId: 'test-combo-nested', qty: 1 }],
    });
    assert('nested combo dropped', r4.draft === undefined || r4.draft.items.length === 0);

    // 5. Single items unaffected.
    const r5 = await computeVendorOrderDraft(vendor, {
      customerName: 'Combo Tester',
      orderType: 'dine_in',
      tableNumber: 'T1',
      paymentMethod: 'cash',
      items: [{ menuItemId: 'test-combo-burger', qty: 1 }],
    });
    assert('single item has no combo flags', r5.draft?.items[0]?.isCombo === undefined);
  } finally {
    await MenuItemModel.deleteMany({ vendorId: VENDOR_ID });
    await mongoose.disconnect();
  }

  console.log(`\nDone. ${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
