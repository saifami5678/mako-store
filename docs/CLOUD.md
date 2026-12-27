# The store's server in the cloud

With this, accounts, uploads, ratings and the review desk work day and night, with your computer off. It uses Cloudflare's free plan. You need a Cloudflare account (free, no card).

## Set it up once

1. Make a free account at https://dash.cloudflare.com/sign-up.
2. Open **Workers & Pages**, then **Create**, then **Import a repository**. Connect GitHub and choose `mako-store`.
3. Leave everything as it is and press **Save and Deploy**. After a minute you get an address such as `https://mako-store.yourname.workers.dev`.
4. Open the new Worker, then **Settings**, **Variables and Secrets**, **Add**. Choose **Secret**, call it `OWNER_CODE`, and give it a code of 8 or more characters that nobody can guess.
5. Put the address in `store.config.json`, after `"server":`, and push. The store uses it a few minutes later.
6. In the store, choose **Sign in**, then **I need an account**, and type the owner code. That account owns the store. The code works once.

From then on, Cloudflare updates the server by itself each time the project changes on GitHub.

## What fits

| | Free plan |
| --- | --- |
| Everything together | 5 GB |
| One game | 200 MB to start with. At the review desk you can choose up to 1 GB |
| Everything from one account | 400 MB to start with, up to 3 GB |
| Progress from one account | 20 MB |
| Visits | 100,000 requests a day. Opening the store takes about 3, and one game about 1 for every 16 MB |

- The last 300 MB stay empty, so ratings and accounts keep working when the space is full.
- If a day's limit is reached, the server pauses until the next day (UTC). The store, the apps on GitHub and everything installed keep working. Cloudflare does not charge anything on the free plan.
- **Programs** such as `.exe` and `.apk` are not accepted here, because there is no virus scanner. Your own server at home takes them.

## Good to know

- **Forgotten password:** at the review desk, under **People**, give the person a code. If you forget your own, change `OWNER_CODE` in Cloudflare and use the new code under **I forgot my password**.
- **Moving:** the server at home and the one in the cloud are separate. Accounts and uploads do not move from one to the other.
- **Try it on your own computer first:** `npx wrangler dev`, with `OWNER_CODE=some-long-code` in a file called `.dev.vars`.
- **Test it:** `WRANGLER=<path to wrangler> node tests/cloud.mjs` runs the whole server in Cloudflare's own engine.
