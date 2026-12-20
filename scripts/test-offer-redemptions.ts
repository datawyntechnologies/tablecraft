/**
 * Offer redemption limit regression tests.
 *
 * Runs against the configured MONGODB_URI. Creates only temporary test
 * documents (offerKey prefix `vendor:test-vendor-offer:` / codes `TESTOFFER*`)
 * and removes them afterwards. Does NOT modify vendors, orders, or settings.
 *
 * Usage: npx tsx scripts/test-offer-redemptions.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import {
  buildCustomerIdentity,
  computeOfferDiscount,
  normalizeEmailKey,
  normalizePhoneKey,
  releaseOfferRedemption,
  reserveOfferRedemption,
  validateOfferForCustomer,
  voidRedemptionsForOrder,
  type ResolvedOffer,
} from '../server/offer-redemptions.js';
import { OfferRedemptionModel, OfferUsageCounterModel } from '../server/models.js';
import type { SpecialOffer, Vendor } from '../src/shared/types.js';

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

const VENDOR_ID = 'test-offer-vendor';
const OFFER_ID = 'test-offer-1';
const OFFER_KEY = `vendor:${VENDOR_ID}:${OFFER_ID}`;

function fakeOffer(patch: Partial<SpecialOffer> = {}): SpecialOffer {
  return {
    id: OFFER_ID,
    title: 'Test Offer',
    subtitle: '',
    code: 'TESTOFFER1',
    discountType: 'percent',
    discountValue: 10,
    minOrder: 0,
    active: true,
    ...patch,
  };
}

function fakeVendor(offers: SpecialOffer[]): Vendor {
  return {
    id: VENDOR_ID,
    slug: 'test-offer-vendor',
    status: 'active',
    settings: {
      restaurantName: 'Test Vendor',
      specialOffers: offers,
      offerPopup: { enabled: false } as Vendor['settings']['offerPopup'],
    } as Vendor['settings'],
    entitlements: { whatsappAlerts: false, emailAlerts: false, sidebarModules: {} as never },
    loginEmail: 'test-offer@local',
    loginUsername: 'test-offer',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as Vendor;
}

function resolved(offer: SpecialOffer): ResolvedOffer {
  return {
    offerKey: OFFER_KEY,
    scope: 'vendor',
    vendorId: VENDOR_ID,
    offerId: OFFER_ID,
    code: offer.code,
    title: offer.title,
    discountType: offer.discountType,
    discountValue: offer.discountValue,
    minOrder: offer.minOrder || 0,
    active: offer.active !== false,
    perCustomerLimit: offer.perCustomerLimit,
    totalLimit: offer.totalLimit,
    startsAt: offer.startsAt,
    expiresAt: offer.expiresAt,
  };
}

const PHONE_A = '9876543210';
const PHONE_A_FMT = '+91 98765-43210';
const PHONE_B = '9123456789';
const EMAIL_A = 'Guest@Example.com';

async function cleanup() {
  await OfferRedemptionModel.deleteMany({ offerKey: OFFER_KEY });
  await OfferUsageCounterModel.deleteMany({ offerKey: OFFER_KEY });
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI not set');
    process.exit(1);
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  console.log('Connected to MongoDB.\n');

  try {
    await cleanup();

    // ---------- Identity normalization ----------
    console.log('1. Identity normalization & grouping');
    assert('phone strips country code/formatting', normalizePhoneKey(PHONE_A_FMT) === PHONE_A);
    assert('phone last-10 rule', normalizePhoneKey('919876543210') === PHONE_A);
    assert('email lowercases/trims', normalizeEmailKey('  Guest@Example.COM ') === 'guest@example.com');
    const idA1 = buildCustomerIdentity({ customerPhone: PHONE_A, customerName: 'Alice' });
    const idA2 = buildCustomerIdentity({ customerPhone: PHONE_A_FMT, customerEmail: EMAIL_A });
    const shared = idA1.keys.filter((k) => idA2.keys.includes(k));
    assert('same phone different format shares identity key', shared.length === 1, `keys ${idA1.keys} vs ${idA2.keys}`);
    const idB = buildCustomerIdentity({ customerPhone: PHONE_B, customerEmail: 'other@example.com' });
    assert('different phone+email → different identity', !idB.keys.some((k) => idA1.keys.includes(k)));
    const idNameOnly = buildCustomerIdentity({ customerName: 'Alice' });
    const idNameOnly2 = buildCustomerIdentity({ customerName: 'alice' });
    assert('name-only fallback groups same name', idNameOnly.keys.some((k) => idNameOnly2.keys.includes(k)));
    const idPhoneName = buildCustomerIdentity({ customerPhone: PHONE_B, customerName: 'Alice' });
    assert(
      'name never merges when stronger ids exist',
      !idPhoneName.keys.some((k) => idNameOnly.keys.includes(k))
    );

    // ---------- Discount math ----------
    console.log('\n2. Discount computation');
    const o = resolved(fakeOffer());
    assert('percent discount', computeOfferDiscount(o, 1000) === 100);
    const flat = resolved(fakeOffer({ discountType: 'flat', discountValue: 150 }));
    assert('flat discount capped at subtotal', computeOfferDiscount(flat, 100) === 100);
    assert('flat discount normal', computeOfferDiscount(flat, 500) === 150);

    // ---------- Read-only validation ----------
    console.log('\n3. validateOfferForCustomer');
    const vendorLimited = fakeVendor([fakeOffer({ perCustomerLimit: 2, totalLimit: 4 })]);
    const good = await validateOfferForCustomer({
      vendor: vendorLimited,
      code: 'TESTOFFER1',
      subtotal: 500,
      identity: { customerPhone: PHONE_A },
    });
    assert('valid offer passes', good.valid === true && good.discountAmount === 50, JSON.stringify(good));
    const badCode = await validateOfferForCustomer({ vendor: vendorLimited, code: 'NOPE', subtotal: 500 });
    assert('unknown code rejected', badCode.valid === false);
    const minFail = await validateOfferForCustomer({
      vendor: fakeVendor([fakeOffer({ minOrder: 1000 })]),
      code: 'TESTOFFER1',
      subtotal: 500,
    });
    assert('min order enforced', minFail.valid === false);
    const expired = await validateOfferForCustomer({
      vendor: fakeVendor([fakeOffer({ expiresAt: new Date(Date.now() - 86400e3).toISOString() })]),
      code: 'TESTOFFER1',
      subtotal: 500,
    });
    assert('expired offer rejected', expired.valid === false);
    const inactive = await validateOfferForCustomer({
      vendor: fakeVendor([fakeOffer({ active: false })]),
      code: 'TESTOFFER1',
      subtotal: 500,
    });
    assert('inactive offer rejected', inactive.valid === false);

    // ---------- Per-customer limit (atomic reservation) ----------
    console.log('\n4. Per-customer redemption limit');
    const vendor = fakeVendor([fakeOffer({ perCustomerLimit: 2, totalLimit: 5 })]);
    const offer = resolved(fakeOffer({ perCustomerLimit: 2, totalLimit: 5 }));
    const identA = buildCustomerIdentity({ customerPhone: PHONE_A_FMT, customerName: 'Alice' });

    const r1 = await reserveOfferRedemption({
      offer, vendor, subtotal: 500, discountAmount: 50, identity: identA,
      reservationKey: 'test-rsv-1', status: 'redeemed', orderId: 'test-ord-1',
    });
    assert('first redemption reserved', r1.ok === true);
    const r2 = await reserveOfferRedemption({
      offer, vendor, subtotal: 500, discountAmount: 50, identity: identA,
      reservationKey: 'test-rsv-2', status: 'redeemed', orderId: 'test-ord-2',
    });
    assert('second redemption (same formatted phone) reserved', r2.ok === true);
    const r3 = await reserveOfferRedemption({
      offer, vendor, subtotal: 500, discountAmount: 50, identity: identA,
      reservationKey: 'test-rsv-3', status: 'redeemed', orderId: 'test-ord-3',
    });
    assert('third redemption blocked by per-customer limit', r3.ok === false, JSON.stringify(r3));

    // Same person, different identifier presentation still counts together.
    const identAAlt = buildCustomerIdentity({ customerPhone: PHONE_A, customerEmail: EMAIL_A });
    const rAlt = await reserveOfferRedemption({
      offer, vendor, subtotal: 500, discountAmount: 50, identity: identAAlt,
      reservationKey: 'test-rsv-alt', status: 'redeemed', orderId: 'test-ord-alt',
    });
    assert('alternate identity format still blocked', rAlt.ok === false);

    // Different customer can still redeem (total limit 5).
    const identB = buildCustomerIdentity({ customerPhone: PHONE_B });
    const rB1 = await reserveOfferRedemption({
      offer, vendor, subtotal: 500, discountAmount: 50, identity: identB,
      reservationKey: 'test-rsv-b1', status: 'redeemed', orderId: 'test-ord-b1',
    });
    assert('different customer redemption allowed', rB1.ok === true);

    // ---------- Total redemption limit ----------
    console.log('\n5. Total redemption limit');
    const rB2 = await reserveOfferRedemption({
      offer, vendor, subtotal: 500, discountAmount: 50, identity: identB,
      reservationKey: 'test-rsv-b2', status: 'redeemed', orderId: 'test-ord-b2',
    });
    assert('second redemption for customer B allowed', rB2.ok === true);
    const identC = buildCustomerIdentity({ customerPhone: '9000000001' });
    const rC1 = await reserveOfferRedemption({
      offer, vendor, subtotal: 500, discountAmount: 50, identity: identC,
      reservationKey: 'test-rsv-c1', status: 'redeemed', orderId: 'test-ord-c1',
    });
    assert('fifth total redemption allowed', rC1.ok === true);
    const identD = buildCustomerIdentity({ customerPhone: '9000000002' });
    const rD1 = await reserveOfferRedemption({
      offer, vendor, subtotal: 500, discountAmount: 50, identity: identD,
      reservationKey: 'test-rsv-d1', status: 'redeemed', orderId: 'test-ord-d1',
    });
    assert('sixth total redemption blocked by totalLimit=5', rD1.ok === false, JSON.stringify(rD1));

    // ---------- Release / void ----------
    console.log('\n6. Release & void');
    const offerNoLimit = resolved(fakeOffer({ code: 'TESTOFFER1' }));
    const rel = await reserveOfferRedemption({
      offer: offerNoLimit, vendor, subtotal: 500, discountAmount: 50,
      identity: buildCustomerIdentity({ customerPhone: '9000000003' }),
      reservationKey: 'test-rsv-rel', status: 'reserved',
    });
    assert('reservation created for release test', rel.ok === true);
    await releaseOfferRedemption('test-rsv-rel');
    const relDoc = await OfferRedemptionModel.findOne({ reservationKey: 'test-rsv-rel' }).lean();
    assert('released reservation marked released', (relDoc as { status?: string } | null)?.status === 'released');

    const voidCount = await voidRedemptionsForOrder('test-ord-b1');
    assert('voidRedemptionsForOrder voids order redemption', voidCount === 1, `voided ${voidCount}`);
    const afterVoid = await validateOfferForCustomer({
      vendor: fakeVendor([fakeOffer({ perCustomerLimit: 2, totalLimit: 5 })]),
      code: 'TESTOFFER1',
      subtotal: 500,
      identity: { customerPhone: PHONE_B },
    });
    assert('voided slot frees per-customer usage', afterVoid.valid === true, JSON.stringify(afterVoid));

    // Idempotent reservation key
    const dup = await reserveOfferRedemption({
      offer: offerNoLimit, vendor, subtotal: 500, discountAmount: 50,
      identity: buildCustomerIdentity({ customerPhone: '9000000004' }),
      reservationKey: 'test-rsv-1', status: 'redeemed', orderId: 'test-ord-x',
    });
    assert('duplicate reservationKey is idempotent', dup.ok === true);

    await cleanup();
    console.log(`\nDone. ${passed} passed, ${failed} failed.`);
    process.exit(failed > 0 ? 1 : 0);
  } catch (err) {
    console.error(err);
    await cleanup().catch(() => {});
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

void main();
