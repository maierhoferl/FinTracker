<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo.svg" alt="FinTracker" height="72">
  </picture>
</h1>

Local financial overview for the family. Data is stored encrypted in the `data/` folder and never leaves this device.

## Languages

The interface is available in English, German and French. FinTracker follows the browser language at first (English if it is none of the three). Change it on the lock screen or under “Settings” → “Language”; the choice applies to that browser. Your own entries, and existing change log entries, are not translated.

## Which countries?

FinTracker works in every country: accounts, securities, real estate, loans, pensions, insurance, documents, logins and the emergency folder are not tied to any one country. Entries can be made in 15 currencies, with the overall view in CHF, EUR or USD.

There are also features specific to Switzerland and Austria:

- **Switzerland:** AHV (state pension), pension fund (2nd pillar), pillar 3a, property values based on the SNB price index
- **Austria:** state pension account (Pensionskonto), severance fund (Abfertigung neu), property values based on the Eurostat price index
- **Emergency checklist:** The template names authorities and deadlines for Geneva and Austria. Adjust the steps for other countries and cantons.

Everywhere else: choose “Other pension” for pensions and “Do not update” for real estate.

## Getting started

When downloaded from GitHub, FinTracker needs Node.js 22 or newer, which is not included in the repository.

1. Install Node.js from https://nodejs.org.
2. On GitHub, choose “Code” → “Download ZIP” and unpack it.
3. Start it:
   - **Mac:** Double-click `start.command`. The browser opens by itself.
   - **Windows:** Open a terminal in the FinTracker folder, enter `node server.mjs`, then open http://localhost:4747 in the browser.

Keep the terminal window open while the app is running.

### Without installation, for example for relatives

With Node.js in the `runtime/` folder, FinTracker starts with a double-click on `start.bat` (Windows) or `start.command` (Mac with Apple silicon), with nothing to install. Macs with an Intel chip always need Node.js installed.

Files from https://nodejs.org/dist/ (most recently v26.15.1): `win-x64/node.exe` as `runtime/node.exe`, `bin/node` from `node-…-darwin-arm64.tar.gz` as `runtime/node-mac-arm64`.

The whole folder can be copied to a USB stick. Copies do not sync with each other: designate one as the original.

## For relatives

1. Read the printed emergency folder first. It contains steps, contacts and all assets.
2. To use the app on the computer that is already set up: open `start.bat` (Windows) or `start.command` (Mac), enter the password and select “Emergency” on the left. Login details are under “Passwords”, paperwork under “Documents”.
3. On another device: copy the whole folder including `runtime/`, start it, choose “Restore backup” and open the backup file.

Without the password, the data cannot be recovered.

“Emergency” → “Login instructions” prints a one-page guide (computer, folder, password). Passwords go only onto the paper and are not stored in the process.

## History

Every change of a balance, price or quantity is kept with its date. “Analysis” shows the development and splits each change into deposits and withdrawals, performance and currency.

- **Securities with a ticker symbol and currencies:** when prices are updated, FinTracker adds the daily closing prices and exchange rates missed since the last time (weekly if older than a year). To see a security from its purchase on, open it, choose “Enter earlier value” and enter the purchase date, value and quantity.
- **Accounts, loans and pension capital:** “Enter balances” takes the date of the statement. An older balance only adds to the history.
- **Metals and property** are recorded when prices are updated, without filling gaps.

### Robo-advisor

Create one “Securities account” of the type “Robo-advisor / managed portfolio” per portfolio. Enter the total value and the amount paid in so far (deposits minus withdrawals), both from the provider’s app, and update both under “Enter balances”, for example monthly. This way deposits do not look like gains. Do not enter the ETFs it contains as well, or they count twice.

## Documents

PDFs, images and other files (up to 49 MB) can be stored under “Documents” or directly with an account or contract. Each file is encrypted individually in `data/files/`. PDFs and common image formats open in the app, everything else is downloaded. Downloaded copies are not encrypted.

## Logins

Every account, contract and payment has a “Login” section with a web address and login details. The default is “In a password manager” (list one or more managers under “Passwords”); alternatively, FinTracker stores the password itself. Once entered, the login appears with the entry, in the lists (“Log in”) and under “Passwords”. Securities use the login of their securities account.

## Backup

- The downloaded backup contains all documents. The daily snapshots in `data/backups/` contain only the information about them; the files themselves are in `data/files/`.
- The first state of each day with changes is kept in `data/backups/` (90 snapshots). These files can also be restored.
- In addition, regularly download an encrypted backup to a USB stick under “Settings”.

## What is sent to the internet?

| Source | Purpose | Data sent |
|---|---|---|
| Yahoo Finance (unofficial API) | Shares, ETFs, funds, search | Ticker symbol, date range, search text |
| frankfurter.dev (ECB rates) | Currencies | Date range |
| gold-api.com | Gold, silver, platinum, palladium | Metal |
| SNB, Eurostat | Property price indices | Region, property type |

Amounts, quantities, names, comments, documents and passwords are never sent. If a source is unavailable, the last value is kept.

## Ratings and comments

On the [comments page](https://maierhoferl.github.io/FinTracker/comments/) people rate FinTracker and say what helps them or what is missing. It is separate from the app, which only links to it and passes on the language. Only a nickname, the rating, the comment, its language and the date are stored, and each comment is checked before it appears.

The page is in `docs/comments/`. To publish it, open Settings > Pages on GitHub, choose “Deploy from a branch”, then `main` and `/docs`. The comments are stored by a Cloudflare Worker with a D1 database, in `comments-api/`. First setup, after `npx wrangler login`:

```sh
cd comments-api
npx wrangler d1 create fintracker-comments   # put the database_id into wrangler.toml
npx wrangler d1 execute fintracker-comments --remote --file schema.sql
npx wrangler deploy
npx wrangler secret put MAIL_TO      # your address, verified as a destination address in Cloudflare
openssl rand -hex 32 | npx wrangler secret put REVIEW_KEY   # signs the links, a new one makes old links invalid
```

Each new comment arrives by email, with a link to publish or delete it. Whoever has the link can decide about that one comment, so don’t forward the mail. Without the two secrets no mail is sent. Comments can also be checked in the terminal:

```sh
node comments-api/review.mjs       # publish or delete new comments
node comments-api/review.mjs all   # also go through the published ones
```

## Tests

`node test.mjs`

German source texts serve as translation keys; `public/i18n.js` holds the English and French versions. The tests fail if a translation is missing.

## License

[MIT](LICENSE)
