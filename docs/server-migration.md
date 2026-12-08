# Server migration: GitHub Pages → Cloudflare

Owner request 2026-12-08: "개인정보 수집을 기재해도 되지 않는 기능들을 먼저 정리해서 cloudflare로 이전해줘".
Earlier guidance: move small, already-decided features first; change the privacy labels only when a feature starts
storing data. So everything moved in step 1 is **stateless**: no stored logs, no identifiers, no analytics.

## The rule we apply

A feature needs **no** App Privacy / Data safety entry when our server only answers the request and keeps nothing.

- **Apple, App Privacy Details**: "*Collect* refers to transmitting data off the device in a way that allows you
  and/or your third-party partners to access it for a period longer than what is necessary to service the
  transmitted request in real time." A GET for a public file sends the IP address and a User-Agent only to get the
  file back; if neither we nor a partner can read them afterwards, nothing is collected.
- **Google Play, Data safety → "Ephemeral processing"**: data that is processed ephemerally does not have to be
  disclosed as collected. Ephemeral = accessed and used only while stored in memory, kept no longer than needed to
  service the specific request in real time.

Every request reaches the server with an IP address; that alone is not "collection" as long as it is not stored
and not tied to anything. The moment a feature **stores** something per user/device (a score, an account, a log line
we can read, an analytics event), it needs a label (and, for the kids apps, it must not happen at all).

Cloudflare's own edge handling: Cloudflare terminates TLS, caches and serves the file, and runs its standard
DDoS/abuse protection in memory on its edge. On our plan we get no per-request logs (Logpush is not available on
free Pages; we have not enabled Web Analytics, Workers, Pages Functions or Logpush), only aggregated request counts
in the dashboard, which identify no one. That is the same position as GitHub Pages today (GitHub may log the IP for
security, see privacy.html section 2), which the current labels already reflect. One Cloudflare header to know
about: `*.pages.dev` responses carry `NEL` / `Report-To` (browser network-error reporting to Cloudflare,
`success_fraction 0`). Godot's HTTPRequest and iOS URLSession do not implement NEL, so the apps never send these
reports; on a custom domain later, NEL can be switched off in the zone settings.

## Every network feature

| Feature | Today | Disclosure if served by us? | Step 1 (now) | Later |
|---|---|---|---|---|
| Remote config `apps/<id>/config.json` (update gate, flags, ads switch) | GitHub Pages | **No** — public file, plain GET, nothing stored | **Moved**: Cloudflare first, GitHub fallback | custom domain |
| Notices + startup popup `apps/<id>/notices.json` | GitHub Pages | **No** — same | **Moved** (same fallback) | custom domain |
| More apps list `shared/more-apps.json` (+ `shared/icons/*.png`) | GitHub Pages | **No** — same | **Moved** (JSON; icons are mirrored too, but the JSON still points at the GitHub icon URLs so both copies stay byte-identical) | icon URLs to the new host with the custom domain |
| App page data `apps/<id>/page.json` | GitHub Pages (site build input) | **No** | mirrored with `apps/**` (not read by apps) | — |
| In-app web pages: Notices / FAQ (`site/apps/<id>/*.html`), 회사 소개 (`site/`) | GitHub Pages, in-app WKWebView | **No** — static pages, no cookies, no storage, no scripts from others | **Stays on GitHub** for now: the native web view only allows `/app-config/site/...` paths on that host, and a web view has no fallback; changing it means a native change + testing | move with a custom domain, both hosts in the web view's allow-list |
| Company site, support and privacy URLs (`site/*.html`) | GitHub Pages | **No** | **Stays**: these URLs are in the App Store records and in built apps ("never rename or move") | custom domain + redirects, store records updated |
| `app-ads.txt` (`https://dragoncherry.github.io/app-ads.txt`) | GitHub Pages user site | n/a (read by ad networks, not the apps) | **Never moves while the stores list `dragoncherry.github.io` as the developer website**: AdMob looks for it on that exact domain | only if the developer website in App Store Connect / Play Console changes |
| Audio Cut remote config (`apps/audiocutplay/config.json`) | GitHub Pages | **No** | **Moved** (Cloudflare first, GitHub fallback; develop) | — |
| Audio Cut support/privacy (`dragoncherry.github.io/audiofileplayer-support/`) | GitHub Pages | **No** | stays (store URLs) | custom domain |
| KongJump (own pre-KongKit copy of remote config / More apps) | GitHub Pages | **No** | stays on GitHub (still served) | moves when KongJump moves onto KongKit |
| Crash/error reports (Sentry, non-kids apps) | Sentry SaaS | **Yes**, already declared | not part of this | — |
| Ads (AdMob, ad apps) | Google | **Yes**, already declared | not part of this | — |
| Voice packs (R2, future) | — | **No**, if downloads are plain GETs of public files with no per-user token, no stored logs | **not in step 1** | see "Next step: voice packs" |
| Rankings / leaderboards (future) | — | **Yes**: stores a score + a player id/nickname (User ID / Gameplay content, linked) | — | own design + label change before launch; never in kids apps |
| Online play (future) | — | **Yes** while a match or matchmaking state is stored or a player id is used beyond the live request | — | label change; relay-only real-time play might stay ephemeral, decide then |
| Accounts / sign-in (future) | — | **Yes** (User ID, e-mail, …) | — | label change + privacy policy update |

## Step 1, done 2026-12-08

- **Cloudflare Pages project `kongvillain-config`** (direct upload, no Git integration, no build):
  `https://kongvillain-config.pages.dev/`. Serves `apps/**` and `shared/**` at the same repo paths:
  `https://kongvillain-config.pages.dev/apps/<appId>/config.json` = `https://dragoncherry.github.io/app-config/apps/<appId>/config.json`.
- Headers (`_headers` written by the deploy script): `Access-Control-Allow-Origin: *` (as GitHub Pages),
  `Content-Type: application/json; charset=utf-8` for JSON (as GitHub Pages), `Cache-Control: public, max-age=300`
  (GitHub: 600). No cookies.
- Nothing that stores visitor data: no Pages Functions / Worker (so no Workers logs or observability), Web Analytics
  not enabled (project `web_analytics_tag`/`token` null, account RUM site list empty), no Logpush. Wrangler runs with
  `WRANGLER_SEND_METRICS=false`.
- **Deploy**: `tools/deploy-cloudflare.mjs` stages `apps/**` + `shared/**` + `_headers`, runs
  `npx wrangler pages deploy … --project-name kongvillain-config --branch main`, then checks every file on
  Cloudflare against the checkout byte for byte. CI (`.github/workflows/validate.yml`, job `cloudflare`) runs it on
  every push to `main` after `validate.mjs` / `build-site.mjs --check`, with the repo secrets `CLOUDFLARE_API_TOKEN`
  and `CLOUDFLARE_ACCOUNT_ID`. So the workflow stays the same: edit `notices.json`, validate, commit, push `main` →
  GitHub Pages (1–10 min) **and** Cloudflare (about 1 min) update.
  - Check by hand: `node tools/deploy-cloudflare.mjs --verify` (Cloudflare = checkout) and
    `node tools/deploy-cloudflare.mjs --verify --github` (Cloudflare = checkout = GitHub Pages, once Pages is live).
  - Local deploy (owner Mac): set the two variables from the vault, then `node tools/deploy-cloudflare.mjs`.
- **Apps**: KongKit 0.12.6 (ad line) and 0.11.4 (kids line) read config.json, notices.json and more-apps.json from
  Cloudflare first and fall back to GitHub Pages on any failure (network, HTTP error, invalid body); hosts in
  KongKit `core/config_hosts.gd`. Audio Cut does the same for its config (develop). Builds already in users' hands
  keep reading GitHub Pages, so **GitHub Pages stays up and is published from the same commit**.
- Privacy labels: unchanged (nothing stored). **To do before the first store release with KongKit 0.12.6 / 0.11.4 or
  the new Audio Cut**: `site/privacy.html` section 2 (and the kids section) names GitHub Pages as the place the apps
  download public files from; add Cloudflare (same wording: may process the IP address to serve the request) in all
  16 languages.

## Next step: voice packs (R2), not started

1. R2 bucket (e.g. `kongvillain-voice`), public read through a custom domain or `r2.dev`, objects named by content
   hash (`voices/<lang>/<pack>-<sha256>.zip`) so caches never serve a stale pack; a small manifest JSON (in this
   repo, mirrored like the files above) lists packs, sizes and hashes.
2. Apps download with a plain GET: no device id, no signed per-user URL, no query parameters about the user; verify
   the hash before use; keep the pack on the device.
3. Bucket settings: no access logging / Logpush, no analytics script; CORS GET only. Then still "not collected"
   under both rules above; kids apps may use it.
4. Cost check: R2 egress is free; class B reads are cheap at our volume; set a budget alert.
5. Upload tool in this repo (`tools/upload-voice.mjs`) with the same CI secret pattern; scoped API token (R2 only).

## Later: custom domain

When a domain is bought: put `config.<domain>` on the Pages project, add it as the first entry in KongKit
`ConfigHosts.BASES` (pages.dev stays as the second, GitHub Pages last), move the in-app pages (web view allow-list
for both hosts), then the company site with redirects from GitHub Pages and new store URLs. `app-ads.txt` moves only
together with the developer website in both stores.
