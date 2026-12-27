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

## Send in your game

Open the store, choose **Publish**, then **Add a game**. The store checks your file, fills in the page and packs everything into one file. Drop that file into the form it opens, and the owner gets it. Details: [docs/PUBLISHING.md](docs/PUBLISHING.md).

## Three ways to run the store

| | What it adds | Always on |
| --- | --- | --- |
| **GitHub only** (as it is now) | The store, the approved apps and the upload form | Yes |
| **Plus a free cloud server** | Accounts, uploads inside the store, ratings, reports, progress on every device. See [docs/CLOUD.md](docs/CLOUD.md) | Yes |
| **Plus your own computer** | The same, with much bigger files and programs such as `.exe`. See [docs/SERVER.md](docs/SERVER.md) | While it is on |

## Is it safe?

- Uploaded games run in a sealed frame. They cannot read the store, your files or other games, and they have no internet unless their page says so.
- Nothing appears in the store until the owner approves it.
- Programs such as `.exe` and `.apk` run outside the store, so it cannot limit them. The server checks them with the virus scanner on its computer, and the store warns people before the download. No check catches everything.

## For the owner

| To do this | Do that |
| --- | --- |
| Approve something sent through GitHub | Open the issue, download the file, try it with **Open a file** in the store, then reply with the `/approve` line the robot wrote |
| Update your own apps | Nothing. GitHub looks for new versions four times a day. To do it at once: **Actions**, **My apps**, **Run workflow** |
| Add one of your own apps | Add it to `tools/own-apps.json`, then run that workflow |
| Take an uploaded app down | Reply `/remove` in its issue, or `/remove` and the last part of its address in the store |
| Change the name or address | `store.config.json` |

Games can be up to 2 GB and programs up to 10 GB on your own server, and you can change both. On GitHub a game can be up to 500 MB. GitHub allows 1 GB for the whole website and about 100 GB of downloads a month.

## Tests

`npm test` checks the server and the upload rules. `tests/browser.mjs` drives the real store in Chrome, and `tests/bigfiles.mjs` does the same with big files and cut connections. `tests/visitor.mjs` and `tests/cloudstore.mjs` walk through the store at its real address, without and with the cloud server. After each change GitHub also runs **Real devices**: Windows with its virus scanner, the online link and the cloud server. **Mac and iPhone** is started by hand, because GitHub often has no free Mac.

Font: Zen Kaku Gothic New (SIL Open Font License). Python: [Pyodide](https://pyodide.org) (Mozilla Public License 2.0).
