# TableCraft — Performance Audit (Baseline)

Date: 2026-12-25 · Environment: local dev (`tsx server.ts`, Vite middleware, MongoDB Atlas) at http://localhost:3100
Frontend confirmed using local API (`VITE_API_URL` empty in `.env.local` → same-origin). Authenticated pages measured with a temporary local QA session token (no credentials committed, no data modified).

> Note: numbers below are **local lab measurements** (dev-mode React + Atlas latency from this machine). They are directional, not field RUM. Lighthouse CLI was not available in this environment; Core Web Vitals were sampled via the Performance API in-browser.

## 1. Bundle / Build

`vite build` output:

| Chunk | Size | gzip |
|---|---:|---:|
| `index-*.js` (ALL pages + app code) | 838.7 kB | 166.5 kB |
| `ui-vendor` (lucide-react + motion) | 145.9 kB | 47.8 kB |
| `react-vendor` | 257.7 kB | 81.9 kB |
| `qr-scanner` (jsQR, lazy) | 129.9 kB | 47.5 kB |
| CSS | 100.1 kB | 15.5 kB |

**Finding B1 (Critical):** No route-level code splitting. Every page — Super Admin SaaS console (3,141-line `AdminSaasPage`), all 12 vendor pages, POS, QR scanner — ships in the single 838 kB entry chunk. A customer scanning a QR menu downloads the entire admin/vendor codebase.

**Finding B2:** Only `QrScannerModal` is lazy-loaded. `manualChunks` only splits react/lucide/motion/jsqr.

## 2. Images & Media

**Finding I1 (High):** Local raster assets are heavily oversized JPEGs:

| Asset | Dimensions | Size |
|---|---|---|
| `hero_bistro_banner_*.jpg` (LCP candidate) | 1376×768 | 952 kB |
| `hero_cafe_banner_*.jpg` | 1376×768 | 765 kB |
| `dish_*.jpg` ×4 | 1200×896 | 744–862 kB each |

Total `src/assets/images` ≈ 4.9 MB, copied verbatim into `dist/`.

**Finding I2 (High):** Only 1 of ~30 `<img>` tags in `src/` uses `loading="lazy"`. `DishVisual` (all menu cards) and the hero `<img>` have no lazy/priority hints. All 23 dish images on `/r/fast-food` load eagerly on first paint.

**Finding I3 (Medium):** Menu item images are third-party `images.openai.com` URLs, several with `purpose=fullsize` (vs `inline`) — likely multi-hundred-KB each, no responsive variants. Cannot be optimized server-side; recommendation only (see §7).

## 3. Public Menu (`/r/fast-food`)

Lab measurement (dev server, warm cache):

| Metric | Value |
|---|---:|
| TTFB (HTML) | ~380 ms |
| FCP | ~1,976 ms (dev; prod will differ) |
| DOMContentLoaded | ~1,867 ms |
| Resources on load | 110 (dev unbundled modules) |
| JS transferred (dev, unminified) | ~10.3 MB |
| Images requested | 25 (23 dishes + hero + logo), all eager |

API timings (local, cache-miss unless noted):

| Endpoint | Time | Size |
|---|---:|---:|
| `GET /api/public/vendors/fast-food` (storefront) | 430–620 ms | 19.3 kB |
| `GET /api/public/platform` | ~210–300 ms | small |
| `GET /api/public/vendors` | ~120–300 ms | small |
| `GET /api/public/pricing` | ~130–300 ms | small |
| `GET /api/public/login-branding` | ~325 ms | small |
| `GET /api/public/vendors/:slug/offer-statuses` | ~300 ms | small |

Positives: storefront payload is pre-serialized + 4 s read-through cache; menu filters (search/category/dietary/type) are pure client-side `useMemo` — **no repeated API calls on filter change** (verified in code). Public platform endpoints send `Cache-Control: public, max-age=5, stale-while-revalidate=30`.

**Finding P1:** Storefront cold fetch ~0.45–0.6 s — 4 parallel Mongo queries (menu, tables, reviews, stats) behind `Promise.all`; acceptable but the 4 s TTL means bursts of QR scans each pay it.

**Finding P2:** `PlatformContext` fires 3 public API calls (`/platform`, `/vendors`, `/pricing`) on **every full page load of every route** — including `/vendor/*` and `/admin/*` dashboards where the data is largely unused, and `/r/:slug` where the storefront payload already contains vendor data. SessionStorage cache exists but is always bypassed by an immediate refetch.

## 4. Vendor Dashboard (`/vendor/dashboard`)

Measured with QA session (Fast Food vendor):

| Item | Value |
|---|---:|
| `GET /api/auth/me` | ~120–420 ms |
| `GET /api/vendor/bootstrap` | **~600–840 ms, 116.7 kB** (fetched twice in dev due to StrictMode double-effect; once in prod) |
| `GET /api/vendor/customers` (near-empty payload, 16 B) | ~650 ms |
| `GET /api/vendor/reviews` | ~560 ms |
| `GET /api/vendor/users` | ~560 ms |
| `GET /api/vendor/offers/stats` | ~610 ms |
| `GET /api/vendor/saas-notifications` | ~505 ms |
| `GET /api/vendor/menu` | ~470 ms, 16.6 kB |
| Public platform calls also fired on dashboard | 3 extra requests |

**Finding V1 (Critical):** `/api/vendor/bootstrap` returns **everything** — up to 250 orders, 250 bills, all customers, 200 notification logs, all campaigns, all menu items, tables, templates, subscription + usage — ~117 kB initial payload regardless of which dashboard tab the user opens.

**Finding V2 (High):** Auth middleware performs multiple sequential Mongo round-trips per request. `requireVendorPermission` chain for a typical GET:
1. `requireVendor` → `getVendorById` (query 1)
2. `requireVendorPermission` → `getVendorById` **again** (query 2) + `resolveEffectiveEntitlements` (cached 30 s; on miss: subscription + plan + feature definitions = up to 3 more queries)
3. Handler query (e.g., `listCustomers`)

≈3–6 sequential Atlas round-trips ≈ the observed ~0.5–0.7 s floor on every authenticated endpoint, even for 16-byte responses. `planLimitGuard` adds yet another `getVendorById`.

**Finding V3:** Vendor document is re-fetched identically within a single request (middleware + handler, e.g. `/api/vendor/bootstrap` calls `getVendorById` a third time).

**Finding V4 (Low):** `VendorOverviewPage.categoryStats` calls `menuItems.find(...)` inside an orders×items loop — O(orders·items·menu). Fine at current scale (300 orders cap) but wasteful; a `Map` lookup is trivially better.

**Finding V5 (Info):** WebSocket layer is already well-built — single multiplexed socket, room ref-counting, exponential backoff + jitter, polling fallback for serverless, 100 ms event micro-batching. No changes needed. Minor: `dispatchEvent` delivers every received event to every listener regardless of room subscription (single-listener pages unaffected).

**Finding V6:** `orders`/`bills`/`customers`/`logs` arrays live in one context; every WS update re-renders all context consumers. Mitigated by memoization in pages; acceptable.

## 5. Super Admin

| Endpoint | Time | Size |
|---|---:|---:|
| `GET /api/admin/overview` | ~105–490 ms | 8.7 kB |
| `GET /api/admin/vendors` | ~290 ms | 4.3 kB |
| `GET /api/admin/saas/overview` | ~300 ms | 96 B (near-empty payload) |

`getPlatformAnalytics` runs 2 aggregations + 4 count/find queries but is cached 2 s. Admin pages share the same single-bundle problem (B1).

## 6. MongoDB

- 91 index definitions across schemas — coverage is good (`vendorId`-scoped compound indexes on orders, bills, menu items, reviews, notifications, subscriptions).
- No N+1 patterns found in hot read paths; public storefront and bootstrap use `Promise.all`.
- `listMenuItems`/`listTables`/`listOrders` sort by `ord`/`createdAt` — covered or small-cardinality; fine.
- Main DB cost is **per-request auth round-trips** (V2/V3), not query plans.

## 7. Prioritized optimization plan (safe subset)

1. **Route-level code splitting** via `React.lazy` + `Suspense` (B1) — largest win.
2. **Request-scoped vendor dedup** in auth middleware + reuse in `planLimitGuard`/bootstrap (V2/V3) — cuts 1–2 Atlas RTTs per authed request.
3. **Image lazy-loading + priority hints** (`loading="lazy"`, `fetchPriority="high"` on hero) (I2).
4. **Recompress local JPEGs** in place (same filenames/URLs — no DB changes) (I1).
5. **PlatformContext freshness guard** — skip refetch when sessionStorage cache < 60 s old (P2).
6. **`categoryStats` Map lookup** (V4).

Deferred (recommendations, not implemented): third-party image URL variants, self-hosted fonts, bootstrap payload slimming (needs product decision), Lighthouse CI in pipeline.

---

# Results — Optimizations Implemented & Re-measured

## Changes made

1. **Route-level code splitting** (`src/App.tsx`): all 27 page imports converted to `React.lazy` + `Suspense` with a lightweight fallback. Vendor console keeps `VendorWorkspaceProvider` eager (required for WS/state) with per-route lazy pages.
2. **Request-scoped vendor dedup** (`server/auth.ts`, `server.ts`): added `req.authVendor` + `requestVendor()` helper. `requireVendor`, `requireVendorPermission`, `requireVendorModule`, `planLimitGuard`, `/api/vendor/bootstrap`, `/api/vendor/offers/stats`, POS order/settle, menu mutations, campaigns, reviews, login-branding now reuse the single vendor fetch per request instead of 2–4 identical `getVendorById` round-trips.
3. **Image loading hints**: `loading="lazy" decoding="async"` on `DishVisual` (all menu cards), category chips, offer thumbnails, restaurant/offer cards on public pages; `fetchPriority="high"` on hero banners (menu + landing/offers/restaurants/about).
4] **Local image recompression** (in place, same filenames/URLs — zero DB/code changes): 6 JPEGs re-encoded q=72 progressive. `src/assets/images` 4.9 MB → ~0.8 MB (hero 952→173 kB; dishes ~800→~135 kB each).
5. **PlatformContext freshness guard** (`src/context/PlatformContext.tsx`): sessionStorage snapshot now timestamped; the 3 public API calls (`/platform`, `/vendors`, `/pricing`) are skipped when cache < 60 s old. Live updates still arrive via the `public:platform` WS room / polling fallback. `saasPublic` is now also cached.
6. **`VendorOverviewPage.categoryStats`**: replaced per-item `menuItems.find` (O(orders·items·menu)) with a single `Map` lookup.
7. **Dev-env fix (bug found during audit)**: `dotenv/config` in `server.ts` injected `.env`'s `VITE_API_URL` (production Vercel API) into `process.env`, and Vite gives `process.env` `VITE_*` vars precedence over `.env.local` — silently pointing the local dev client at **production APIs**. `server.ts` now deletes `process.env.VITE_API_URL` in the dev branch so `.env.local` wins. Verified: `import.meta.env.VITE_API_URL` now `""` → same-origin `localhost:3100`.

## Before → After

### JS bundle (production build)

| Metric | Before | After |
|---|---:|---:|
| Entry chunk (`index-*.js`) | 838.7 kB (166.5 kB gz) — every page | **37.6 kB (12.2 kB gz)** |
| Public menu initial JS (entry+react+ui+page+shared) | ~1,242 kB min | **~560 kB min** (−55%) |
| Vendor dashboard initial JS | ~1,242 kB min | ~610 kB min (entry+vendors+VendorOverviewPage 21 kB+shared) |
| Admin SaaS page | included in entry | separate 222 kB chunk, only fetched on `/admin/saas` |
| Lazy-loaded routes | 1 (QR scanner) | 27 |

### Images

| Asset | Before | After |
|---|---:|---:|
| Hero banner (LCP) | 952 kB | **173 kB** (−82%) |
| Dish images ×4 | ~800 kB each | ~135 kB each (−83%) |
| `src/assets/images` total | 4.9 MB | **~0.8 MB** |
| Menu grid images | all eager | `loading="lazy"` below fold; hero `fetchPriority="high"` |

### API response times (local lab, single samples — directional)

| Endpoint | Before | After |
|---|---:|---:|
| `GET /api/vendor/customers` (16 B payload) | ~650 ms | ~446 ms (−31%) |
| `GET /api/vendor/reviews` | ~558 ms | ~354 ms (−37%) |
| `GET /api/vendor/offers/stats` | ~613 ms | ~445 ms (−27%) |
| `GET /api/vendor/menu` | ~474 ms | ~412 ms (−13%) |
| `GET /api/vendor/bootstrap` | ~600–840 ms | ~550–880 ms (unchanged — bound by 10 parallel collection queries, not auth) |
| Public storefront `/api/public/vendors/:slug` | ~430–620 ms | ~232 ms observed (cache-warm; unchanged code path) |

### Page-level (dev-mode lab, directional only)

| Page | Before | After |
|---|---:|---:|
| `/r/fast-food` FCP | ~1,976 ms | ~508 ms |
| `/r/fast-food` eager `<img>` count | 25+ (all dishes) | hero only; 30 lazy |
| `/vendor/dashboard` public API calls | 3 (`platform`,`vendors`,`pricing`) every load | 0 within 60 s freshness window |
| `/vendor/dashboard` duplicate bootstrap fetch | StrictMode dev double-effect (prod: 1) | unchanged — dev-only artifact |

## Verification performed

- `tsc --noEmit` — clean.
- `vite build` — clean; 40+ route chunks emitted, no chunk > 500 kB except `AdminSaasPage` (222 kB, isolated to its route) and vendor chunks.
- `/r/fast-food` — 23 menu items render, local API confirmed (`import.meta.env.VITE_API_URL=""`), lazy images active, filters remain client-side.
- `/vendor/dashboard` — renders KPIs/charts with QA session; bootstrap + auth/me succeed.
- `/admin/dashboard`, `/admin/saas`, `/` — render correctly with lazy chunks.
- WebSocket: untouched; `useWebSocket` multiplexing/backoff/polling fallback verified in code and still active (`/ws` on same HTTP server).

## Remaining bottlenecks / recommendations

1. **`/api/vendor/bootstrap` 117 kB payload** — fetches orders/bills/customers/logs/campaigns regardless of active tab. Recommend per-module endpoints or field selection; requires product decision (context is shared across all vendor pages).
2. **Third-party dish images** (`images.openai.com`, some `purpose=fullsize`) — multi-hundred-KB, no responsive variants. Recommend re-hosting/optimizing at upload or requesting `inline` variants.
3. **Auth chain still costs ~2 sequential Atlas RTTs** per authed request (vendor fetch + entitlements/subscription on cache miss). A short-TTL vendor cache (5 s) would cut more but slightly delays suspension propagation — needs sign-off.
4. **Fonts**: 3 Google Fonts families render-blocking; consider self-hosting/subsetting.
5. **Production verification pending**: run Lighthouse against the Vercel deployment after deploy; dev-mode numbers above are directional. Real-user metrics (if RUM added) should be compared post-release.
6. Second local server instance was found running old code on `:3000` (PID 9192) — restart or stop it to avoid confusion.

---

# Phase 2 — Module-Based Bootstrap Payload Reduction

## What changed

### Backend (`server.ts` — `GET /api/vendor/bootstrap`)

- New optional `?modules=` query param: comma-separated subset of `orders,tables,menu,bills,customers,comms` (`comms` = templates + logs + campaigns).
- `vendor` + `subscription`(+usage) are always returned — required by `VendorLayout` on every page.
- Each module query is gated by the **same existing `can()` permission checks** — denied modules return `[]`/are omitted exactly as before.
- **No `modules` param = legacy full ~117 kB response** — backward compatible for any un-migrated caller.
- Only requested module keys appear in the JSON response.

### Frontend (`src/context/VendorWorkspaceContext.tsx`)

- New state: `loadedModules` (Set), `ensureModules(...keys)` (deduped, in-flight aware), `isModuleReady(key)`, scoped `reload()` (refetches only loaded modules; falls back to initial pack).
- `fetchedModulesRef` — synchronously-tracked fetched keys closing a race where a re-render between fetch completion and `setLoadedModules` could issue a duplicate bootstrap request (observed in dev: 2× `orders,tables` on load → now 1×).
- Initial pack on vendor login: `orders,tables` only (~15 kB). All existing state, WS handlers, order alerts, sound prefs, polling fallback unchanged.
- `applyBootstrapData` only writes keys present in the response — partial payloads never wipe other modules' state.

### Pages wired with `ensureModules` / `isModuleReady`

| Page | Modules ensured | Gate |
|---|---|---|
| Overview (dashboard) | `customers`, `menu` (progressive after KPIs paint) | none — renders core KPIs immediately |
| Menu | `menu` | spinner until ready (gate placed after all hooks) |
| POS | `menu`, `bills` | spinner until ready |
| CRM | `customers` | spinner until ready |
| Campaigns | `comms` | spinner until ready |
| Analytics | `menu`, `bills` | progressive |
| Orders / QrTables / Reviews / Offers / Settings / Subscription / Users | none — use core pack or own endpoints | — |

### Other

- `src/components/QrModal.tsx` — vendor-mode QR table load changed from full bootstrap (~117 kB) to `?modules=tables` (~6 kB).

## Before / after — bootstrap payload

| Scenario | Before | After |
|---|---:|---:|
| Initial vendor load (any page) | 116.7 kB, 10 collections, ~10 queries | **14.9 kB** (`orders,tables` + core) |
| Dashboard fully loaded (Overview extras) | 116.7 kB | 14.9 + 8.0 kB (`customers,menu`) ≈ **23 kB** |
| Menu page visit (fresh session) | 116.7 kB | ~36 kB (`orders,tables` + `menu`) |
| CRM page visit (fresh session) | 116.7 kB | ~19 kB |
| POS page visit (fresh session) | 116.7 kB | ~50 kB (`orders,tables` + `menu,bills`) |
| Campaigns page visit | 116.7 kB | ~95 kB (`comms` dominates — 80 kB of logs/templates) |
| SPA transition to already-loaded module | 0 (shared context) | 0 — verified |
| QrModal open (vendor mode) | 116.7 kB | ~6 kB |

Per-module response sizes (measured, QA vendor):

| Module | Size | Notes |
|---|---:|---|
| core (vendor+subscription) | ~1–2 kB | always |
| tables | 5.6 kB | |
| customers | 4.5 kB | |
| bills | 13.7 kB | ≤250 docs |
| orders | 13.8 kB | ≤250 docs |
| menu | 21.1 kB | items + combo components |
| comms | 80.5 kB | templates + ≤200 logs + campaigns — largest single module |

## Verification performed

- `tsc --noEmit` — clean. `vite build` — clean.
- Browser-verified on QA vendor session: `/vendor/dashboard`, `/vendor/menu` (31 dishes render), `/vendor/crm` (legit empty state), `/vendor/pos` (live table/order data), `/vendor/reviews`, `/vendor/analytics` (charts + top dishes render). Zero console errors.
- `/vendor/campaigns` redirects to dashboard — **pre-existing RBAC** (comms module disabled for this vendor by admin), not a regression.
- Fresh dashboard load: exactly 2 bootstrap calls (`orders,tables` then `customers,menu`), no duplicates.
- SPA nav POS → Menu: zero API calls (modules cached in context).
- WS updates, order alerts, RBAC (`can()` gating server-side), tenant isolation (`vendorId` scoping unchanged) all preserved.

## Notes / remaining

- `comms` module is inherently heavy (80 kB — notification logs). If Campaigns page perf matters, consider paginating `logs` server-side (already supports `logsLimit`) — separate change.
- `reload()` now refetches only loaded modules — mutation handlers (menu CRUD, POS bill actions) call `reload()` and remain correct.
- Module fetch failures leave `loadedModules` unset → next page visit retries automatically.

---

# Phase 3 — Campaigns Log Pagination & Comms Payload Reduction

## Problem

The `comms` bootstrap module returned **all** notification logs (up to 200 docs, ~80 kB of the 116.7 kB full bootstrap) in one shot, and the Campaigns page filtered them client-side. Notification logs grow unboundedly (global cap 5000), so this payload would keep growing.

## Changes

### Backend

- **`GET /api/vendor/notification-logs`** (new) — server-side paginated delivery log:
  - `page` (default 1), `limit` (default **20**, max 100)
  - Filters: `channel` (whatsapp|email), `status` (sent|skipped_admin_disabled|skipped_vendor_disabled|failed), `search` (regex-escaped, case-insensitive across recipient/subject/templateName/messagePreview, ≤100 chars), `from`/`to` date range
  - Returns `{ logs, pagination: { page, limit, total, totalPages, hasNextPage, hasPreviousPage } }`
  - Permission: `offers:view` via `staffHasPermission` — same gate bootstrap uses for comms; 403 `PERMISSION_DENIED` otherwise; vendor-scoped (`vendorId` in every query)
  - Uses existing indexes: `{vendorId, createdAt:-1}` for sort+pagination, `{vendorId, channel, status}` for filters. **No new indexes needed.** `countDocuments` runs in parallel with the page query.
- **`/api/vendor/bootstrap`** — `comms` module in *module-scoped* requests (`?modules=`) now returns `templates` + `campaigns` only; `logs` is omitted. The legacy unfiltered response is **unchanged** (still includes logs) for backward compatibility.
- `store.ts`: new `listNotificationLogsPage()` with `.select()` projection, `skip/limit`, escaped-regex `$or` search.

### Frontend (`VendorCampaignsPage.tsx`)

- Log viewer now fetches `/api/vendor/notification-logs` instead of reading bulk `logs` from context.
- Debounced search (300 ms), channel pills, status dropdown, page-size selector (20/50/100), Prev/Next + "Page X of Y · N logs" indicator.
- Loading skeleton, error state with Retry, filter-aware empty state.
- **Request management**: `AbortController` cancels superseded requests on filter/page change; request-id guard drops stale responses; filter changes reset to page 1.
- Live updates preserved: `notification:logged` WS events (still merged into context `logs`) trigger a silent page-1 refresh — no polling added.
- After dispatching a campaign, logs refresh automatically.
- `comms` module gate (`isModuleReady`) retained; templates/campaigns still arrive via bootstrap.

## Before / after (measured, QA vendor — 252 logs)

| Metric | Before | After |
|---|---:|---:|
| `comms` module bootstrap payload | ~80.5 kB (≤200 logs) | **5.6 kB** (−93%) |
| Logs fetched per page view | up to 200 records | 20 records (~8 kB JSON) |
| `/api/vendor/notification-logs` p1 l20 | — | 8.2 kB, ~540 ms (Atlas RTT-bound) |
| Client-side filtering | all logs in memory | server-side |

## Verified

- Pagination meta correct across pages; `total=252`, `totalPages=13`.
- Channel filter (whatsapp → 168), status filter, search (`priya` → 29 hits across recipient/subject/body).
- `limit=999` capped at 100; page 999 → empty + `hasNextPage:false`; invalid `channel` ignored; unauthenticated → 401; regex metacharacters in search safely escaped.
- Legacy `GET /api/vendor/bootstrap` (no params) still returns full payload incl. logs — 116.7 kB, unchanged.
- `tsc --noEmit` clean; `vite build` clean.
- **Limitation**: could not visually verify the Campaigns page in-browser — the campaigns sidebar module is disabled for the QA vendor (pre-existing RBAC, redirects to dashboard). Page logic verified via endpoint tests + typecheck; recommend a quick manual check on a vendor with campaigns enabled.
- Environment note: killed stale dev server PID 9192 (was holding :3000/:24678 and crashing new instances). Dev server now runs `PORT=3100 npm run dev`.

## Remaining

- `logs` context state still accumulates WS-delivered logs in memory (capped at `MAX_LOGS_IN_MEMORY`) — now only used as a live-event signal on the Campaigns page; could be trimmed to a counter if desired.
- Campaigns page itself can't benefit vendors with the module disabled — unchanged behavior.
