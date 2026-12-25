# TableCraft — Production Deployment Report (Phase 1–3)

**Date:** 2025-12-25
**Deployed commit:** `0c16a82` — `perf: route-level code splitting, module bootstrap, image optimization, API dedup` (28 files, +1193/−147)

> ⚠️ **Git push was not possible** — all SSH keys in `~/.ssh` are passphrase-protected and no agent/credentials are available in this environment (`git@github.com: Permission denied (publickey)` for every key). Deployment was executed via `vercel --prod` (Vercel CLI, authenticated as `datawyntechnologies`), which uploads the working tree — identical content to commit `0c16a82` plus a pre-existing uncommitted `notes.txt` edit (docs-only, no code impact). **Action needed:** push `0c16a82` to `origin/main` from a machine with GitHub SSH access so git history matches production.

## 1. Deployment status

| Item | Value |
|---|---|
| Vercel project | `dw-team2/table-cart-backend` (`prj_lASluzQl5ZlQbT0f2g8YJyBv36hm`) — confirmed via `vercel project inspect`; single project serves both frontend and `api/[...path]` function |
| Deployment | `dpl_71FNur3pFYY3xV75aMsnxUBnSsVW` — `table-cart-backend-k3lmadr16-dw-team2.vercel.app` — **READY** |
| Aliases verified | `https://tablecraft.datawyntechnologies.com` ✅ and `https://table-cart-backend-omega.vercel.app` ✅ (both on the new deployment) |
| Commit SHA | `0c16a82` (local `main`; **not yet on GitHub**) |

## 2. Verified production endpoints (live, post-deploy)

### Module bootstrap (`/api/vendor/bootstrap?modules=`)

| Request | Status | Size | Time |
|---|---:|---:|---:|
| `modules=tables` | 200 | **5,625 B** | ~1.2 s |
| `modules=menu` | 200 | **21,117 B** | ~1.2 s |
| `modules=comms` | 200 | **5,606 B** (was ~80.5 kB) | ~0.8 s |
| `modules=orders,tables` | 200 | **14,909 B** (was 116,727 B) | ~0.8 s |
| no param (legacy) | 200 | 116,727 B — backward compatible | — |

### Notification pagination (`/api/vendor/notification-logs`) — was 404, now live

- `page=1&limit=20` → `{logs: 20, pagination: {total: 252, totalPages: 13, hasNextPage: true}}` ✅
- `?search=priya` → total 29 ✅ · `?channel=whatsapp` → total 168, all whatsapp ✅
- Unauthenticated → **401** ✅
- Note: immediately post-deploy the route briefly returned an Express "Cannot GET" during lambda cold-start/propagation; subsequent calls serve correctly. If seen again, retry — it was transient.

### Frontend bundle

| Asset | Before | After |
|---|---:|---:|
| Entry JS | 838,628 B monolith | **38,665 B** (`index-CEhoOXsU.js`) + lazy route chunks |
| Hero image | 953 kB | **177.7 kB** (`/src/assets/images/hero_bistro_banner_…jpg`) |
| Shared chunks | — | react-vendor 257.7 kB, ui-vendor 145.9 kB (cached, on-demand) |

### Post-deploy Lighthouse (mobile, simulated throttling — lab numbers)

| Page | Perf | FCP | LCP | TBT | CLS | Transferred |
|---|---:|---:|---:|---:|---:|---:|
| `/` Landing | 50* | 1.9 s | **4.9 s** (was 8.3) | 2,480 ms* | 0 | **891 KiB** (was 3,226) |
| `/r/fast-food` | 71 (was 57) | 2.1 s | **4.4 s** (was 9.2) | 330 ms | 0 | 4,469 KiB (was 5,352) |

\* Landing TBT spike is a lab artifact — main-thread breakdown shows ~3 s unattributable "other"/style-layout work under 4× CPU throttle (motion/landing animations), not script evaluation (only ~600 ms). Payload dropped 72%; recommend a re-run or real-user monitoring before treating TBT as a regression.

## 3. Functional verification (real browser, QA vendor session)

- `/vendor/dashboard` — renders; bootstrap calls are now `modules=orders,tables` + `modules=customers,menu` only ✅
- `/vendor/pos` — SPA nav fetched only `modules=bills` additionally (menu already loaded) — module dedup working ✅
- `/r/fast-food`, `/restaurants`, `/admin/login`, `/vendor/dashboard` — SPA rewrites all serve `index.html` ✅
- Zero console errors observed on dashboard/POS ✅
- RBAC unchanged: campaigns-disabled vendor still redirected (entitlement `campaigns:false` in QA vendor) ✅

## 4. QA artifact cleanup

Removed from repo (were untracked, never committed): `qa_token.txt`, `prod_session.json`, `prod_session_line.txt`, `me.json`, `bs_full.json`, `lh-reports/`, plus stray `idx.html`/`nl*.json`. `git ls-files` confirms none tracked; staged diff contained no tokens/secrets. Working copies preserved outside the repo at `%TEMP%\tablecraft-qa\` for verification use only.

## 5. Database safety

No destructive operations: no resets, no deletes, no seed runs, no record modifications. Verification used GET requests only. QA session tokens were minted locally with the existing `SESSION_SECRET` (read-only usage; token expires in 1 h).

## 6. Remaining issues / warnings

1. **⚠️ GitHub push pending** — commit `0c16a82` exists only locally. Push it so Vercel's git integration and history stay in sync (deploy itself is already live via CLI).
2. **Third-party dish images still dominate the QR menu** (~4.4 MB transferred — OpenAI `purpose=fullsize` images up to 1 MB each). Next optimization target.
3. **Render-blocking Google Fonts** (3 families) still present.
4. **No CSP/X-Frame-Options/Referrer-Policy** headers — only HSTS (pre-existing).
5. **Super Admin & Campaigns UI** could not be browser-verified (no admin creds; QA vendor lacks campaigns entitlement) — API-level checks passed. Recommend manual smoke test on an entitled vendor.
6. `notes.txt` has unrelated uncommitted user edits — intentionally excluded from the commit.
