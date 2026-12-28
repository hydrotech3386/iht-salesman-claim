# Firebase setup for the Salesman Claim App

The app runs on the existing **`iht-invoices`** project, shared with the Invoice Tracker. The
database rules, the migration script and the tests for both apps are in the
[iht-invoices](https://github.com/hydrotech3386/iht-invoices) repo.

## Sign-in

| Setting | Must be |
|---|---|
| Authentication → Sign-in method → **Email/Password** | Enabled |
| Authentication → Sign-in method → **Anonymous** | Disabled, once everyone has moved over |
| Realtime Database rules | `database.rules.json` from the iht-invoices repo |

After sign-in the app reads `/staff/{auth.uid}`. No record, or a role of `pending` or
`suspended`, means a clear message and an automatic sign-out.

```
staff/{auth.uid}
  name, email
  role        management | admin | account | salesman | staff | pending | suspended
  salesman    the agent name used on invoices and claims
```

### Adding someone

There is no registration in the app. Either run `migration/migrate.js` in the iht-invoices repo
with a CSV, or in the Firebase Console add the user under Authentication and then add
`/staff/{their uid}` with the fields above. They set a password with **Forgot password?**.

**Forgot password?** calls the `sendPasswordReset` function (region `asia-southeast1`, code in the
iht-invoices repo), which emails the link. That function must be deployed for resets to work.

## Photo scanning

The scan buttons call the `claimScanReceipt` function (region `asia-southeast1`, code in
[functions/](functions/README.md) in this repo). It must be deployed, with its API key set, for
scanning to work. It counts each person's scans under `/aiRateLimit`, which only functions may touch:
the rules in the iht-invoices repo must not give the app access to it.

## What the rules allow

| Path | Who |
|---|---|
| `salesmanClaims/{auth.uid}` | That person: read and write |
| `salesmanClaims` (everyone) | `management` and `admin`: read only |
| `salesmanLists` | All active staff |
| `staff/{auth.uid}` | That person: read |
| `staff` (everyone) | `management` and `admin` |

Claims used to be stored under the old `invoiceUsers` ids. The migration script copies them to
the new uids and leaves the old ones in place for rollback.

## Hosting

The app must be opened from `https://hydrotech3386.github.io`. The Firebase API key is limited to
that address, so sign-in fails when `index.html` is opened as a file.

## Testing on a computer

Use the emulators, which need no change to the live project. In the iht-invoices folder:

```sh
firebase emulators:start --project demo-iht-invoices --only auth,database
```

Then serve this folder (`python3 -m http.server 8001`) and open
`http://localhost:8001/?emulator=1`. The switch works only on `localhost` / `127.0.0.1`; other
ports can be given with `&authPort=…&dbPort=…`.

To try scanning too, start the emulators from **this** folder instead, with `functions/.env` set up:

```sh
firebase emulators:start --project demo-iht-invoices --only auth,database,functions
```

The function must be on port 5001. Scans made this way call the real Claude API. This folder has no
database rules, so use the iht-invoices folder to test access.

## Built-in connection test

**Run connection test** on the sign-in screen checks that Firebase loads and the database is
reachable. With an email and password filled in it also checks the account, its staff record, and
access to its claims and the shared lists, then signs out again. Each failure shows the raw error
and the fix.

## Storage — not used

The app keeps no photos, so Firebase Storage is **not required**.
