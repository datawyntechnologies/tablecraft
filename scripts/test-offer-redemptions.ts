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
  claimOffer,
  computeOfferDiscount,
  getCustomerOfferHistory,
  getPublicOfferCenter,
  normalizeEmailKey,
  normalizePhoneKey,
  releaseOfferRedemption,
  reserveOfferRedemption,
  resolveCustomerId,
  validateOfferForCustomer,
  voidRedemptionsForOrder,
  type ResolvedOffer,
} from '../server/offer-redemptions.js';
import { CustomerModel, OfferClaimModel, OfferRedemptionModel, OfferUsageCounterModel } from '../server/models.js';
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
    maxDiscount: offer.maxDiscount,
    maxClaims: offer.maxClaims,
    description: offer.subtitle || undefined,
    startsAt: offer.startsAt,
    expiresAt: offer.expiresAt,
  };
}

const PHONE_A = '9876543210';
const PHONE_A_FMT = '+91 98765-43210';
const PHONE_B = '9123456789';
const EMAIL_A = 'Guest@Example.com';

async function cleanup() {
  const keys = [
    OFFER_KEY,
    'vendor:test-offer-vendor:oc-1',
    'vendor:test-offer-vendor:oc-2',
    'vendor:test-offer-vendor:oc-3',
    'vendor:test-offer-vendor:oc-4',
    'vendor:test-offer-vendor:oc-5',
    'vendor:test-offer-vendor:conc-1',
    'vendor:test-offer-vendor:sess-1',
    'vendor:test-offer-vendor:hist-1',
    'vendor:test-offer-vendor:hist-2',
  ];
  await OfferRedemptionModel.deleteMany({ offerKey: { $in: keys } });
  await OfferUsageCounterModel.deleteMany({ offerKey: { $in: keys } });
  await OfferClaimModel.deleteMany({ offerKey: { $in: keys } });
  await CustomerModel.deleteMany({ vendorId: VENDOR_ID, name: { $regex: '^TESTHIST' } });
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
    // Customer name is NEVER an identity key — two guests named "Alice" with
    // different contact details are different customers.
    const idNameOnly = buildCustomerIdentity({ customerName: 'Alice' });
    const idNameOnly2 = buildCustomerIdentity({ customerName: 'alice' });
    assert('name alone produces no identity keys', idNameOnly.keys.length === 0 && idNameOnly2.keys.length === 0);
    const idSameNameA = buildCustomerIdentity({ customerName: 'Alice', customerPhone: PHONE_A });
    const idSameNameB = buildCustomerIdentity({ customerName: 'Alice', customerPhone: PHONE_B, customerEmail: 'alice2@example.com' });
    assert(
      'same name + different contacts → distinct identities',
      !idSameNameA.keys.some((k) => idSameNameB.keys.includes(k))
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

    // ---------- Max discount cap ----------
    console.log('\n7. Max discount cap');
    const capped = resolved(fakeOffer({ discountType: 'percent', discountValue: 20, maxDiscount: 100 }));
    assert('percent discount capped by maxDiscount', computeOfferDiscount(capped, 1000) === 100);
    assert('percent discount under cap unaffected', computeOfferDiscount(capped, 300) === 60);
    const cappedFlat = resolved(fakeOffer({ discountType: 'flat', discountValue: 500, maxDiscount: 120 }));
    assert('flat discount capped by maxDiscount', computeOfferDiscount(cappedFlat, 1000) === 120);

    // ---------- Session identity ----------
    console.log('\n8. Persistent session as supplemental identity');
    const sessA = buildCustomerIdentity({ customerSessionId: 'csess-aaa' });
    const sessA2 = buildCustomerIdentity({ customerSessionId: 'csess-aaa', customerPhone: PHONE_B });
    assert(
      'same session id shares identity key across presentations',
      sessA.keys.some((k) => sessA2.keys.includes(k))
    );
    const sessB = buildCustomerIdentity({ customerSessionId: 'csess-bbb' });
    assert('different session → different identity', !sessB.keys.some((k) => sessA.keys.includes(k)));

    // Same customer, NEW browser session but same verified mobile → still blocked.
    const vendorSess = fakeVendor([fakeOffer({ id: 'sess-1', perCustomerLimit: 1 })]);
    const offerSess = {
      ...resolved(fakeOffer({ id: 'sess-1', perCustomerLimit: 1 })),
      offerKey: 'vendor:test-offer-vendor:sess-1',
    };
    const s1 = await reserveOfferRedemption({
      offer: offerSess, vendor: vendorSess, subtotal: 500, discountAmount: 50,
      identity: buildCustomerIdentity({ customerPhone: PHONE_A, customerSessionId: 'csess-one' }),
      reservationKey: 'test-sess-1', status: 'redeemed', orderId: 'test-ord-s1',
    });
    assert('first redemption on session 1 allowed', s1.ok === true);
    const s2 = await reserveOfferRedemption({
      offer: offerSess, vendor: vendorSess, subtotal: 500, discountAmount: 50,
      identity: buildCustomerIdentity({ customerPhone: PHONE_A_FMT, customerSessionId: 'csess-two' }),
      reservationKey: 'test-sess-2', status: 'redeemed', orderId: 'test-ord-s2',
    });
    assert('same mobile on new browser session blocked', s2.ok === false, JSON.stringify(s2));

    // ---------- Claims (copy without redeeming) ----------
    console.log('\n9. Offer claims');
    const vendorClaim = fakeVendor([fakeOffer({ code: 'TESTOFFER1', maxClaims: 2 })]);
    const claim1 = await claimOffer({
      vendor: vendorClaim, code: 'TESTOFFER1',
      identity: { customerPhone: PHONE_A, customerSessionId: 'csess-c1' },
    });
    assert('first claim succeeds', claim1.ok === true && claim1.alreadyClaimed === false, JSON.stringify(claim1));
    const claim1b = await claimOffer({
      vendor: vendorClaim, code: 'TESTOFFER1',
      identity: { customerPhone: PHONE_A_FMT, customerEmail: EMAIL_A, customerSessionId: 'csess-c1b' },
    });
    assert('repeat claim by same customer is idempotent', claim1b.ok === true && claim1b.alreadyClaimed === true, JSON.stringify(claim1b));
    const claim2 = await claimOffer({
      vendor: vendorClaim, code: 'TESTOFFER1',
      identity: { customerPhone: PHONE_B, customerSessionId: 'csess-c2' },
    });
    assert('second distinct customer claim succeeds', claim2.ok === true, JSON.stringify(claim2));
    const claim3 = await claimOffer({
      vendor: vendorClaim, code: 'TESTOFFER1',
      identity: { customerPhone: '9000000009', customerSessionId: 'csess-c3' },
    });
    assert('third claim blocked by maxClaims=2', claim3.ok === false, JSON.stringify(claim3));
    // Claims must not consume redemption slots.
    const redemptionCount = await OfferRedemptionModel.countDocuments({ offerKey: OFFER_KEY, status: { $in: ['redeemed', 'reserved'] } });
    // Active (redeemed/reserved) docs on OFFER_KEY at this point:
    // test-rsv-1, test-rsv-2, test-rsv-b2, test-rsv-c1 = 4
    // (b1 voided, rel released, dup reused test-rsv-1 idempotently; the
    // session-limit test uses its own offerKey).
    const prevRedemptions = 4;
    assert(
      'claims do not create redemption records',
      redemptionCount === prevRedemptions,
      `redemptions=${redemptionCount} expected=${prevRedemptions}`
    );
    // Claim state surfaces in the Offer Center payload.
    const center = await getPublicOfferCenter({
      vendor: vendorClaim,
      identity: { customerPhone: PHONE_A, customerSessionId: 'csess-c1' },
    });
    const centerOffer = center.find((o) => o.code === 'TESTOFFER1');
    assert('offer center marks offer claimed', centerOffer?.claimed === true && centerOffer?.state === 'claimed', JSON.stringify(centerOffer));

    // ---------- Offer Center states & history ----------
    console.log('\n10. Offer Center states & customer history');
    const vendorCenter = fakeVendor([
      fakeOffer({ id: 'oc-1', code: 'OCUSED', perCustomerLimit: 1 }),
      fakeOffer({ id: 'oc-2', code: 'OCEXP', expiresAt: new Date(Date.now() - 86400e3).toISOString() }),
      fakeOffer({ id: 'oc-3', code: 'OCFULL', totalLimit: 1 }),
      fakeOffer({ id: 'oc-4', code: 'OCOK' }),
    ]);
    // Pre-seed a redemption for OCUSED via customer A phone.
    const ocVendorResolved = {
      ...resolved(fakeOffer({ id: 'oc-1', code: 'OCUSED', perCustomerLimit: 1 })),
      offerKey: 'vendor:test-offer-vendor:oc-1',
    };
    await reserveOfferRedemption({
      offer: ocVendorResolved, vendor: vendorCenter, subtotal: 100, discountAmount: 10,
      identity: buildCustomerIdentity({ customerPhone: PHONE_A }),
      reservationKey: 'test-oc-1', status: 'redeemed', orderId: 'test-ord-oc1',
    });
    // Fill OC FULLY via another customer.
    const ocFullResolved = {
      ...resolved(fakeOffer({ id: 'oc-3', code: 'OCFULL', totalLimit: 1 })),
      offerKey: 'vendor:test-offer-vendor:oc-3',
    };
    await reserveOfferRedemption({
      offer: ocFullResolved, vendor: vendorCenter, subtotal: 100, discountAmount: 10,
      identity: buildCustomerIdentity({ customerPhone: PHONE_B }),
      reservationKey: 'test-oc-3', status: 'redeemed', orderId: 'test-ord-oc3',
    });
    const centerA = await getPublicOfferCenter({
      vendor: vendorCenter,
      identity: { customerPhone: PHONE_A },
    });
    const byCode = (c: string) => centerA.find((o) => o.code === c);
    assert('used offer state = used', byCode('OCUSED')?.state === 'used', JSON.stringify(byCode('OCUSED')));
    assert('expired offer state = expired', byCode('OCEXP')?.state === 'expired');
    assert('fully redeemed state = fully_redeemed', byCode('OCFULL')?.state === 'fully_redeemed');
    assert('healthy offer state = available', byCode('OCOK')?.state === 'available');
    const historyA = await getCustomerOfferHistory({
      vendor: vendorCenter,
      identity: { customerPhone: PHONE_A },
    });
    assert('customer history contains own redemption', historyA.some((h) => h.code === 'OCUSED' && h.orderId === 'test-ord-oc1'), JSON.stringify(historyA));
    assert('history hides other customers redemptions', !historyA.some((h) => h.code === 'OCFULL'));

    // Disabled offers are hidden from the Offer Center entirely.
    const vendorDisabled = fakeVendor([fakeOffer({ id: 'oc-5', code: 'OCOFF', active: false })]);
    const centerDisabled = await getPublicOfferCenter({ vendor: vendorDisabled, identity: {} });
    assert('disabled offer hidden from offer center', !centerDisabled.some((o) => o.code === 'OCOFF'));

    // ---------- Concurrency: total limit under parallel checkouts ----------
    console.log('\n11. Concurrent redemption cannot exceed total limit');
    const offerConc = {
      ...resolved(fakeOffer({ id: 'conc-1', code: 'TESTOFFER1', totalLimit: 3 })),
      offerKey: 'vendor:test-offer-vendor:conc-1',
    };
    const vendorConc = fakeVendor([fakeOffer({ id: 'conc-1', code: 'TESTOFFER1', totalLimit: 3 })]);
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        reserveOfferRedemption({
          offer: offerConc, vendor: vendorConc, subtotal: 100, discountAmount: 10,
          identity: buildCustomerIdentity({ customerPhone: `97000000${String(i).padStart(2, '0')}` }),
          reservationKey: `test-conc-${i}`, status: 'redeemed', orderId: `test-ord-conc-${i}`,
        })
      )
    );
    const okCount = results.filter((r) => r.ok).length;
    assert('exactly totalLimit reservations succeed under concurrency', okCount === 3, `ok=${okCount}`);

    // Duplicate checkout requests (same reservationKey) never double-count.
    // Uses the unlimited offer — the conc offer's totalLimit is already spent.
    const dupResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        reserveOfferRedemption({
          offer: offerNoLimit, vendor, subtotal: 100, discountAmount: 10,
          identity: buildCustomerIdentity({ customerPhone: '9700000099' }),
          reservationKey: 'test-dup-same', status: 'redeemed', orderId: 'test-ord-dup',
        })
      )
    );
    assert('duplicate checkout requests all idempotent', dupResults.every((r) => r.ok));
    const dupCount = await OfferRedemptionModel.countDocuments({ reservationKey: 'test-dup-same' });
    assert('only one redemption doc per reservationKey', dupCount === 1, `docs=${dupCount}`);

    // ---------- Cross-vendor isolation ----------
    console.log('\n12. Vendor isolation');
    const vendorB = {
      ...fakeVendor([]),
      id: 'other-vendor',
      slug: 'other-vendor',
    } as Vendor;
    const crossCheck = await validateOfferForCustomer({
      vendor: vendorB,
      code: 'TESTOFFER1',
      subtotal: 500,
      identity: { customerPhone: PHONE_A },
    });
    assert('vendor B cannot redeem vendor A coupon code', crossCheck.valid === false, JSON.stringify(crossCheck));

    // ---------- Masked identifiers stored ----------
    console.log('\n13. Masked PII on redemption docs');
    const maskedDoc = (await OfferRedemptionModel.findOne({ reservationKey: 'test-rsv-1' }).lean()) as {
      maskedPhone?: string; maskedEmail?: string;
    } | null;
    assert('masked phone stored', maskedDoc?.maskedPhone === '******3210', JSON.stringify(maskedDoc));

    // ---------- History-based identity matching (no OTP) ----------
    console.log('\n14. Customer history identity matching');
    const histKey = 'vendor:test-offer-vendor:hist-1';
    const vendorHist = fakeVendor([fakeOffer({ id: 'hist-1', code: 'TESTOFFER1', perCustomerLimit: 1 })]);
    const offerHist = {
      ...resolved(fakeOffer({ id: 'hist-1', code: 'TESTOFFER1', perCustomerLimit: 1 })),
      offerKey: histKey,
    };
    const histReserve = (identity: Parameters<typeof reserveOfferRedemption>[0]['identity'], key: string) =>
      reserveOfferRedemption({
        offer: offerHist, vendor: vendorHist, subtotal: 100, discountAmount: 10,
        identity, reservationKey: key, status: 'redeemed', orderId: `ord-${key}`,
      });

    // 1. Same mobile, different guest session → blocked.
    const h1 = await histReserve(buildCustomerIdentity({ customerPhone: PHONE_A, customerSessionId: 'cs-h1' }), 'h-1');
    assert('hist: first redemption allowed', h1.ok === true);
    const h2 = await histReserve(buildCustomerIdentity({ customerPhone: PHONE_A_FMT, customerSessionId: 'cs-h2' }), 'h-2');
    assert('hist: same mobile new session blocked', h2.ok === false, JSON.stringify(h2));

    // Fresh offer key for the next scenarios (perCustomerLimit=1 already spent above).
    const histKey2 = 'vendor:test-offer-vendor:hist-2';
    const vendorHist2 = fakeVendor([fakeOffer({ id: 'hist-2', code: 'TESTOFFER1', perCustomerLimit: 1 })]);
    const offerHist2 = { ...offerHist, offerId: 'hist-2', offerKey: histKey2 };
    const histReserve2 = (identity: Parameters<typeof reserveOfferRedemption>[0]['identity'], key: string) =>
      reserveOfferRedemption({
        offer: offerHist2, vendor: vendorHist2, subtotal: 100, discountAmount: 10,
        identity, reservationKey: key, status: 'redeemed', orderId: `ord-${key}`,
      });
    await OfferUsageCounterModel.deleteMany({ offerKey: histKey2 });
    await OfferRedemptionModel.deleteMany({ offerKey: histKey2 });

    // 2. Same email, different session → blocked.
    const e1 = await histReserve2(buildCustomerIdentity({ customerEmail: EMAIL_A, customerSessionId: 'cs-e1' }), 'e-1');
    assert('hist: email first redemption allowed', e1.ok === true);
    const e2 = await histReserve2(buildCustomerIdentity({ customerEmail: 'guest@example.com', customerSessionId: 'cs-e2' }), 'e-2');
    assert('hist: same email new session blocked', e2.ok === false, JSON.stringify(e2));

    // 3. Same phone, different email → blocked (shared phone key matches).
    const p1 = await histReserve2(buildCustomerIdentity({ customerPhone: PHONE_B, customerEmail: 'b1@example.com', customerSessionId: 'cs-p1' }), 'p-1');
    assert('hist: new phone+email customer allowed', p1.ok === true, JSON.stringify(p1));
    await OfferUsageCounterModel.deleteMany({ offerKey: histKey2 });
    await OfferRedemptionModel.deleteMany({ offerKey: histKey2 });
    const p2 = await histReserve2(buildCustomerIdentity({ customerPhone: PHONE_B, customerEmail: 'b2@example.com', customerSessionId: 'cs-p2' }), 'p-2');
    assert('hist: first redemption for phone B allowed', p2.ok === true);
    const p3 = await histReserve2(buildCustomerIdentity({ customerPhone: '+91 91234-56789', customerEmail: 'b3@example.com', customerSessionId: 'cs-p3' }), 'p-3');
    assert('hist: same phone different email blocked', p3.ok === false, JSON.stringify(p3));

    // 4. Same email, different phone → blocked.
    await OfferUsageCounterModel.deleteMany({ offerKey: histKey2 });
    await OfferRedemptionModel.deleteMany({ offerKey: histKey2 });
    const m1 = await histReserve2(buildCustomerIdentity({ customerPhone: '9000000011', customerEmail: 'shared@example.com', customerSessionId: 'cs-m1' }), 'm-1');
    assert('hist: shared-email first allowed', m1.ok === true, JSON.stringify(m1));
    const m2 = await histReserve2(buildCustomerIdentity({ customerPhone: '9000000012', customerEmail: 'shared@example.com', customerSessionId: 'cs-m2' }), 'm-2');
    assert('hist: same email different phone blocked', m2.ok === false, JSON.stringify(m2));

    // 5. Same name, different phone AND email → allowed (name not identity).
    await OfferUsageCounterModel.deleteMany({ offerKey: histKey2 });
    await OfferRedemptionModel.deleteMany({ offerKey: histKey2 });
    const n1 = await histReserve2(buildCustomerIdentity({ customerName: 'Same Name', customerPhone: '9000000021', customerEmail: 'n1@example.com', customerSessionId: 'cs-n1' }), 'n-1');
    const n2 = await histReserve2(buildCustomerIdentity({ customerName: 'Same Name', customerPhone: '9000000022', customerEmail: 'n2@example.com', customerSessionId: 'cs-n2' }), 'n-2');
    assert('hist: same name different contacts both allowed', n1.ok === true && n2.ok === true, `n1=${JSON.stringify(n1)} n2=${JSON.stringify(n2)}`);

    // 6. Authenticated/CRM customerId matches previous history across contacts.
    await OfferUsageCounterModel.deleteMany({ offerKey: histKey2 });
    await OfferRedemptionModel.deleteMany({ offerKey: histKey2 });
    const c1 = await histReserve2(buildCustomerIdentity({ customerId: 'crm-cust-1', customerPhone: '9000000031', customerSessionId: 'cs-c1' }), 'c-1');
    assert('hist: customerId first redemption allowed', c1.ok === true);
    const c2 = await histReserve2(buildCustomerIdentity({ customerId: 'crm-cust-1', customerPhone: '9000000032', customerEmail: 'c2@example.com', customerSessionId: 'cs-c2' }), 'c-2');
    assert('hist: same customerId different contacts blocked', c2.ok === false, JSON.stringify(c2));

    // 7. CRM resolution: phone match returns customer id; conflicting
    //    phone/email matches do NOT merge — phone wins, email profile untouched.
    await CustomerModel.insertMany([
      { _id: 'cust-phone-match', vendorId: VENDOR_ID, name: 'TESTHIST Phone', phone: '+91 98765-43210', email: 'phonecust@example.com', createdAt: new Date().toISOString() },
      { _id: 'cust-email-match', vendorId: VENDOR_ID, name: 'TESTHIST Email', phone: '9000000099', email: 'emailcust@example.com', createdAt: new Date().toISOString() },
    ]);
    const byPhone = await resolveCustomerId(VENDOR_ID, { customerPhone: PHONE_A_FMT });
    assert('crm: normalized phone resolves customer', byPhone === 'cust-phone-match', String(byPhone));
    const byEmail = await resolveCustomerId(VENDOR_ID, { customerEmail: 'EMAILCUST@example.com' });
    assert('crm: normalized email resolves customer', byEmail === 'cust-email-match', String(byEmail));
    // Conflict: phone belongs to cust-phone-match, email to cust-email-match →
    // phone (primary) wins; the email profile is NOT merged or overwritten.
    const conflict = await resolveCustomerId(VENDOR_ID, { customerPhone: PHONE_A, customerEmail: 'emailcust@example.com' });
    assert('crm: conflicting phone/email does not merge profiles', conflict === 'cust-phone-match', String(conflict));
    const emailProfile = (await CustomerModel.findById('cust-email-match').lean()) as { phone?: string } | null;
    assert('crm: conflicting email profile unchanged', emailProfile?.phone === '9000000099');

    // 8. Per-customer limit with NO usable identity at all → rejected.
    const noId = await histReserve2(buildCustomerIdentity({}), 'no-id-1');
    assert('hist: perCustomerLimit without any identity rejected', noId.ok === false, JSON.stringify(noId));

    // 9. Session-only identity still groups within the same session.
    await OfferUsageCounterModel.deleteMany({ offerKey: histKey2 });
    await OfferRedemptionModel.deleteMany({ offerKey: histKey2 });
    const sOnly1 = await histReserve2(buildCustomerIdentity({ customerSessionId: 'cs-only' }), 's-only-1');
    assert('hist: session-only first redemption allowed', sOnly1.ok === true, JSON.stringify(sOnly1));
    const sOnly2 = await histReserve2(buildCustomerIdentity({ customerSessionId: 'cs-only' }), 's-only-2');
    assert('hist: same session second redemption blocked', sOnly2.ok === false, JSON.stringify(sOnly2));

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
