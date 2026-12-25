# Mobile app

The native FinApp app is built with Expo SDK 57, React Native, Expo Router, and the shared native screens in **@finapp/ui**.

## Run locally

For local development, start Convex and the dashboard from the repository root, then set the native public URLs in the Expo environment:

```sh
EXPO_PUBLIC_CONVEX_URL=http://10.0.2.2:2608
EXPO_PUBLIC_CONVEX_SITE_URL=http://10.0.2.2:2610
```

Start Expo from the repository root:

```sh
bun run --cwd apps/mobile start
```

For Expo Go over WAN, use the tunnel mode from **apps/mobile**:

```sh
cd apps/mobile
bunx expo start --go --tunnel
```

Expo CLI and Expo Go should use the same Expo account. The server must remain running while Expo Go is connected. Docker Compose also provides a development-client Metro service through **bun run dev:mobile**.

## Storage and updates

Installed native builds use the SQLCipher-backed SQLite database. Expo Go cannot load SQLCipher, so it uses an in-memory database and encrypted local snapshots. Expo Go uses Metro and does not load EAS Updates. Production builds use the **production** update channel and app-version runtime; publish a compatible update with:

```sh
bun run eas update --channel production --environment production --message "Describe the change"
```

EAS Updates do not replace native binary changes. App icons and other native configuration changes require a new native build.

## App icons

The universal icon is **assets/icon.png**. Android adaptive icons use **assets/android-icon-foreground.png**, a black background, and **assets/android-icon-monochrome.png** for themed icons. Both adaptive layers have transparent padding to fit the full F inside Android’s 66 dp safe zone on a 108 dp canvas. To regenerate them, render the transparent and monochrome [logo masters](../../assets/logo/README.md) at 716 × 716 and center them on a transparent 1024 × 1024 canvas. The web favicon uses **assets/favicon.png**.

## Checks and builds

```sh
bun run typecheck:mobile
bun run --cwd apps/mobile test
bun run --cwd apps/mobile lint
bun run expo:doctor
```

Use **bunx expo run:ios**, **bunx expo run:android**, or the configured EAS profiles for native builds. Product and native build numbers are generated from **version.json**; see [versioning](../../docs/versioning.md).
