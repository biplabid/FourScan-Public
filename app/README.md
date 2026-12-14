# FourScan app

One Expo SDK 58 codebase (React Native 0.88, Expo Router) for the Android app, the iOS app
(later) and FourScan Web. See the root [README](../README.md) for how the pieces fit together.

## Run it

```powershell
npm install
copy .env.example .env.local   # EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID and EXPO_PUBLIC_API_URL
npx expo start --web           # FourScan Web on http://localhost:8081
npx expo start --dev-client    # on a phone with a development build installed
```

Google sign-in, the scanner's native parts, OCR, PDF previews and Highlight need a development
or preview build; they do not run in Expo Go.

Before you call a change done: `npx tsc --noEmit` and `npx expo lint`.

## Builds (EAS)

| Profile | What | Command |
| --- | --- | --- |
| `development` | Dev client for `npx expo start --dev-client` | `npx eas-cli@latest build -p android --profile development` |
| `preview` | Installable APK against the Cloud Run API | `npx eas-cli@latest build -p android --profile preview` |
| `production` | Play Store bundle | `npx eas-cli@latest build -p android --profile production` |

`eas.json` sets `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` for preview and
production (EAS does not upload `.env.local`). Changing TypeScript only still needs a new preview
build for testers; changing `app.config.ts`, a native package or `modules/` always does.

## Where things are

| Path | What |
| --- | --- |
| `src/app/` | Screens (Expo Router): `(tabs)` Library, Scan, Settings; `review`, `document/[id]`, `file/[id]`, onboarding |
| `src/components/` | UI, previews (`file-preview*.tsx`), share/delete (`file-actions*.tsx`), `highlight-editor.tsx` |
| `src/lib/` | Drive client, API client, upload queue, PDF/A writer, page tools, AI client |
| `src/hooks/use-layout.ts` | Phone / tablet / wide-screen breakpoints |
| `src/constants/theme.ts` | Colours, spacing, `ContentWidth`, `Breakpoints` |
| `modules/fourscan-ocr` | On-device text recognition (ML Kit v2) |
| `modules/fourscan-pdf` | PDF page rendering for previews; `imageSize` and `drawHighlights` for Highlight |
| `modules/fourscan-genai` | Gemini Nano on supported phones |
| `web-host/` | Hosting FourScan Web on Cloud Run ([README](web-host/README.md)) |
| `scripts/` | PDF.js copy, sRGB profile generator, PDF/A sample generator |

Files ending in `.web.ts(x)` replace their native twin in the web build (for example the web
share panel and the stubbed-out Highlight).
