# Mako Store

A free store for games and apps. Install the store on a phone or laptop, then install games inside it. They keep working without internet.

**Open the store:** https://saifami5678.github.io/mako-store/

![The front page of Mako Store](docs/home.jpg)

## Get it on your device

| Device | How |
| --- | --- |
| iPhone, iPad | Open the address in Safari, tap Share, then Add to Home Screen |
| Android | Open it in Chrome, tap the ⋮ menu, then Add to Home screen or Install app |
| Windows, Mac, Linux | Open it in Edge or Chrome and press the install icon in the address bar |

## Find your way around

| Press | To |
| --- | --- |
| `Ctrl K` or `/` | Search apps, pages and actions |
| `←` `→` in a screenshot | See the next one |
| Navy, Light, Auto | Change the colours. On a phone, this is under Account |

## Play your own file

Press **Open a file**, or drop a file anywhere on the store.

| File | What works |
| --- | --- |
| `.html` | Any single-page game |
| `.zip` | A web game with `index.html`, or a Python game with `main.py` |
| `.py` | Text games, `turtle` and `pygame`. Not `tkinter`, which needs a desktop window |

It stays on that device. To share it, open **Library** and press **Publish it**.

## What it can do

- **Downloads** pause, resume and survive a lost connection or a closed window.
- **Saves** follow you to your other devices when you sign in. Under **Account** you can also back them up to a file.
- **Phones** get on-screen buttons in keyboard games. The store finds out which keys a game uses, and you can change them. Game controllers work too.
- **Updates** show what is new, and can install by themselves.
- **Publishing** starts with the file: the store fills in the name, the description and the icon, and you take the pictures while you play.
- **Makers** get their own page, a chart of installs, and can reply to reviews.
- **Pin** the apps you use most to the side menu.

## Two ways to run the store

- **On GitHub, always on.** This page, the approved apps and the upload form. Nothing to look after.
- **Your own server, when you want it.** Adds accounts, uploads inside the store, ratings, reports and the review desk. On Windows, double-click `start-server.bat`. See [docs/SERVER.md](docs/SERVER.md).

## Is it safe?

- Uploaded games run in a sealed frame. They cannot read the store, your files or other games, and they have no internet unless their page says so.
- Nothing appears in the store until the owner approves it.
- Programs such as `.exe` and `.apk` run outside the store, so it cannot limit them. The server checks them with the virus scanner on its computer, and the store warns people before the download. No check catches everything.

## For the owner

| To do this | Do that |
| --- | --- |
| Approve something sent through GitHub | Open the issue, try the zip, then reply with the `/approve` line the robot wrote |
| Update your own apps | Nothing. GitHub looks for new versions four times a day. To do it at once: **Actions**, **My apps**, **Run workflow** |
| Add one of your own apps | Add it to `tools/own-apps.json`, then run that workflow |
| Take an app down | Delete it from `catalog/catalog.json` and push |
| Change the name or address | `store.config.json` |

Games can be up to 2 GB and programs up to 10 GB on your own server, and you can change both. On GitHub a game can be up to 500 MB. GitHub allows 1 GB for the whole website and about 100 GB of downloads a month.

## Tests

`npm test` checks the server and the upload rules. `tests/browser.mjs` drives the real store in Chrome, and `tests/bigfiles.mjs` does the same with big files and cut connections. After each change GitHub also runs **Real devices**: Windows with its virus scanner, Safari on a Mac, an iPhone simulator, and the online link.

Font: Zen Kaku Gothic New (SIL Open Font License). Python: [Pyodide](https://pyodide.org) (Mozilla Public License 2.0).
