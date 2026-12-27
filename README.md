# TableCraft

Multi-tenant restaurant SaaS / POS platform. Restaurant owners get branded QR menus, dine-in/takeaway/delivery ordering, real-time KOT, POS billing, CRM, campaigns, and analytics — all scoped per vendor. A Super Admin console manages vendors, subscription plans, SaaS billing, coupons, quotations, and revenue.

## Tech stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, React Router 7, Motion
- **Backend:** Express 4 + TypeScript (`tsx`), Mongoose 9 (MongoDB Atlas)
- **Realtime:** WebSocket (`ws`) with polling fallback on serverless
- **Payments:** Razorpay / Stripe adapters (`server/payments.ts`), cash fallback
- **Deploy:** Vercel (serverless catch-all `api/[...path].ts`) + Vercel Cron

## Features

### Public storefront — landing, directory & QR menu
- Marketing landing page, restaurant directory (`/restaurants`) with search, and
  public pricing page (`/api/public/pricing`)
- **Demo enquiries** — public lead capture form feeding the admin sales pipeline
- Branded QR menu at `/r/:vendorSlug` — vendor logo, colors, hero banner, and
  opening hours; graceful fallbacks when branding assets are missing
- Menu browsing with All / Individual Items / Combos filters plus category,
  search, and dietary filters; compact dish cards (veg/non-veg, tags, badges,
  ratings) open a product detail sheet (description, add-ons, quantity, combo
  contents & savings)
- **Offers** — coupon-code offers validated at checkout (percent/flat discount,
  min-order, per-customer & total redemption limits, validity windows), an
  offers page, and a configurable promotional popup with dwell-time trigger and
  per-guest usage badges
- Cart & checkout supporting dine-in / takeaway / delivery (delivery fee),
  cash or verified online payment (Razorpay/Stripe payment intent + verify)
- Live order tracking with per-order-type status steps, order cancellation,
  and post-completion rating & review
- **Customer order continuity** — persistent per-vendor guest sessions
  (`tcs_` bearer token in `localStorage` + HttpOnly `tc_cs` cookie, only the
  SHA-256 hash stored server-side, 30-day sliding expiry) let customers close
  the browser and recover orders via **My Orders**; each order also gets a
  one-time `tkt_` tracking token for secure cross-device recovery (`?track=`);
  dine-in orders share an atomic per-table `diningSessionId` epoch
- Reviews are only accepted for **completed orders**, are deduplicated per
  order, and stay `pending` until the vendor approves them
- SEO controls per vendor (meta title/description/keywords, OpenGraph tags,
  sitemap + robots.txt)

### Vendor (restaurant) portal — `/vendor/*`
- **Dashboard** — KPIs, 24h order & revenue velocity chart, top categories,
  recent orders; live updates over WebSocket with polling fallback
- **Live Orders & KOT** — order pipeline by status/mode/table, kitchen order
  tickets showing full combo contents, sound alerts for new orders, bulk
  selection & deletion
- **POS Billing & Tables** (`pos_billing` module)
  - Table grid with per-table unpaid-order aggregation and bill merging
  - Walk-in billing (dine-in/takeaway) with optional immediate settlement
  - Quick "send to KOT (unpaid)" tickets settled later per customer
  - Payment modes: UPI, card, cash, and **split payments** (cash + UPI + card)
  - Printable receipts; settled-bill register with search, payment filter,
    multi-select and bulk delete
- **QR Codes & Table Setup** (`qr_tables` module) — create dining tables,
  per-table QR codes with PNG download and copyable menu URL
- **Menu Management**
  - Categories CRUD, dish photos/descriptions/tags/ratings/add-ons, dietary &
    availability controls, search + product-type/usage filters, bulk delete
  - **Combo products** — bundle existing menu items at a combo price;
    components can be common products or **combo components**
    (`availabilityType: 'combo_only'`), hidden from the public menu/POS and
    sellable only inside a combo
  - Combo builder supports inline component creation; component prices are
    optional (`price: null`) — only the combo price is required, and savings
    display only when every component is priced
  - Deleting a combo-referenced product requires confirmation; combo
    components can never be nested inside other combos
- **Offers & Promotional Popup** (`offers` module) — percent/flat discounts
  with min-order, per-customer/total redemption caps, validity windows,
  redemption stats, and the timed popup card configuration
- **Campaigns** (`campaigns` module) — WhatsApp & email broadcasts targeted by
  customer tag (All / VIP / Repeat / New), reusable message templates, and a
  delivery log; channels gated by platform entitlements
- **CRM & Customers** (`crm` module) — guest profiles with order history,
  search, pagination, and bulk delete
- **Reviews & Feedback** (`reviews` module) — approve/hide/delete reviews and
  post public replies; new reviews arrive live via `review:updated` WebSocket
  events without a page reload
- **Analytics & Reports** (`analytics` module) — revenue by category,
  dine-in/takeaway/delivery split, top-selling dishes
- **Users & Roles** (`users` module) — staff accounts with custom RBAC roles
  and per-module permissions (view/create/edit/delete/update_status per
  module)
- **Vendor Settings & Website Branding** (`settings` module)
  - Company/restaurant profile, website theme colors, QR menu surface theme,
    hero banner presets, opening hours
  - Notification preferences (WhatsApp/email alerts subject to entitlements)
  - Fulfillment modes (dine-in/takeaway/delivery + delivery fee) and payment
    methods (UPI ID, etc.)
  - SEO & social metadata, promotional popup shortcut
  - **Login page branding** — draft/publish/restore tenant-specific login
    content; empty fields inherit platform defaults; never affects other
    vendors
- **Subscription & Billing** — plan status, usage vs limits, renewal info, and
  in-app upgrade recommendations (dismissible)

### Authentication & branding
- Unified login for super admin, vendors, and staff with role/permission-based
  redirects (`/admin/*` vs `/vendor/*`)
- **Dynamic login branding** — platform default managed by Super Admin plus
  per-vendor overrides resolved by vendor slug; content, colors, logo, and
  background image are fetched from the backend (`/api/public/login-branding`)
  with draft → publish → restore workflow, no rebuild required

### Super Admin — `/admin/*`
- Platform dashboard and vendor management (create/edit/delete vendors, portal
  credentials, per-vendor table setup)
- Roles & permissions, platform offers, and platform settings (logo, brand
  colors, social links, SEO, login page branding)
- **SaaS & Billing** (`/admin/saas`) with tabs:
  - **Overview (Command Center):** KPIs, sales pipeline, operational alerts,
    activity feed, Vendor 360 drawer
  - Plans (CRUD, duplicate, ordering), Feature Management, Pricing & Sales
  - Demo Enquiries & Leads pipeline (stats, export, convert-to-customer,
    provision-demo), Demo Accounts (convert/extend/patch)
  - Vendor Subscriptions (assign, extend, history, coupon-at-assignment),
    Usage Analytics, Upgrade Suggestions
  - Quotations (calculate, lifecycle, duplicate, convert), Coupons
    (validation, redemptions, toggle), Revenue (Module 9.8
    collected/MRR/ARR/projected + trends + manual payments), Subscription
    History, SaaS notifications
  - **Operations:** scheduled-job health, manual run, notification
    monitoring, operations summary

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
npx tsx scripts/test-session-concurrency.ts # Dining-session & customer-session
                                          # concurrency/index regression (14 tests,
                                          # point MONGODB_URI at a scratch DB)
```

Test scripts sign session tokens via `signSessionToken` (`server/auth.ts`) and clean up their `test-*` documents afterwards.

## Project structure

```
server.ts            Express app — all REST routes, WS server, cron handler
server/
  models.ts          Mongoose schemas + indexes (vendors, orders, bills, reviews,
                     customerSessions, SaaS plans/subscriptions/payments/quotations/coupons/notifications/jobs)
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
  login-branding.ts  Login-page branding content sanitization/defaults
  menu-visibility.ts Combo-only component visibility rules for the public menu
  offer-redemptions.ts Offer coupon validation, limits & slot release
  customer-sessions.ts QR-menu guest sessions: tcs_ tokens, SHA-256 hashing,
                     x-customer-session header + tc_cs cookie, sliding expiry
  realtime.ts        WebSocket hub + `/api/realtime/events` polling fallback
  notifications.ts / usage.ts / counters.ts / money.ts / validators.ts /
  seed.ts            Notifications, plan-usage metering, counters,
                     integer-paise money helpers, input validation, first-boot seed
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
