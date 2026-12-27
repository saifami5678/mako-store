# Publish your game

## What to send

| Kind | File |
| --- | --- |
| Web game | One `.html` file, or a `.zip` with `index.html` |
| Python game | One `.py` file, or a `.zip` with `main.py` |
| Program | `.exe`, `.msi`, `.apk`, `.dmg`, `.AppImage` or `.deb` (only when the store's server is on) |

## How to send it

1. In the store, open **Publish** and choose **Add a game**. Choose your file.
2. Check the page, take pictures if you like, and press **Prepare the file**.
3. Save that file, open the form, drop the file under **Game file**, tick the box and press **Create**. This needs a free GitHub account.

When the store has a server, step 2 sends it straight away and there is no form.

A robot answers within a few minutes and says what to change, if anything. Then the store owner tries your game and puts it in the store.

**Already on GitHub?** Paste the link to your project, or to one folder of it, under **Game file**. If it has no file from the store inside, fill in the fields below it.

**An update?** Send it again with the same name, from the same GitHub account, and a higher version.

## What the store fills in

The store reads your file and fills in what it finds:

| It looks in | For |
| --- | --- |
| The page title, the manifest, `set_caption` in pygame | The name |
| The page description, the README, the text at the top of `main.py` | The line and the description |
| The page icon, the manifest, a file called `icon` or `logo` | The icon |

Then press **Try it and take pictures**, play, and press **Take a picture** at good moments. You can change everything, and add up to 12 pictures of your own. A game without an icon gets one with its first letter.

## How big can it be?

| Way | Web or Python game | Program |
| --- | --- | --- |
| The form on GitHub, as a file | 25 MB | not possible |
| The form on GitHub, as a link to a project or a zip on GitHub | 500 MB | not possible |
| In the store, with the cloud server | 200 MB | not possible |
| In the store, with the owner's own computer | 2 GB | 10 GB |

The store owner can change the last two rows. There, uploads go in pieces: you can pause, lose the connection or close the store, then choose the same file again within 3 days to carry on.

## Rules

- You made it, or you are allowed to share everything in it, including pictures, music and characters.
- Nothing harmful, hateful or sexual, and nothing that tricks people.
- Do not ask for passwords or personal details.

## How web games run

They run sealed, so a few things are different from a normal website:

- **Saving:** `localStorage` works, up to 5 MB. `indexedDB` and cookies do not.
- **Internet:** off, unless you tick "It needs the internet". Put libraries in the zip instead of loading them from a website.
- **Pages:** stay on one page. Links to other pages in your zip work, `location.href = "other.html"` does not.
- **Camera, microphone and location** are off.

## How Python games run

- `print`, `input`, `time.sleep`, `turtle` and `pygame` work as they do on a computer. So do NumPy and Pillow.
- Files your game writes, such as high scores, are kept (up to 1.5 MB).
- `tkinter`, `kivy` and `arcade` do not work.
- They also run on iPhones and browsers that cannot pause Python. There the store rewrites the waiting parts of your code when the game starts. Your files stay as they are.

## On phones

A game that listens to keys gets on-screen buttons for the keys it uses. A game that already works with touch gets none, but people can switch them on. Controllers press the same keys, unless your game reads the controller itself.
