# FourScan Web hosting (Google Cloud Run)

FourScan Web is the Expo web export of this app, served by nginx as the Cloud Run service
`fourscan-web` in project `fourscan` (region `asia-south1`):
https://fourscan-web-364183213450.asia-south1.run.app

## Release a new version (PowerShell, in `app/`)

```powershell
$env:EXPO_PUBLIC_API_URL = "https://fourscan-api-364183213450.asia-south1.run.app"
$env:EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = "364183213450-o43a5qgd8cu34aup36jjbp4npa2suc2k.apps.googleusercontent.com"
npx expo export -p web --output-dir web-host/dist
gcloud run deploy fourscan-web --source web-host --project fourscan --region asia-south1 `
  --allow-unauthenticated --cpu 1 --memory 128Mi --concurrency 200 --min-instances 0 --max-instances 5
```

Set the two variables in the same terminal: `.env.local` points at a local API and would be
used otherwise. `dist/` is not committed.

Check the release: the page and `/pdfjs/pdf.min.mjs` answer 200, and the
`_expo/static/js/web/entry-….js` name in the live `index.html` matches the one in
`web-host/dist/_expo/static/js/web/`.

What the web does: sign in with Google, list and search the scans in `/FourScan`, preview them
(browser PDF viewer or PDF.js from `public/pdfjs`), open them in Drive, and **Share**. Share sends
the file through the computer's share menu where the browser supports it (Chrome and Edge on
Windows); otherwise the user can turn on a Drive "anyone with the link" view link and send it by
Gmail, the email app, WhatsApp Web or copy. There is no delete or upload on the web.

Last release: 12 December 2026, revision `fourscan-web-00008-bb4` (wide-screen document pages).

## One-time setup (done 2026-12-09)

- The web address is in the API's `CORS_ORIGINS` (Cloud Run service `fourscan-api`).
- The web address is an **Authorised JavaScript origin** of the Web OAuth client
  (Google Cloud console → Google Auth Platform → Clients → Web client).
- For a custom domain (for example `app.fourscan.example`), map it to `fourscan-web`, then
  add that origin to both lists above as well.
