# Ratings and comments

**Intent:** The feedback forum of PhotoMosaic, for FinTracker: people rate the app, say what helps or is missing, and browse the answers.

**Goals**
- A public page in German, English and French: 1 to 5 stars, comment, nickname, then the average and all comments, newest first.
- Comments appear only after the owner has approved them, by the link in a mail or with `review.mjs`.
- A link in the menu of the app opens the page in a new tab.

**Non-goals:** Pictures, replies, likes, accounts, e-mail addresses.

**Constraints:** The app promises that data never leaves the device. Its security policy stays as it is, and the link passes only the language. The page warns against writing amounts, account details or passwords.

**Approaches**
1. Page of its own on GitHub Pages (`docs/`), with its own Cloudflare Worker and D1 database. **Chosen.**
2. Form inside the app: would have to allow outside connections next to the open vault.
3. One Worker shared with PhotoMosaic: saves a database, but means rebuilding a forum that is in use.

**Stored:** nickname, stars, comment, language, date, approved or not. The IP address only serves the rate limit and is not written to the database.
