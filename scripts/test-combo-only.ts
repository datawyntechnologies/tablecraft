/**
 * Combo-only component tests.
 *
 * Covers:
 *  - computeVendorOrderDraft: combo-only products cannot be ordered standalone,
 *    but work as components inside combos (server-side price snapshots).
 *  - toPublicMenuItems / buildComboParts: public menu excludes combo-only
 *    products while still resolving their names/prices inside combos.
 *
 * Inserts temporary menu items (prefix `test-conly-`) for a fake vendor and
 * cleans up afterwards.
 *
 * Usage: npx tsx scripts/test-combo-only.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { computeVendorOrderDraft, resolveOrderLines } from '../server/payments.js';
import { MenuItemModel } from '../server/models.js';
import {
  buildComboParts,
  isComboOnlyProduct,
  toPublicMenuItems,
} from '../server/menu-visibility.js';
import type { MenuItem, Vendor } from '../src/shared/types.js';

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

const VENDOR_ID = 'test-conly-vendor';

const vendor = {
  id: VENDOR_ID,
  slug: 'test-conly',
  status: 'active',
  settings: {
    restaurantName: 'ComboOnly Test Kitchen',
    taxPercentage: 5,
    orderTypes: { dineIn: true, takeaway: true, delivery: true, deliveryFee: 0, freeDeliveryAbove: 0 },
    paymentMethods: { cash: true, card: true, upi: true },
    specialOffers: [],
    currencySymbol: '₹',
  },
} as unknown as Vendor;

function fakeItem(partial: Partial<MenuItem> & { id: string }): MenuItem {
  return {
    vendorId: VENDOR_ID,
    name: partial.id,
    description: '',
    category: 'Mains',
    price: 100,
    dietary: 'veg',
    imageUrl: '',
    available: true,
    prepTimeMins: 10,
    modifiers: [],
    ...partial,
  } as MenuItem;
}

async function main() {
  // --- Pure visibility helpers (no DB) ---
  console.log('Public menu visibility helpers');
  const common = fakeItem({ id: 'a-common' });
  const comboOnly = fakeItem({ id: 'a-comboonly', availabilityType: 'combo_only' });
  const legacy = fakeItem({ id: 'a-legacy' }); // no availabilityType field
  delete (legacy as { availabilityType?: string }).availabilityType;

  assert('combo_only detected', isComboOnlyProduct(comboOnly));
  assert('common not combo-only', !isComboOnlyProduct(common));
  assert('missing field defaults to common', !isComboOnlyProduct(legacy));

  const publicItems = toPublicMenuItems([common, comboOnly, legacy]);
  assert(
    'public menu excludes combo-only items',
    publicItems.map((m) => m.id).join(',') === 'a-common,a-legacy',
    publicItems.map((m) => m.id).join(',')
  );

  const comboDish = fakeItem({
    id: 'a-meal',
    productType: 'combo',
    price: 399,
    comboItems: [
      { menuItemId: 'a-common', qty: 1 },
      { menuItemId: 'a-comboonly', qty: 2 },
    ],
  });
  const parts = buildComboParts([common, comboOnly, legacy, comboDish], [common, comboDish]);
  assert('combo parts resolve common component', parts['a-common']?.name === 'a-common');
  assert(
    'combo parts resolve combo-only component',
    parts['a-comboonly']?.name === 'a-comboonly' && parts['a-comboonly']?.price === 100
  );
  assert('unrelated items absent from combo parts', !('a-legacy' in parts));

  // --- Order draft (DB-backed) ---
  const uri = process.env.MONGODB_URI;
  if (uri) {
    console.log('Order draft validation (DB)');
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
    const base = { vendorId: VENDOR_ID, available: true, category: 'Mains' };
    try {
      await MenuItemModel.deleteMany({ vendorId: VENDOR_ID });
      await MenuItemModel.insertMany([
        { ...base, _id: 'test-conly-burger', name: 'Burger', price: 150 },
        {
          ...base,
          _id: 'test-conly-secret-fries',
          name: 'Secret Fries',
          price: 80,
          availabilityType: 'combo_only',
        },
        {
          ...base,
          _id: 'test-conly-meal',
          name: 'Movie Night Combo',
          price: 399,
          productType: 'combo',
          comboItems: [
            { menuItemId: 'test-conly-burger', qty: 1 },
            { menuItemId: 'test-conly-secret-fries', qty: 2 },
          ],
        },
        {
          ...base,
          _id: 'test-conly-plain-sauce',
          name: 'Secret Sauce',
          price: null, // combo component with no individual price
          availabilityType: 'combo_only',
        },
        {
          ...base,
          _id: 'test-conly-family',
          name: 'Family Chicken Combo',
          price: 499,
          productType: 'combo',
          comboItems: [
            { menuItemId: 'test-conly-burger', qty: 1 },
            { menuItemId: 'test-conly-plain-sauce', qty: 2 },
          ],
        },
      ]);

      // 1. Combo-only product cannot be ordered standalone — hard 400 error,
      //    never a silent drop or partial order.
      const r1 = await computeVendorOrderDraft(vendor, {
        customerName: 'ComboOnly Tester',
        orderType: 'dine_in',
        tableNumber: 'T1',
        paymentMethod: 'cash',
        items: [{ menuItemId: 'test-conly-secret-fries', qty: 1 }],
      });
      assert('combo-only standalone rejected with error', r1.draft === undefined && Boolean(r1.error));
      assert(
        'combo-only error message is clear',
        /combo-only/i.test(r1.error || '') && /cannot be ordered on its own/i.test(r1.error || ''),
        r1.error
      );
      assert('rejection uses HTTP 400 status', r1.status === 400, String(r1.status));

      // 2. Same product works inside a combo with server-side prices.
      const r2 = await computeVendorOrderDraft(vendor, {
        customerName: 'ComboOnly Tester',
        orderType: 'dine_in',
        tableNumber: 'T1',
        paymentMethod: 'cash',
        items: [{ menuItemId: 'test-conly-meal', qty: 1 }],
      });
      const item = r2.draft?.items[0];
      assert('combo draft succeeds', Boolean(r2.draft), r2.error);
      assert('combo has 2 components', item?.comboItems?.length === 2);
      assert(
        'combo-only component snapshotted',
        Boolean(
          item?.comboItems?.some(
            (c) => c.name === 'Secret Fries' && c.qty === 2 && c.unitPrice === 80
          )
        )
      );
      assert(
        'comboOriginalTotal uses server prices (150 + 2*80 = 310)',
        item?.comboOriginalTotal === 310,
        String(item?.comboOriginalTotal)
      );

      // 3. Client cannot inject component prices.
      const r3 = await computeVendorOrderDraft(vendor, {
        customerName: 'ComboOnly Tester',
        orderType: 'dine_in',
        tableNumber: 'T1',
        paymentMethod: 'cash',
        items: [
          {
            menuItemId: 'test-conly-meal',
            qty: 1,
            // @ts-expect-error client-supplied junk must be ignored
            comboItems: [{ menuItemId: 'test-conly-burger', qty: 1, unitPrice: 1 }],
          },
        ],
      });
      assert(
        'client combo payload ignored',
        r3.draft?.items[0]?.comboOriginalTotal === 310,
        String(r3.draft?.items[0]?.comboOriginalTotal)
      );

      // 4. Mixed cart is rejected outright — no partial order is created.
      const r4 = await computeVendorOrderDraft(vendor, {
        customerName: 'ComboOnly Tester',
        orderType: 'dine_in',
        tableNumber: 'T1',
        paymentMethod: 'cash',
        items: [
          { menuItemId: 'test-conly-burger', qty: 1 },
          { menuItemId: 'test-conly-secret-fries', qty: 3 },
        ],
      });
      assert(
        'mixed cart with combo-only line rejected entirely',
        r4.draft === undefined && /combo-only/i.test(r4.error || ''),
        r4.error || 'draft created'
      );

      // 5. POS path — resolveOrderLines is the shared resolver used by
      //    /api/vendor/pos/orders, so these cover POS validation too.
      const posMenu = [
        {
          id: 'test-conly-burger',
          vendorId: VENDOR_ID,
          name: 'Burger',
          price: 150,
          available: true,
          productType: 'single',
          availabilityType: 'common',
          dietary: 'veg',
          category: 'Mains',
          description: '',
          imageUrl: '',
          prepTimeMins: 10,
          modifiers: [],
          comboItems: [],
        },
        {
          id: 'test-conly-secret-fries',
          vendorId: VENDOR_ID,
          name: 'Secret Fries',
          price: 80,
          available: true,
          productType: 'single',
          availabilityType: 'combo_only',
          dietary: 'veg',
          category: 'Mains',
          description: '',
          imageUrl: '',
          prepTimeMins: 10,
          modifiers: [],
          comboItems: [],
        },
        {
          id: 'test-conly-meal',
          vendorId: VENDOR_ID,
          name: 'Movie Night Combo',
          price: 399,
          available: true,
          productType: 'combo',
          availabilityType: 'common',
          dietary: 'veg',
          category: 'Mains',
          description: '',
          imageUrl: '',
          prepTimeMins: 10,
          modifiers: [],
          comboItems: [
            { menuItemId: 'test-conly-burger', qty: 1 },
            { menuItemId: 'test-conly-secret-fries', qty: 2 },
          ],
        },
      ] as unknown as MenuItem[];

      const posReject = resolveOrderLines(posMenu, [{ menuItemId: 'test-conly-secret-fries', qty: 1 }], {
        clampQty: false,
      });
      assert(
        'POS resolver rejects combo-only standalone',
        'error' in posReject && /combo-only/i.test(posReject.error),
        JSON.stringify(posReject)
      );

      const posCombo = resolveOrderLines(posMenu, [{ menuItemId: 'test-conly-meal', qty: 1 }], {
        clampQty: false,
      });
      assert(
        'POS resolver allows combo containing combo-only component',
        'items' in posCombo && posCombo.items[0]?.isCombo === true && posCombo.items[0]?.comboItems?.length === 2,
        JSON.stringify(posCombo)
      );

      // 6. Tenant isolation — ids from another vendor are not in this
      //    vendor's menu, so they resolve to nothing and the caller 400s.
      const foreign = resolveOrderLines(posMenu, [{ menuItemId: 'other-vendor-item', qty: 1 }], {
        clampQty: false,
      });
      assert(
        'foreign vendor product resolves to no items',
        'items' in foreign && foreign.items.length === 0,
        JSON.stringify(foreign)
      );
      const foreignDraft = await computeVendorOrderDraft(vendor, {
        customerName: 'ComboOnly Tester',
        orderType: 'dine_in',
        tableNumber: 'T1',
        paymentMethod: 'cash',
        items: [{ menuItemId: 'other-vendor-item', qty: 1 }],
      });
      assert(
        'foreign vendor product rejected at checkout',
        foreignDraft.draft === undefined && Boolean(foreignDraft.error),
        foreignDraft.error
      );
      // 7. Unpriced combo components: null price is preserved in the order
      //    snapshot (never coerced to 0) and no misleading original total /
      //    savings is produced when any component lacks a price.
      const r7 = await computeVendorOrderDraft(vendor, {
        customerName: 'ComboOnly Tester',
        orderType: 'dine_in',
        tableNumber: 'T1',
        paymentMethod: 'cash',
        items: [{ menuItemId: 'test-conly-family', qty: 1 }],
      });
      const famItem = r7.draft?.items[0];
      assert('combo with unpriced component drafts', Boolean(r7.draft), r7.error);
      const sauceSnap = famItem?.comboItems?.find((c) => c.name === 'Secret Sauce');
      assert(
        'unpriced component snapshot keeps unitPrice null',
        sauceSnap !== undefined && sauceSnap.unitPrice === null,
        JSON.stringify(sauceSnap)
      );
      assert(
        'comboOriginalTotal omitted when a component is unpriced',
        famItem?.comboOriginalTotal === undefined,
        String(famItem?.comboOriginalTotal)
      );

      // 8. Fully priced combo still reports the original total.
      const r8 = await computeVendorOrderDraft(vendor, {
        customerName: 'ComboOnly Tester',
        orderType: 'dine_in',
        tableNumber: 'T1',
        paymentMethod: 'cash',
        items: [{ menuItemId: 'test-conly-meal', qty: 2 }],
      });
      assert(
        'fully priced combo original total scales with qty',
        r8.draft?.items[0]?.comboOriginalTotal === 620,
        String(r8.draft?.items[0]?.comboOriginalTotal)
      );
    } finally {
      await MenuItemModel.deleteMany({ vendorId: VENDOR_ID });
      await mongoose.disconnect();
    }
  } else {
    console.log('MONGODB_URI not set — skipped DB-backed draft tests.');
  }

  console.log(`\nDone. ${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
