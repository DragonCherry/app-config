# app-config

Serverless remote config and notices for our apps, served by GitHub Pages (CDN).
**Public repo — never put secrets here.**

## Layout

```
apps/
  _template/config.json   # copy this for a new app
  <appId>/config.json     # one folder per app (folder name = appId)
schema/config.schema.json # the format every config must follow
tools/validate.mjs        # node tools/validate.mjs — runs in CI on every push
site/                     # public App Store pages (plain HTML/CSS, no scripts/trackers)
  index.html privacy.html support.html apps/<appId>.html
```

App Store URLs: support `https://dragoncherry.github.io/app-config/site/support.html`, privacy
`…/site/privacy.html` (one policy for all apps, en + ko), marketing `…/site/apps/<appId>.html`.
Keep `privacy.html` in sync with what the apps actually send (today: Sentry crash reports only, IP/geo scrubbed).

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

## Add a new app

`cp -R apps/_template apps/<appId>` → set `appId` → validate → push.

## Shared: more apps

`shared/more-apps.json` lists our released apps for the in-app "More apps" page (settings). Only `released: true` apps are shown; the current app hides itself; kids apps show only `kidsSafe` apps and only behind the parental gate. Icons in `shared/icons/` (256 px PNG). Update this file when an app launches — no app update needed.
