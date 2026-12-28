# Salesman Claim functions

One callable function, `claimScanReceipt`, reads the photos taken in the Salesman Claim app. It runs
in the `iht-invoices` Firebase project, region `asia-southeast1`, on Node 22.

## Deploy

```sh
cd functions && npm ci && npm test && cd ..
firebase deploy --only functions:salesman-claim --project iht-invoices
```

**Always include `:salesman-claim`.** The project's other functions (`sendPasswordReset`,
`monthlyOverdueEmail`, `scheduledBackup` and more) are deployed from the iht-invoices repo, which uses
the default codebase. This repo declares only the `salesman-claim` codebase, so deploying it leaves
those alone. Never run a plain `--only functions` from a checkout that declares the default codebase
without checking first: it can delete functions that are missing from that checkout.

Deploy the function **before** the updated `index.html` goes live, or the scan buttons will fail.

## API key

Copy `.env.example` to `.env` in this folder and set `ANTHROPIC_API_KEY`. The Firebase CLI uploads it
with the deploy. `.env` is ignored by git; this repo is public, so never commit a key. The name is the
same as in the Invoice Tracker functions, so one key serves both. After changing it, deploy again.

## Request

```
{ kind: 'odometer' | 'receipt' | 'tng',
  category: 'parking' | 'fne' | 'others',            // receipts only
  images: [{ mediaType, dataBase64 }] }
```

It returns the JSON object described by the matching schema in `prompts.js`. The prompt, schema, model
and token limit are chosen here; anything else in the request is ignored.

| Limit | Value |
|---|---|
| Who | Signed in (not anonymous), with an active `/staff/{uid}` record |
| Photos | 1 to 8, JPEG / PNG / WebP / GIF, 5 MB each, 7 MB together |
| Scans | 10 a minute and 100 a day per person |
| Waiting for the AI | 50 seconds |

Scans are counted at `/aiRateLimit/{uid}/claude`: a list of the times (in milliseconds) of that
person's calls in the last 24 hours. The Invoice Tracker functions share this path and must use the
same format for the budget to be shared.

## Tests

`npm test`. No network, key or emulator needed.
