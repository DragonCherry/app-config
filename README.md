# app-config

Serverless remote config and notices for our apps, served by GitHub Pages (CDN).
**Public repo — never put secrets here.**

## Layout

```
apps/
  _template/config.json   # copy this for a new app
  <appId>/config.json     # one folder per app (folder name = appId)
  <appId>/notices.json    # that app's announcements (Settings → 공지사항), see "Notices and FAQ"
schema/config.schema.json # the format every config must follow
schema/notices.schema.json
tools/validate.mjs        # node tools/validate.mjs — runs in CI on every push
site/                     # public App Store pages (plain HTML/CSS, no trackers; kk-page.js only renders notices/FAQ)
  index.html privacy.html support.html apps/<appId>.html
  apps/<appId>/notices.html apps/<appId>/faq.html   # opened in the apps from Settings
```

App Store URLs: support `https://dragoncherry.github.io/app-config/site/support.html`, privacy
`…/site/privacy.html` (one policy for all apps, en + ko), marketing `…/site/apps/<appId>.html`.
Keep `privacy.html` in sync with what the apps actually send (today: Sentry crash/error reports + release-health sessions with KongKit's random per-device keychain id, real
devices only, non-kids apps only; IP/geo scrubbed; see KongKit docs/PRIVACY.md).

URL per app: `https://dragoncherry.github.io/app-config/apps/<appId>/config.json`

## What a config holds

- `minSupportedVersion` — below it the app blocks and asks to update; `latestVersion` — soft hint.
- `features` — on/off flags.
- `ads` — ad switches and frequency (all apps are free + ads).
- `notices` — announcements: unique `id`, `title`/`body` per language (`en` required, `ko` etc.), `startAt`/`endAt` (UTC ISO), `showOnce`, optional `platforms`, `minAppVersion`/`maxAppVersion`, `linkUrl`.

## App-side contract

1. On launch fetch the URL with a 3 s timeout (cache 10–60 min).
2. Validate `schemaVersion == 1`; on any failure use the last good copy, else the defaults bundled in the app.
3. Remember shown notice ids on the device; skip expired or not-yet-started ones.
4. Changes go live 1–10 min after push (Pages build + CDN cache).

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

FAQ: `site/apps/<appId>/faq.html` (static, ko + en in one file). Edit the `kk-item` blocks directly.
Page query (set by the app): `lang`, `app=1` (native look: no web header/footer, links shown as plain text),
`theme=light|dark`, `bg` / `card` / `text` / `accent` (hex without `#`), `kids=1` (no outside links, not even mail).
Shared look and logic: `site/kk-page.css`, `site/kk-page.js` (no tracking, no cookies, no storage).

## Add a new app

`cp -R apps/_template apps/<appId>` → set `appId` in `config.json` and `notices.json` (empty the `notices` list) →
add `site/apps/<appId>/notices.html` + `faq.html` (copy another app's, change `data-app` and the texts) → validate → push.

## Shared: more apps

`shared/more-apps.json` lists our released apps for the in-app "More apps" page (settings). Only `released: true` apps are shown; the current app hides itself; kids apps show only `kidsSafe` apps and only behind the parental gate. Icons in `shared/icons/` (256 px PNG). Update this file when an app launches — no app update needed.
