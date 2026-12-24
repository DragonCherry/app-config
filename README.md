# app-config

Serverless remote config and notices for our apps, served by GitHub Pages (CDN) and mirrored to Cloudflare Pages
(`apps/**`, `shared/**`; apps read Cloudflare first, GitHub Pages as fallback; see `docs/server-migration.md`).
**Public repo — never put secrets here.**

## Layout

```
apps/
  _template/config.json   # copy this for a new app
  <appId>/config.json     # one folder per app (folder name = appId)
  <appId>/notices.json    # that app's announcements (Settings → 공지사항), see "Notices and FAQ"
  <appId>/credits.json    # that app's credits & licences (Settings → 출처·라이선스), see "Credits and licences"
  <appId>/page.json       # that app's introduction on the company site, see "Company site"
schema/config.schema.json # the format every config must follow
schema/notices.schema.json
schema/notice-index.schema.json # launch notices (KKNotice), notices/<appId>/index.json
notices/<appId>/ notices/common/ # KKNotice index.json + content.<lang>.txt / index.html, see "Launch notices"
tools/notices-validate.mjs # node tools/notices-validate.mjs (module + CLI; also run by validate.mjs)
tools/admin/ tools/notice.mjs # local KKNotice admin (127.0.0.1) + CLI, see "Notice admin"
tools/validate.mjs        # node tools/validate.mjs — runs in CI on every push
tools/build-site.mjs      # node tools/build-site.mjs — builds the company site (CI: --check)
tools/deploy-cloudflare.mjs # mirrors apps/** + shared/** to Cloudflare Pages (CI on push to main; --verify [--github])
docs/server-migration.md  # what may move to our own server without a privacy label, and what stays
site-src/                 # company.json, strings.json (UI labels) + the common templates (header, footer, page, index, app, support)
site/                     # public pages (static, no external scripts, no tracking, no cookies)
  index.html support.html apps/<appId>.html          # generated, do not edit
  privacy.html                                       # policy text by hand; header/footer/app table stamped
  terms.html                                         # terms of use by hand; header/footer/date (`termsDate`) stamped
  apps/<appId>/notices.html apps/<appId>/faq.html    # opened in the apps from Settings; header/footer stamped
  site-chrome.css site.css site.js assets/           # common look; style.css + kk-page.* = notices/FAQ
```

## Company site (콩빌런패밀리)

Static pages built from one set of templates: change the format once, rebuild, commit the output.

- **Format of every page** (header, footer): `site-src/templates/header.html`, `footer.html`; stylesheet links
  `head.html`. Page bodies: `index.html`, `app.html`, `support.html`. Company name, e-mail, intro: `site-src/company.json`.
  Look: `site/site-chrome.css` (header/footer) and `site/site.css` (content).
- **Edit an app page**: change `apps/<appId>/page.json`, then `node tools/build-site.mjs`, commit everything, push `main`.
- **Add an app page**: copy `apps/_template/page.json` to `apps/<appId>/page.json`, set `appId`, texts (all 16 languages),
  `order`, and put its 256 px icon at `site/assets/icons/<appId>.png`; add its row facts to `privacy.html`; build.
- Fields: `listed` (false = page exists but is not on the index, footer or support page; used while on hold),
  `group` (`education` | `board`: the index section the app is listed in, once; required for listed apps),
  `name` (the App Store name in each language; a language without its own App Store localization shows the
  primary-locale name, as the store does), `status` (`coming-soon` | `released` | `hold`), `appStoreId` (the App Store link appears only when `released`),
  `kids` (parent wording for contact, "collects nothing" in the privacy table), `platforms`,
  `hook` (`headline` + `intro`: the page's lead under the title, one catchy line or question + one plain sentence;
  required for listed apps; true to the app, "free for life", never "ad-free"; kids apps speak to parents), `features`, `note`,
  `screenshots` (paths under `site/`, e.g. `assets/screenshots/<appId>/1.png`), `privacyUrl` (optional: only for an
  app whose policy really differs; a path under `site/` or an https URL. Default: the common `privacy.html`).
- **Contact is e-mail only** (konggremlin@gmail.com): no forms, issue trackers or chat links. The site's three links
  use subjects `[문의][<appId>]` and `[FEEDBACK][<appId>]` (bugs and ideas in one; old `[BUG]` / `[IDEA]` still triaged).
- **Languages: the 16 of the apps** (KongKit `AppSettings.LANGUAGES`): ko en ja zh_CN zh_TW es fr de pt_BR ru it tr id vi
  th ar. Every text in `company.json`, `strings.json` and `page.json` has all 16 keys (`name` outside Korean is the
  English store name, company name "KongVillain Family"); hand-written pages (privacy, FAQ, notices titles) have one
  `<section class="lang" data-lang="…">` per language with the same markup as the English one. The build fails
  (also in CI) when a language, a list item, an element or a link is missing. Translations: sense-equivalent and natural,
  in-app labels exactly as the app shows them (app `i18n/strings.csv`, KongKit `kongkit_strings.csv`); the privacy policy
  keeps the exact meaning of the English text.
- Language choice: `?lang=<code>` (the apps pass their locale; `zh-Hant`, `pt-PT`, `ja_JP` style also understood), else
  `#ko` / `#en`, else the browser languages; anything else is English. Header: language menu with all 16. Arabic is
  `dir="rtl"`; CJK, Thai and Arabic use the system fonts (site-chrome.css).
- Existing URLs are in App Store records and app builds: never rename or move them.

App Store URLs: support `https://dragoncherry.github.io/app-config/site/support.html`, privacy
`…/site/privacy.html` (one policy for all apps, 16 languages), marketing `…/site/apps/<appId>.html`.
`privacy.html` is one common policy for all apps. Keep it in sync with what the apps actually send (today: Sentry crash/error reports + release-health sessions with KongKit's random per-device keychain id, real
devices only, non-kids apps only; IP/geo scrubbed; see KongKit docs/PRIVACY.md). Kids apps collect nothing (its own section).
LangKing (formerly Healing Voca) and TOPIK Prep also have 6A (learning statistics) and 6B (shared village: nickname, look and position,
chat, hashed player ID; 24 h chat log; reports, restrictions, blocks); keep 6B in step with the Kong World Worker
(WordCurve `tools/kong-world`, safety in `safety.mjs`) and KongKit `village/world/safety/PROTOCOL.md`.
6C (rankings: nickname#tag, totals, look, HMAC-keyed ranking key, no automatic deletion, no opt-out switch;
LangKing's percentile via /profile) follows `ranks.mjs` / `profile.mjs` and KongKit `village/social/`; the
"Village weather" paragraph in section 2 follows `met.mjs` / `worker.mjs` (IP-derived 0.1° cell, nothing stored per user).
Its effective date is filled in at one place: `privacyDate` in `site-src/company.json` (`YYYY-MM-DD`, the day the changed
text goes online); the build writes it in all 16 languages. While a change waits for that day the value is `""`: the page
shows a marked blank, and `node tools/build-site.mjs --check --final` (also CI on `main`) fails until the date is set.

URL per app: `https://kongvillain-config.pages.dev/apps/<appId>/config.json` (KongKit >= 0.12.6 / 0.11.4 first),
`https://dragoncherry.github.io/app-config/apps/<appId>/config.json` (fallback; older builds read only this).
`app-ads.txt` stays at `https://dragoncherry.github.io/app-ads.txt` (the developer website in the stores).

## What a config holds

- `minSupportedVersion` — below it the app blocks and asks to update; `latestVersion` — soft hint.
- `features` — on/off flags.
- `ads` — banner ads, off by default; see "Ads" below.
- `notices` — announcements: unique `id`, `title`/`body` per language (`en` required, `ko` etc.), `startAt`/`endAt` (UTC ISO), `showOnce`, optional `platforms`, `minAppVersion`/`maxAppVersion`, `linkUrl`.

## Ads (배너 광고)

Apps with the ad SDK: chess3d, janggi, gomoku, reversi, wordcurve, openkorean (no AdMob unit yet: `units` omitted, the schema needs a real id), audiocutplay (from its version after 0.2.0). Children's apps never. Full rules: KongKit `docs/ADS.md`.

| Key | Meaning |
|---|---|
| `enabled` + `bannerEnabled` | both `true` = banner shown in App Store builds |
| `testPreview` | debug / ad hoc builds only: Google **test** banner even while `enabled` is false; App Store builds ignore it |
| `units.banner` / `interstitial` | real ad unit ids (optional; the build's own ids are the fallback). Debug / ad hoc always use test ids |
| `nonPersonalizedOnly` | `true` (personalized ads need a new build with App Tracking Transparency) |
| `interstitialEveryNGames`, `interstitialMinIntervalSec` | full-screen ads between games; 0 = never |
| `maxAdContentRating` | `G` (default), `PG`, `T`, `MA` |
| `screens` | per-screen banner switch, e.g. `{"main": false}` |
| `byCountry` | per-country overrides for KongShell (web) apps, e.g. `{"KR": {"bannerEnabled": false}, "US": {"interstitialEveryNGames": 3}}` |

Per-country ads (KongShell web apps, from LangKing 1.1.2): add `ads.byCountry.<CC>` (ISO country code, upper case)
in `apps/<appId>/config.json`. The fields outside `byCountry` are the default for every other country. Allowed in an
entry: `enabled`, `bannerEnabled`, `interstitialEveryNGames`, `interstitialMinIntervalSec`, `nonPersonalizedOnly`,
`maxAdContentRating`, `screens` (merged per screen). The KongShell Worker reads the requester's country from Cloudflare,
merges that entry over the default and sends the app the final `ads` block (never `byCountry`). Validate, commit, push
`main`: it applies at each app's next config call (Worker cache ≤ 5 min), no bundle or app update. Godot (KongKit)
builds ignore `byCountry`. Children's apps may not have it.

Scheduled per-country promotions (e.g. ad-free launch weeks): add `ads.promos` to the same `config.json`. During
`from`…`until` (absolute ISO times with a time zone, both inclusive) the listed countries get the promo's fields over
the default and `byCountry`; before and after, nothing changes. The app is told nothing about the promo (no notice).

```json
"ads": {
  "enabled": true, "bannerEnabled": true, "interstitialEveryNGames": 0,
  "promos": [
    { "id": "jp-vn-launch", "countries": ["JP", "VN"],
      "from": "2027-01-10T00:00+09:00", "until": "2027-01-31T23:59+09:00",
      "bannerEnabled": false, "note": "launch promo, owner 12/20" }
  ]
}
```

Fields per promo: `id` (a-z, 0-9, -), `countries`, `from`, `until`, optional `note` (never sent), and any of the
`byCountry` fields. `node tools/validate.mjs` refuses unparseable or reversed times, duplicate ids and two promos that
overlap for the same country. To schedule one: edit `apps/<appId>/config.json`, run `node tools/validate.mjs`,
commit and push `main` (CI deploys Cloudflare Pages in about a minute). It switches on and off by itself at the given
times; the Worker reads the config at most 5 minutes late, and an app sees it on its next start. To cancel, delete the
entry and push. KongShell apps only (LangKing 1.1.2+); Godot builds ignore it.

Test banner on / off for one app: set `"testPreview": true` (or `false`) in `apps/<appId>/config.json`, then
`node tools/validate.mjs`, commit, push `main`. Pages and its CDN take 1–10 minutes; a debug / ad hoc build reads the
config again at every launch, so close the app and open it again after that.

Cannot be changed here (needs a new app version): the AdMob app id (`GADApplicationIdentifier`), the ad SDK itself,
the `SKAdNetworkItems` list, App Tracking Transparency, and where the banner slot is.

## App-side contract

1. On launch fetch the URL with a 3 s timeout (cache 10–60 min).
2. Validate `schemaVersion == 1`; on any failure use the last good copy, else the defaults bundled in the app.
3. Remember shown notice ids on the device; skip expired or not-yet-started ones.
4. Changes go live 1–10 min after push (Pages build + CDN cache); the Cloudflare copy about 1 min after push
   (CI job `cloudflare`, cache 5 min).

## Change workflow

Edit `apps/<appId>/config.json` → `node tools/validate.mjs` → bump `updatedAt` → commit and push to `main`.

## Notices (공지사항) and FAQ, per app

Every app has its **own** announcement file: `apps/<appId>/notices.json` (format: `schema/notices.schema.json`).
It is the one place to edit an app's notices; other apps are not affected.

- Shown in the app under **Settings → 공지사항 / Notices** (KongKit opens
  `…/site/apps/<appId>/notices.html` full screen in the app; it reads this file, newest first, pinned on top).
- `"popup": true` also shows the notice once as a popup when the app starts (KongKit RemoteConfig). The old
  `notices` array in `config.json` still works for older app builds; new notices go in `notices.json`.
- The Settings row gets a small dot when the newest notice is one the user has not opened yet.

Add a notice: put a new object at the top of `notices`, then validate and push:

```json
{
  "id": "holiday-2026-12",
  "date": "2026-12-24",
  "title": { "ko": "연말 업데이트 안내", "en": "Holiday update" },
  "body": { "ko": "첫 문단.\n\n둘째 문단.", "en": "First paragraph.\n\nSecond paragraph." },
  "pinned": false,
  "popup": false
}
```

- `id`: unique in this app, lower case / digits / dashes, never reuse one. `date`: `YYYY-MM-DD` or UTC date-time;
  hidden until then. `title` / `body`: `en` required, `ko` recommended (other languages fall back to `en`); plain
  text, a blank line starts a paragraph. Optional: `pinned`, `popup`, `endAt` (hidden from then on), `platforms`,
  `minAppVersion` / `maxAppVersion`, `linkUrl` (web only; the in-app screen does not open links).
- Edit: change the text in place (keep the `id`). Remove: delete the object (or set `endAt`).
- `node tools/validate.mjs` → commit → push `main`. Live in 1–10 min, no app update needed.

FAQ: `site/apps/<appId>/faq.html` (static, all 16 languages in one file). Edit the `kk-item` blocks directly, in every
language section (same markup in each; `node tools/build-site.mjs` reports a section that differs). Notices empty /
offline / loading texts: `site-src/strings.json` (`notices.*`), stamped into `kk-page.js` by the build.
Page query (set by the app): `lang`, `app=1` (native look: no web header/footer, links shown as plain text),
`theme=light|dark`, `bg` / `card` / `text` / `accent` (hex without `#`), `kids=1` (no outside links, not even mail).
Shared look and logic: `site/kk-page.css`, `site/kk-page.js` (no tracking, no cookies, no storage).

## Launch notices (KongKit KKNotice): notices/

The popups an app shows at launch (KongKit `KKNotice`, KongKit >= feature/kk-notice). Content lives only here; the
apps bundle nothing but the outage / solo / maintenance fallback texts. Format: `schema/notice-index.schema.json`
(every field documented). Mirrored to Cloudflare Pages like `apps/**`.

```
notices/<appId>/index.json             {"schema": 1, "appId", "service": {...}, "notices": [...]}  (empty list = nothing)
notices/<appId>/<id>/content.<lang>.txt  mode "text": first line = title, the rest = plain-text body (ko + en required)
notices/<appId>/<id>/index.html        mode "web": the page (in-app web view on iOS, the browser elsewhere)
notices/common/...                     the same for notices every app shows (the app's own file wins on an id)
```

```json
{
  "schema": 1,
  "appId": "wordcurve",
  "service": { "online": "on" },
  "notices": [
    { "id": "winter-event-2026", "type": "feature", "mode": "text", "priority": 5,
      "startAt": "2026-12-24T00:00:00Z", "endAt": "2027-01-05T00:00:00Z", "platforms": ["ios", "android"],
      "minAppVersion": "1.0.3", "show": "once", "dont_show_again": "forever", "langs": ["ko", "en"],
      "buttons": [{ "text": { "ko": "옷장 열기", "en": "Open wardrobe" }, "action": "screen:wardrobe" },
                  { "label_id": "KK_NOTICE_LATER", "action": "enter" }] }
  ]
}
```

- `type`: `outage` | `feature` | `update` (soft: Update + Later) | `force_update` (full screen, no way past, needs
  `minSupportedVersion`) | `info`. `priority`: higher first; at most 2 notices per launch.
- `show`: `once` | `daily` (new KST day) | `every_launch`. `dont_show_again`: `forever` (다시 보지 않기) | `today`
  (오늘 하루 보지 않기, until KST midnight); synced across the user's devices. A new `id` always shows again: never reuse ids.
- `buttons` (1-2): `label_id` (an app string key, e.g. `KK_NOTICE_OK`, `KK_NOTICE_LATER`, `KK_NOTICE_MORE`, `UPDATE`)
  or `text` per language; `action`: `enter` | `url:<https URL>` (+ `then`: `stay` | `enter`) | `store` |
  `screen:wardrobe|rankings|settings|village` | `quit` (Android closes; iOS shows a "please close the app" screen).
- `service.online`: `off` = maintenance (every client solo, no connection attempts; `block: true` = full-screen
  maintenance screen), `degraded` = online with an info banner; `message_id` = the notice whose text to show.
- The apps fetch at launch (3 s timeout, cached with ETag) and on resume when the copy is 6 h old; offline they
  skip silently. Outage / solo fallback when the world server fails is automatic (no JSON needed).
- Check before pushing: `node tools/notices-validate.mjs` (also part of `node tools/validate.mjs` in CI). The validator
  is a plain module (`validate(doc, {folder, readFile, hasFile})`) an admin page can import.

### Notice admin (local only) and CLI

This repo is public, so there is no web page with write access. The admin is a local app on 127.0.0.1 that edits
this working copy (best: a separate worktree on its own branch):

```
node tools/admin/server.mjs [--port 8787] [--root <working copy>] [--icons <KongKit addons/kongkit/icons/kawaii>] [--open]
→ http://127.0.0.1:8787/
```

- Apps and their notices, create / edit / delete a notice (type, mode text|web, KST dates stored as UTC, version range,
  platforms, show, dont_show_again, 1-2 buttons and actions, text per language with ko + en), the service switch per
  app or common (on / off / degraded, message, block), and a live, approximate preview that follows KongKit's
  `core/notice.gd`, `core/notice_feed.gd` and `ui/notice_popup.gd`: icon per type, the type's default buttons stacked
  (first = primary), the 44 pt don't-show row above them, force_update / off + block as full screens without close or
  box, degraded as the closable strip under the HUD row, web notices as the iOS web view or the Android popup.
  `--icons` shows KongKit's own icon PNGs, read from a KongKit checkout at run time (not copied into this public repo).
- Every save is checked with `tools/notices-validate.mjs` against the files it would leave; invalid data is refused and
  nothing is written. Security: 127.0.0.1 only, Host checked, a per-run token in the page for every API call.
- **신고 검토** (`/reports`, Kong World chat reports, App Store 1.2): open reports per player and product, each with
  reason, the reporter's context, the server's 24 h log check, report count and decision history; buttons 제재 (next
  ladder step, chosen by the Worker), 경고, 문제없음. It forwards to the kong-world Worker's `/safety/*` operator routes
  and needs `KONG_OPERATOR_KEY` in the environment (`KONG_WORLD_URL` or `--world` for a local or dev Worker). The key
  stays in the server process; the page only has the per-run token. Nothing from the review is stored in this repo.
- **Publish** = a new local branch (default `notices/<KST stamp>`) from HEAD with one commit of `notices/` only, plus its
  diff. It never pushes; the main operator reviews the branch and pushes / merges it.
- A service message written in the switch becomes a message-only outage notice `service-<state>-<KST stamp>`
  (`maxAppVersion` 0.0.0, so it is never a launch popup by itself; the app shows it as the degraded strip or the
  maintenance screen); switching back to `on` clears `message_id` and removes that notice.

CLI with the same write path (for scripts and Slack): `node tools/notice.mjs --help`

```
node tools/notice.mjs list [app]
node tools/notice.mjs add wordcurve --id winter-event-2026 --type feature --start "2026-12-24 09:00" --end "2027-01-05 09:00" \
  --ko "겨울 이벤트\n본문" --en "Winter event\nBody" --button "ko=옷장 열기;en=Open wardrobe;action=screen:wardrobe" \
  --button "label=KK_NOTICE_LATER;action=enter" [--platforms ios,android] [--min 1.0.3] [--dont-show today] [--dry-run]
node tools/notice.mjs edit wordcurve winter-event-2026 --end "2027-01-10 09:00"
node tools/notice.mjs remove wordcurve winter-event-2026
node tools/notice.mjs service common off --ko "서버 점검\n30분 걸려요" --en "Maintenance\nAbout 30 min" [--block]
node tools/notice.mjs service common on
node tools/notice.mjs publish [--branch notices/xmas] [-m "..."]
```

Tests of the write path (schema-valid output, invalid input refused, server checks, publish never pushes):
`node tools/admin/test.mjs` (also in CI).

## Credits and licences (출처·라이선스), per app

Every attribution and licence an app needs lives in `apps/<appId>/credits.json` (format:
`schema/credits.schema.json`), shown by KongKit's KKCreditsSheet from the one Settings row 출처·라이선스. Groups in
order: weather, sky, music, fonts, voice, art, content, oss. An item has a name and `text` per language (`en`
required as the fallback) or `key` (a string the app already translates), plus optional `license`, `license_id`
(full text bundled in KongKit's KKLicenses, readable offline) and `url` (opened in the system browser). The app ships
the same file as `res://credits.json` (shown at once and offline); a newer `updated` here replaces it on the next
open. Validate with `node tools/validate.mjs`.

## Add a new app

`cp -R apps/_template apps/<appId>` → set `appId` in `config.json` and `notices.json` (empty the `notices` list) →
add `site/apps/<appId>/notices.html` + `faq.html` (copy another app's, change `data-app` and the texts) → fill
`page.json` and the icon (see "Company site") → `node tools/build-site.mjs` → validate → push.

## Shared: more apps

`shared/more-apps.json` lists our released apps for the in-app "More apps" page (settings). Only `released: true` apps are shown; the current app hides itself; kids apps show only `kidsSafe` apps and only behind the parental gate. Icons in `shared/icons/` (256 px PNG; after replacing one, bump the `?v=` of its URL so apps download it again). Update this file when an app launches — no app update needed. `name` = the live App Store name up to its " - " subtitle, per language (a language without its own App Store localization falls back to `en`, so it is left out): every KongKit version draws each row at a fixed height, and a name that wraps to two lines (most full store names with subtitles do) overlaps the next row.
