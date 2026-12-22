# TableCraft

Multi-tenant restaurant SaaS / POS platform. Restaurant owners get branded QR menus, dine-in/takeaway/delivery ordering, real-time KOT, POS billing, CRM, campaigns, and analytics — all scoped per vendor. A Super Admin console manages vendors, subscription plans, SaaS billing, coupons, quotations, and revenue.

## Tech stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, React Router 7, Motion
- **Backend:** Express 4 + TypeScript (`tsx`), Mongoose 9 (MongoDB Atlas)
- **Realtime:** WebSocket (`ws`) with polling fallback on serverless
- **Payments:** Razorpay / Stripe adapters (`server/payments.ts`), cash fallback
- **Deploy:** Vercel (serverless catch-all `api/[...path].ts`) + Vercel Cron

## Features

### Vendor (restaurant) portal — `/vendor/*`
- Dashboard, live orders, POS billing, QR table menus, menu management
- **Combo products** — bundle existing menu items at a combo price; components can be
  common products or **combo components** (`availabilityType: 'combo_only'`), which are
  hidden from the public menu/POS and can only be sold inside a combo
- Combo builder supports creating new component products inline without leaving the page;
  component individual prices are optional (`price: null`) — only the combo selling price
  is required, and savings are only shown when every component is priced
- Menu management filters by category, product type (single/combo), and usage
  (regular/combo component); deleting a combo-referenced product requires confirmation
- Customers/CRM, campaigns & notification templates, analytics, reviews & feedback
  (live-synced via `review:updated` WebSocket events — new customer reviews appear
  without a page reload)
- Staff users with custom RBAC roles
- **Subscription & Billing** page — plan status, usage vs limits, renewal info

### Public storefront — `/r/:vendorSlug` (QR menu)
- QR/menu browsing with All / Individual Items / Combos filters plus category, search,
  and dietary filters; compact dish cards open a product detail sheet (description,
  add-ons, quantity, combo contents & savings)
- Cart, checkout (cash / verified online payment)
- Order tracking, cancellation, post-completion rating & review
- Reviews are only accepted for **completed orders** and stay `pending` until the vendor approves them

### Super Admin — `/admin/*`
- Platform dashboard, vendors, roles & permissions, offers, settings
- **SaaS & Billing** (`/admin/saas`) with tabs:
  - **Overview (Command Center):** KPIs, sales pipeline, operational alerts, activity feed, Vendor 360 drawer
  - Plans, Feature Management, Pricing & Sales
  - Demo Enquiries, Demo Accounts, Vendor Subscriptions, Usage Analytics, Upgrade Suggestions
  - Quotations, Coupons, Revenue (Module 9.8 MRR/ARR/collected/projected), Subscription History
  - **Operations:** scheduled-job health, manual run, notification monitoring

## Getting started

**Prerequisites:** Node.js 20+

```bash
npm install
cp .env.example .env   # or create .env.local — see variables below
npm run dev            # tsx server.ts — serves API + Vite on http://localhost:3000
```

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | yes | MongoDB Atlas connection string |
| `SESSION_SECRET` | yes (≥16 chars) | HMAC key for session tokens — **must be stable across restarts** |
| `PORT` | no (default 3000) | HTTP port |
| `APP_URL` / `FRONTEND_URL` / `CORS_ORIGINS` | recommended | Public URL + allowed CORS origins |
| `CRON_SECRET` | for cron endpoint | Bearer secret for `GET /api/cron/saas` (≥16 chars) |
| `SUPER_ADMIN_EMAIL` / `_USERNAME` / `_PASSWORD` / `_NAME` | first boot | Seeds the initial super admin (never commit real values) |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`, `STRIPE_*` | optional | Payment gateway credentials |

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `npm start` | Run API + frontend dev server |
| `npm run build` | Production Vite build → `dist/` |
| `npm run lint` | `tsc --noEmit` typecheck |

### Test / verification scripts (`scripts/`)

```bash
npx tsx scripts/test-saas-access.ts        # Phase 9 RBAC/entitlement regression (23 tests)
npx tsx scripts/test-saas-command.ts      # Phase 10 command center (71 tests)
npx tsx scripts/test-saas-operations.ts   # Phase 10 operations console (26 tests)
npx tsx scripts/test-offer-redemptions.ts # Offer redemption limits & slot release (28 tests)
npx tsx scripts/test-combo-draft.ts       # Combo order snapshots (11 tests)
npx tsx scripts/test-combo-only.ts        # Combo-component visibility & purchase guards (20 tests)
npx tsx scripts/test-login-branding.ts    # Login page branding config tests
```

Test scripts sign session tokens via `signSessionToken` (`server/auth.ts`) and clean up their `test-*` documents afterwards.

## Project structure

```
server.ts            Express app — all REST routes, WS server, cron handler
server/
  models.ts          Mongoose schemas + indexes (vendors, orders, bills, reviews,
                     SaaS plans/subscriptions/payments/quotations/coupons/notifications/jobs)
  store.ts           Data-access layer (domain objects ↔ Mongo docs)
  auth.ts            Session tokens (HMAC), requireAuth/requireVendor/requireSuperAdmin,
                     requireVendorPermission RBAC
  saas.ts            SaaS core: entitlements, effective sidebar modules, notifications
  saas-jobs.ts       Scheduled jobs (Mongo lock, idempotent, recentRuns history)
  saas-command.ts    Command Center aggregation (KPIs, pipeline, alerts, activity, vendor 360)
  saas-revenue.ts    Module 9.8 revenue: collected/MRR/ARR/projected (integer paise)
  saas-quotations.ts / saas-coupons.ts / saas-upgrade.ts
  payments.ts        Payment gateway adapters + shared resolveOrderLines()
                     (public checkout & POS order-line validation, combo snapshots)
  menu-visibility.ts Combo-only component visibility rules for the public menu
  tx.ts              Mongo transactions / ambient session helpers
src/
  pages/             Landing, public restaurant pages, admin/*, vendor/*
  pages/AdminSaasPage.tsx   SaaS & Billing console (all tabs)
  pages/CommandCenterTab.tsx Command Center + Vendor360Drawer
  shared/types.ts     Shared domain types
api/[...path].ts     Vercel serverless catch-all → Express app
```

## Deployment (Vercel)

- `vercel.json` rewrites `/api/*` → `api/[...path].ts` and everything else → `index.html` (SPA).
- **Cron:** `vercel.json` schedules `GET /api/cron/saas` hourly — runs SaaS maintenance
  (demo expiry, subscription expiry, renewal reminders, upgrade suggestions) under a Mongo lock.
  Requires `CRON_SECRET` env var; local dev runs the same jobs via `setInterval`.
- WebSocket is unavailable on serverless — the client automatically falls back to polling `GET /api/realtime/events`.
- Set all env vars above in the Vercel project settings.

## Conventions

- Financial amounts are **integer paise**; revenue formulas live only in `server/saas-revenue.ts`.
- Latest-subscription-per-vendor dedupe is shared by entitlements and revenue — keep it consistent.
- All `/api/admin/*` routes require `requireSuperAdmin`; vendor routes enforce module entitlements + RBAC.
- Reviews require a completed order (`orderId`), are deduplicated per order, and land as `pending`.
- `MenuItem.availabilityType` (`'common'` default | `'combo_only'`) controls public visibility:
  combo components are excluded from `/api/public/vendors/:slug` `menuItems` (their names/prices
  ship separately as `comboParts` for combo display) and are rejected with HTTP 400 if ordered
  standalone via checkout or POS. Combo components can never be nested inside other combos.
