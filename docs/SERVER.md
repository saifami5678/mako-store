# Your own server

The server is one small program. Accounts, uploads and ratings are kept in `server/data` on your computer, and nowhere else.

## Start it

1. Install Node.js once from https://nodejs.org (the version marked LTS).
2. Double-click `start-server.bat`. On Mac or Linux, run `npm start`.
3. The store opens at http://localhost:8080. Choose **Sign in**, then create your account with the **owner code** shown in the server window.

Keep the window open while you want the server on.

## Let other people reach it

1. Once: open Command Prompt and run `winget install --id Cloudflare.cloudflared`.
2. Double-click `start-server-online.bat`. It shows a link to send to people.

This uses Cloudflare's free quick tunnel. It needs no account, but Cloudflare means it for testing, and the address changes each time. For a permanent address, make a free Cloudflare account and a named tunnel with your own domain. The server runs the same way on any computer with Node.js.

Anyone with the link can create an account and send you files. Nothing is shown to others until you approve it.

## Review desk

Open **Account**, then **Open the review desk**.

- **Try it** runs the game sealed, before anyone else sees it.
- **Approve**, or **Send back** with a note about what to change.
- **Copy to the GitHub folder** puts approved apps into `catalog`. Push the folder with GitHub Desktop and they stay in the store even while the server is off.

## Good to know

- **Backup:** copy `server/data`. It is never sent to GitHub.
- **Forgotten password:** stop the server and run `node server/server.mjs reset-password NAME`.
- **Copied work:** if somebody reports that an app is theirs, take it down first and then look into it.
