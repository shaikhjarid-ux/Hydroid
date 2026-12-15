# Hydroid

Open-source Android app store for F-Droid, IzzyOnDroid and GitHub releases, built on the NativeShad UI kit (MIT).

## Run it

```bash
npm install
npx expo install --fix        # aligns the Expo package versions
npx expo run:android          # development build: needs Android Studio / SDK
```

Expo Go can browse the curated apps, but the catalog sync, installing and the installed list
need the native module in `modules/apk-manager`, so use the development build.

First launch downloads the F-Droid index (about 78 MB) and IzzyOnDroid's. Settings has a Wi-Fi only switch.

## Layout

| Path | What it does |
|---|---|
| `services/repoService.ts` | Sources, signed index sync, GitHub releases, search |
| `services/curated.json` | Front page apps (edit this to change them) |
| `services/normalize.ts` | Parsing, version and APK selection |
| `services/installManager.ts` | Download queue and install checks |
| `services/updates.ts`, `background.ts` | Update detection and notifications |
| `modules/apk-manager` | Kotlin: PackageInstaller, signatures, index splitting |

## Compared with Aurora Store

Aurora is a Google Play client; Hydroid serves FOSS repositories, so Google accounts, device spoofing
and paid apps do not apply.

Covered: browse, categories, search, details with screenshots / changelog / permissions, download queue
with pause and retry, session installer with silent updates on Android 12+, updates with skip and ignore,
installed apps, favourites with export / import, `market://` and Play links, update notifications.

Not yet: root and Shizuku installers, automatic background installing, downloads that survive the app
being killed, split APKs, proxy support, app lock, translations.
