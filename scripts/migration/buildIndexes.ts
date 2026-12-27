/**
 * Builds all schema indexes in the STAGING DB only.
 *
 * HARD GUARD: refuses to run unless the resolved database name contains
 * "staging". Never point this at production.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import {
  VendorModel, UserModel, RoleModel, TableModel, MenuCategoryModel,
  MenuItemModel, OrderModel, BillModel, PaymentModel, PaymentIntentModel,
  CustomerModel, ReviewModel, CampaignModel, NotificationTemplateModel,
  NotificationLogModel, AuditLogModel, SubscriptionPlanModel,
  SubscriptionModel, RealtimeEventModel, CounterModel, MigrationStateModel,
  CustomerSessionModel, OfferRedemptionModel, OfferUsageCounterModel,
  OfferClaimModel, RateLimitModel,
} from '../../server/models.js';

function uriForDb(baseUri: string, dbName: string): string {
  const u = new URL(baseUri);
  u.pathname = `/${dbName}`;
  return u.toString();
}

const base = process.env.STAGING_MONGODB_URI || process.env.MONGODB_URI;
if (!base) throw new Error('STAGING_MONGODB_URI or MONGODB_URI required');
const uri = process.env.STAGING_MONGODB_URI || uriForDb(base, 'tablecraft_staging');

// Pre-flight guard on the URI path itself.
const dbName = new URL(uri).pathname.replace(/^\//, '').split('/')[0];
if (!/staging/i.test(dbName)) {
  throw new Error(`SAFETY STOP: refusing to build indexes on non-staging db "${dbName}"`);
}

await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
const actual = mongoose.connection.name;
if (!/staging/i.test(actual)) {
  await mongoose.disconnect();
  throw new Error(`SAFETY STOP: connected db is "${actual}", not staging`);
}
console.log('db:', actual);

const models = [VendorModel, UserModel, RoleModel, TableModel, MenuCategoryModel,
  MenuItemModel, OrderModel, BillModel, PaymentModel, PaymentIntentModel,
  CustomerModel, ReviewModel, CampaignModel, NotificationTemplateModel,
  NotificationLogModel, AuditLogModel, SubscriptionPlanModel,
  SubscriptionModel, RealtimeEventModel, CounterModel, MigrationStateModel,
  CustomerSessionModel, OfferRedemptionModel, OfferUsageCounterModel,
  OfferClaimModel, RateLimitModel];
for (const m of models) {
  await m.init();
  const idx = await m.collection.indexes();
  console.log(`${m.collection.name}: ${idx.length} indexes`);
}
await mongoose.disconnect();
