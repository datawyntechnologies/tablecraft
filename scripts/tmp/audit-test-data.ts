/**
 * READ-ONLY dry-run audit for test/dev records in MongoDB.
 *
 * Scans every collection for reliable test identifiers (test-* ids, test
 * emails, "test"/"dummy"/"sample" names) and prints a cleanup report.
 * NEVER writes to the database.
 *
 * Usage: npx tsx scripts/tmp/audit-test-data.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';

const uri = process.env.MONGODB_URI;
if (!uri) { console.error('MONGODB_URI not set'); process.exit(1); }

// ---------------------------------------------------------------------------
// Detection patterns
// ---------------------------------------------------------------------------
const TEST_RE = /\btest\b|\btesting\b|\bdummy\b|\bfake\b|\bsample\b|\bmock\b/i;
const TEST_ID_RE = /^(test|tmp|debug|dev)[-_]/i;
const TEST_EMAIL_RE = /(@test\.|@example\.|@localhost|test.*@|.*test.*@example)/i;
// "demo" is intentionally NOT auto-classified — demo accounts are legitimate.
const REVIEW_RE = /\bdemo\b|\btrial\b/i;

function str(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && v && 'toString' in v) return String(v);
  return '';
}

interface Hit {
  collection: string;
  id: string;
  identifier: string;
  reason: string;
  related: string;
  action: string;
}

const hits: Hit[] = [];

function classify(
  collection: string,
  doc: Record<string, unknown>,
  fields: string[],
  relatedFn?: (doc: Record<string, unknown>) => Promise<string>,
) {
  const id = str(doc._id);
  const vals = fields.map((f) => str(doc[f])).filter(Boolean);
  const joined = vals.join(' | ');
  const reasons: string[] = [];
  if (TEST_ID_RE.test(id)) reasons.push(`id prefix "${id.split(/[-_]/)[0]}"`);
  if (TEST_EMAIL_RE.test(joined)) reasons.push('test-pattern email');
  if (TEST_RE.test(joined)) reasons.push('test/dummy keyword in fields');
  const isReview = !reasons.length && REVIEW_RE.test(joined);
  if (!reasons.length && !isReview) return;
  hits.push({
    collection,
    id,
    identifier: joined.slice(0, 160) || '(no identifier fields)',
    reason: reasons.length ? reasons.join('; ') : 'contains "demo/trial" keyword — REVIEW (likely legitimate)',
    related: '',
    action: reasons.length ? 'REVIEW → candidate for deletion after reference check' : 'KEEP unless proven otherwise',
  });
  if (relatedFn && reasons.length) {
    void relatedFn(doc).then((rel) => {
      const h = hits.find((x) => x.collection === collection && x.id === id);
      if (h) h.related = rel;
    });
  }
}

async function countRel(coll: string, field: string, value: string): Promise<string> {
  const n = await mongoose.connection.collection(coll).countDocuments({ [field]: value });
  return n ? `${n} ${coll} ref(s) via ${field}` : '';
}

async function audit() {
  await mongoose.connect(uri!, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db!;
  const cols = (await db.listCollections().toArray()).map((c) => c.name);
  console.log(`Connected. Collections (${cols.length}): ${cols.join(', ')}\n`);

  const F = {
    name: ['name', 'restaurantName', 'restaurant_name', 'companyName', 'title', 'label', 'clientName', 'customerName', 'vendorName', 'planName', 'couponName', 'code', 'couponCode'],
    contact: ['email', 'username', 'loginEmail', 'loginUsername', 'phone', 'contactEmail', 'customerPhone', 'customerEmail'],
    ids: ['slug', 'orderNumber', 'quotationNumber', 'vendorSlug', 'invoiceNumber', 'paymentReference', 'idempotencyKey', 'key'],
    misc: ['status', 'kind', 'type', 'channel', 'planId', 'action', 'featureKey', 'limitKey', 'triggerType', 'role', 'scope'],
  };
  const allFields = [...F.name, ...F.contact, ...F.ids, ...F.misc];
  // Nested / collection-specific fields
  const EXTRA: Record<string, string[]> = {
    vendors: ['settings.restaurantName', 'settings.contactEmail', 'settings.contactPhone', 'settings.logoUrl'],
    users: ['name', 'displayName'],
    orders: ['customerName', 'tableNumber'],
    bills: ['invoiceNumber', 'customerName'],
    payments: ['paymentReference', 'idempotencyKey', 'note', 'confirmedBy'],
    saasSubscriptionPayments: ['paymentReference', 'idempotencyKey', 'note', 'confirmedBy'],
    quotations: ['clientName', 'companyName', 'email', 'phone', 'quotationNumber'],
    saasCoupons: ['code', 'name'],
    demoEnquiries: ['name', 'restaurantName', 'phone', 'email'],
    reviews: ['customerName', 'comment', 'reply'],
    campaigns: ['name', 'title', 'message'],
    notificationLogs: ['title', 'body', 'message'],
    saasNotifications: ['kind', 'channel', 'reason'],
    planRecommendations: ['message', 'featureKey', 'limitKey'],
    subscriptionHistory: ['action', 'notes'],
    auditLogs: ['action', 'entity', 'summary'],
    roles: ['name', 'key'],
    offers: ['title', 'code', 'name'],
  };

  const specs: Record<string, { fields?: string[]; related?: (d: Record<string, unknown>) => Promise<string> }> = {
    vendors: {
      related: async (d) => {
        const id = str(d._id);
        const parts = await Promise.all([
          countRel('orders', 'vendorId', id), countRel('bills', 'vendorId', id),
          countRel('customers', 'vendorId', id), countRel('tables', 'vendorId', id),
          countRel('menuItems', 'vendorId', id), countRel('subscriptions', 'vendorId', id),
          countRel('saasSubscriptionPayments', 'vendorId', id), countRel('quotations', 'vendorId', id),
          countRel('demoEnquiries', 'demoVendorId', id), countRel('reviews', 'vendorId', id),
          countRel('campaigns', 'vendorId', id), countRel('notificationLogs', 'vendorId', id),
        ]);
        return parts.filter(Boolean).join('; ') || 'no child records';
      },
    },
    users: { related: async (d) => {
      const vid = str(d.vendorId);
      return vid ? `vendorId=${vid} → ${await countRel('vendors', '_id', vid) ? 'vendor exists' : 'ORPHAN vendorId'}` : 'platform-scoped account';
    }},
    customers: { related: async (d) => {
      const vid = str(d.vendorId);
      return [
        await countRel('orders', 'customerId', str(d._id)),
        await countRel('bills', 'customerId', str(d._id)),
        vid ? `vendorId=${vid}` : '',
      ].filter(Boolean).join('; ');
    }},
    orders: { related: async (d) => {
      const bills = await countRel('bills', 'orderId', str(d._id));
      return bills + '; vendorId=' + str(d.vendorId);
    }},
    bills: { related: async (d) => 'vendorId=' + str(d.vendorId) + '; orderId=' + str(d.orderId) },
    payments: { related: async (d) => 'vendorId=' + str(d.vendorId) + '; subscriptionId=' + str(d.subscriptionId) },
    paymentIntents: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    subscriptions: { related: async (d) => 'vendorId=' + str(d.vendorId) + '; planId=' + str(d.planId) },
    subscriptionHistory: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    subscriptionPlans: {},
    featureDefinitions: {},
    demoEnquiries: { related: async (d) => 'demoVendorId=' + str(d.demoVendorId) + '; convertedSubscriptionId=' + str(d.convertedSubscriptionId) },
    quotations: { related: async (d) => 'vendorId=' + str(d.vendorId) + '; enquiryId=' + str(d.enquiryId) + '; convertedSubscriptionId=' + str(d.convertedSubscriptionId) },
    saasCoupons: { related: async (d) => (await countRel('saasCouponRedemptions', 'couponId', str(d._id))) + ' redemption(s)' },
    saasCouponRedemptions: { related: async (d) => 'couponId=' + str(d.couponId) + '; vendorId=' + str(d.vendorId) + '; subscriptionId=' + str(d.subscriptionId) },
    saasSubscriptionPayments: { related: async (d) => 'vendorId=' + str(d.vendorId) + '; subscriptionId=' + str(d.subscriptionId) },
    saasNotifications: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    planRecommendations: { related: async (d) => 'vendorId=' + str(d.vendorId) + '; planId=' + str(d.suggestedPlanId || d.planId) },
    featureUsageDaily: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    tables: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    menuItems: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    menuCategories: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    reviews: { related: async (d) => 'vendorId=' + str(d.vendorId) + '; customerId=' + str(d.customerId) },
    campaigns: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    notificationLogs: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    notificationTemplates: {},
    auditLogs: { related: async (d) => 'vendorId=' + str(d.vendorId) },
    roles: {},
    platformsettings: {},
    saasScheduledJobs: {},
    rateLimits: { fields: ['_id', 'key'] },
    counters: {},
    migrationstate: {},
    realtimeevents: {},
    tablecraftstates: {},
    tablecraftrealtimeevents: {},
    saasCouponCustomerUsage: { related: async (d) => 'couponId=' + str(d.couponId) + '; vendorId=' + str(d.vendorId) },
    offers: {},
  };

  const counts: Record<string, number> = {};
  for (const name of Object.keys(specs)) {
    if (cols.includes(name)) counts[name] = await db.collection(name).estimatedDocumentCount();
  }
  console.log('Document counts:', JSON.stringify(counts, null, 0));

  for (const [name, spec] of Object.entries(specs)) {
    if (!cols.includes(name)) continue;
    const fields = [...new Set([...(spec.fields || allFields), ...(EXTRA[name] || [])])];
    const proj: Record<string, 1> = { _id: 1 };
    for (const f of fields) proj[f] = 1;
    const docs = await db.collection(name).find({}, { projection: proj }).limit(20000).toArray();
    for (const d of docs) {
      // Flatten one level of nesting (e.g. settings.restaurantName) for matching
      const flat: Record<string, unknown> = { ...d };
      for (const [k, v] of Object.entries(d)) {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) {
            flat[`${k}.${sk}`] = sv;
            flat[sk] = sv; // also match unprefixed nested keys
          }
        }
      }
      classify(name, flat, fields, spec.related);
    }
    if (docs.length >= 20000) console.log(`  ! ${name}: hit scan cap`);
  }

  // Wait for async related lookups
  await new Promise((r) => setTimeout(r, 1500));

  // -------------------------------------------------------------------------
  // Report
  // -------------------------------------------------------------------------
  const strict = hits.filter((h) => !h.reason.startsWith('contains'));
  const review = hits.filter((h) => h.reason.startsWith('contains'));

  console.log('\n=================== DRY-RUN CLEANUP REPORT ===================');
  console.log(`Total flagged: ${hits.length}  (strict test matches: ${strict.length}, demo/trial review: ${review.length})\n`);

  const byColl = new Map<string, Hit[]>();
  for (const h of strict) {
    const arr = byColl.get(h.collection) || [];
    arr.push(h);
    byColl.set(h.collection, arr);
  }
  for (const [coll, list] of [...byColl.entries()].sort()) {
    console.log(`--- ${coll} (${list.length}) ---`);
    for (const h of list) {
      console.log(`  id:        ${h.id}`);
      console.log(`  identifier:${h.identifier}`);
      console.log(`  reason:    ${h.reason}`);
      if (h.related) console.log(`  related:   ${h.related}`);
      console.log(`  action:    ${h.action}`);
      console.log('');
    }
  }
  if (review.length) {
    console.log('--- REVIEW ONLY (demo/trial keywords — likely legitimate, do NOT auto-delete) ---');
    for (const h of review.slice(0, 60)) {
      console.log(`  [${h.collection}] ${h.id} — ${h.identifier.slice(0, 100)}`);
    }
    if (review.length > 60) console.log(`  … and ${review.length - 60} more`);
  }
  console.log('================================================================');
  console.log('NO DELETIONS PERFORMED. Awaiting explicit approval of the record list.');

  await mongoose.disconnect();
}

audit().catch((e) => { console.error(e); process.exit(1); });
