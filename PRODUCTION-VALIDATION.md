# TableCraft — Production Performance Validation

**Date:** 2025-12-25 (lab audit, simulated throttling)
**Targets:**
- Frontend: `https://tablecraft.datawyntechnologies.com/` (Vercel static)
- API: `https://table-cart-backend-omega.vercel.app` (separate Vercel serverless deployment — `VITE_API_URL` baked into prod bundle)
- DB: MongoDB Atlas (shared with local dev — QA vendor `fast-food` / `v-mxksakwi` works on prod)

> **⚠️ HEADLINE FINDING: Production is running the PRE-OPTIMIZATION build.**
> None of the Phase 1–3 work is deployed. Evidence:
> - Prod entry bundle `index-Igf7sJCC.js` = **838,628 B (~838 kB monolith)** — local optimized build's entry is 38.5 kB with 40+ lazy route chunks.
> - `GET /api/vendor/bootstrap?modules=orders,tables` returns the **full 116,727 B** payload (param ignored).
> - `GET /api/vendor/notification-logs` → **404** (endpoint doesn't exist in prod backend).
> - Prod still serves the **uncompressed images**: hero 953 kB, dishes 844–1034 kB (local copies are now ~170 kB).
> - Prod `index.html` `Last-Modified: 2026-12-25` — the frontend *was* redeployed recently, but from a commit **before** the optimization work (or the backend `table-cart-backend-omega` was not redeployed at all — it still runs old `server.ts`).

All measurements below reflect the **old code**. The local optimized numbers are in `PERFORMANCE-AUDIT.md` for comparison.

---

## 1. Lighthouse — Production (simulated throttling)

| Page | Form factor | Perf | A11y | Best Practices | SEO | FCP | LCP | TBT | CLS | SI | TTI |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `/` Landing | Mobile | **70** | 96 | 96 | 100 | 2.1 s | **8.3 s** | 40 ms | 0.11 | 2.5 s | 8.4 s |
| `/` Landing | Desktop | **52** | — | — | — | 2.1 s | **7.8 s** | 260 ms | 0.03 | 2.5 s | 7.9 s |
| `/r/fast-food` QR Menu | Mobile | **57** | 96 | 96 | 100 | 2.0 s | **9.2 s** | 440 ms | 0.00 | 6.3 s | 9.4 s |

Reports saved: `lh-reports/lh-landing-mobile.json`, `lh-landing-desktop.json`, `lh-menu-mobile.json`.

### Payload breakdown (lab)

| Page | Transferred | Requests | Notes |
|---|---:|---:|---|
| Landing | **3,226 KiB** | 21 | 2,734 KiB = images (85%) |
| QR menu `/r/fast-food` | **5,352 KiB** | 46 | ~2.7 MB third-party dish images + 838 kB JS monolith |

### Largest assets (QR menu, mobile)

| Size | Type | Asset |
|---:|---|---|
| 1,034 kB | image | third-party dish `…purpose=fullsize` (OpenAI-hosted) |
| 953 kB | image | `/src/assets/images/hero_bistro_banner_….jpg` (uncompressed) |
| 456/338/258/191/179/176/104 kB | images | 7 more `purpose=fullsize` third-party dish photos |
| 164 kB | script | `index-Igf7sJCC.js` (monolith, gzip ~166 kB on wire? — transfer shows 164 kB compressed) |
| 82 kB | script | `react-vendor` chunk |
| ~230 kB | fonts | 3 Google Fonts families, render-blocking |

**LCP root cause:** hero/dish imagery — 953 kB hero + multi-MB third-party `purpose=fullsize` images, all eagerly loaded in the old build. `unused-javascript` audit: ~226 KiB savings possible (dead code in monolith).

---

## 2. API response times (prod backend, single samples, TLS+serverless cold-start included)

| Endpoint | Status | Time | Size |
|---|---:|---:|---:|
| `GET /api/public/vendors` | 200 | 0.15–0.88 s | 4.0 kB |
| `GET /api/public/vendors/fast-food` (menu+reviews+tables) | 200 | 0.18–1.09 s | 19.3 kB |
| `GET /api/auth/me` | 200 | ~0.65–0.8 s | 4.4 kB |
| `GET /api/vendor/bootstrap` (full) | 200 | **1.4–1.9 s** | **116.7 kB** |
| `GET /api/vendor/bootstrap?modules=…` | 200 | ~2.3 s | 116.7 kB (param ignored — old code) |
| `GET /api/vendor/customers` | 200 | ~1.0 s | 16 B |
| `GET /api/vendor/menu` | 200 | ~1.0 s | 16.6 kB |
| `GET /api/vendor/reviews` | 200 | ~1.0 s | 1.3 kB |
| `GET /api/vendor/notification-logs` | **404** | ~0.5 s | — (not deployed) |
| Unauthenticated `/api/vendor/bootstrap` | **401** | — | correct |

Observations:
- Every authed endpoint has a ~0.5–1 s floor — consistent with the **old auth chain** (2–4 duplicate `getVendorById` Atlas round-trips per request) that Phase 1 fixed locally.
- Bootstrap transfers 116.7 kB regardless of page — Phase 2 module splitting not live.
- Public endpoints benefit from Vercel edge caching (warm ~0.15–0.2 s).

---

## 3. Vendor dashboard (prod, QA vendor session — real browser)

- `/vendor/dashboard` renders correctly; KPIs/charts load. **Two** full `/api/vendor/bootstrap` calls observed on load (~233 kB total) — old context fetches everything, twice (dev-double-effect artifact is gone in prod build; the duplicate here is likely mount+auth-resolve sequencing in old code).
- `/vendor/menu` renders all dishes; console clean, no JS errors.
- `/vendor/campaigns` → redirects to dashboard (campaigns module disabled for this vendor — **pre-existing RBAC, unchanged**).
- WebSocket: `/api/realtime/events` SSE/polling fallback observed in network log — realtime channel active.
- No console errors captured on dashboard or menu.

## 4. Super Admin

**Not auditable** — no super-admin credentials available in this environment (`.env` has no `SUPER_ADMIN_*`; earlier QA admin token was not persisted). The admin login page itself would still pay the 838 kB monolith cost. Recommend re-running this section post-deploy with admin creds.

## 5. Campaigns regression

**Cannot run on prod** — the paginated endpoint returns 404 (old backend) and the QA vendor lacks the campaigns entitlement anyway. Verified locally instead: pagination/filters/search/debounce/abort all tested (see Phase 3 section of `PERFORMANCE-AUDIT.md`).

## 6. Security spot checks (prod)

| Check | Result |
|---|---|
| Unauthenticated vendor API | 401 ✅ |
| Secrets in bootstrap payload | none (`password`/`hash`/`token`/`secret` absent) ✅ |
| Tenant isolation | server scopes every query by `req.authUser.vendorId`; not cross-tested (single QA vendor) — code path unchanged by optimizations |
| CORS | API preflight returned no `Access-Control-Allow-Origin` headers; static site sends `ACAO: *` (harmless for static assets, worth tightening) |
| Security headers | Only `Strict-Transport-Security` on frontend; **no CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy** ⚠️ |
| DB modifications | none performed — all tests read-only |

---

## 7. Verdict & recommended next steps

**The optimizations are good but invisible in production.** Deploying the current code is the single highest-impact action:

| Fix | Expected prod impact (from local measurements) |
|---|---|
| Deploy frontend + backend together | Entry JS 838 kB → ~39 kB; route chunks lazy; LCP image savings |
| Recompressed images (already in repo) | −4.1 MB imagery; hero 953→173 kB |
| Auth dedup (`req.authVendor`) | authed API floor ~0.5–0.7 s → ~0.3–0.45 s |
| Module bootstrap | initial payload 116.7 → ~15 kB |
| Comms pagination | comms module 80.5 → 5.6 kB |

**Remaining issues worth optimizing after deploy:**

1. **Third-party dish images** (`*.openai.com …purpose=fullsize`, up to 1 MB each, ~2.7 MB on menu page) — re-host/resize at upload or request smaller variants. Biggest single win left.
2. **Render-blocking Google Fonts** (3 families, ~230 kB) — self-host subsets.
3. **Security headers** — add CSP / X-Content-Type-Options / Referrer-Policy via `vercel.json`.
4. **`Access-Control-Allow-Origin: *`** on static responses — restrict if the site ever serves non-static content.
5. **Bootstrap duplicate fetch** observed twice on prod dashboard — re-check after deploy; Phase 2 dedup may already resolve it.
6. Re-run Lighthouse post-deploy; targets: Perf ≥90 mobile, LCP <2.5 s, CLS <0.1.

**Do not deploy backend without frontend** (or vice versa is safe — backend is backward compatible: no `modules` param = legacy response; new endpoint is additive). Frontend *requires* the new backend for module params to take effect, but degrades gracefully (ignored param → full payload).
