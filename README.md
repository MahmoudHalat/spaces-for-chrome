# Spaces

A tab helper for Chrome on the Mac, for people who miss Arc. It sits beside Chrome's window and moves with it.

- **Spaces** you swipe between. One swipe moves one space. Each space is an ordinary Chrome tab group.
- **Pinned links and folders** that stay when the tab closes, Chrome quits or Chrome crashes. Favourites show in every space.
- **Claude's tab groups** in one place: the ones that need you first, and one click to close the finished ones.
- **Everything comes back** after Chrome quits or crashes: your last page first, the rest asleep in their spaces.
- **Clean up** with one click: closes tabs that are open twice, keeps the same page in different Google accounts, and puts idle tabs to sleep.
- **Import from Arc**, and backups to a file.

![Spaces beside a Chrome window: favourites, pinned links and folders, open tabs, Claude's groups, and a row of spaces to swipe between](docs/images/docked.png)

![The same sidebar in four spaces, Stargazing, Work, Morocco trip and Home, each in its own colour](docs/images/spaces.png)

*Every space has its own colour. The spaces in these pictures are made up; the sites are real public pages. The nebula is the Cosmic Cliffs, by NASA, ESA, CSA and STScI ([CC BY 4.0](https://esawebb.org/copyright/)).*

## Coming from Arc?

Arc shuts down on December 22, 2026. Spaces can bring over your spaces, pinned links, folders and favourites from the file Arc keeps on your Mac: open Settings → **Import from Arc**. You see what was found before anything is saved. Passwords and history don't come over, so export your passwords while Arc still opens. [The guide has the steps](docs/guide.md#coming-from-arc).

![Arc's announcement on arc.net: "We've decided to sunset Arc on December 22, 2026"](docs/images/arc-farewell.png)

## Is it safe?

It can see tab titles and addresses, it makes no network requests of its own, and every line is there to read.

| Permission | Why |
|---|---|
| `tabs` | See, open, close and move tabs |
| `tabGroups` | Each space is a tab group |
| `storage` | Keep your spaces, and the tabs from your last few sessions, on this Mac |
| `favicon` | Show site icons that Chrome already has |

It can't read or change what's on a page, and it has no analytics. Like any tab manager, it can open web addresses in tabs. It does that only for links you click, reopen or undo, for the tabs you had open when Chrome last closed (you can turn this off), and, if you choose to load site icons, for each site once in a minimised window. There are no packages and no build step: the files in [`extension/`](extension) are exactly what runs. `npm test` checks every file for the usual ways to break these rules. [SECURITY.md](SECURITY.md) lists exactly what is kept.

## Install

1. Click **Code → Download ZIP** above, unzip it, and keep the folder somewhere it won't be moved or deleted.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension` folder.
4. Click the Spaces icon in the toolbar. Pin it there if it's hidden behind the puzzle piece.

Installed this way, nobody can push an update to you. To update, replace the folder's contents and click the reload arrow on `chrome://extensions`.

The [guide](docs/guide.md) covers setting Chrome up around it, shortcuts, importing from Arc, and known limits.

## For developers

```
npm test             # the logic and the security rules, no browser needed
npm run test:chrome  # drives real Chrome, invisibly, with temporary profiles
```

Set `CHROME_PATH` to test another Chrome, such as Beta, and `HEADFUL=1` to watch. Needs Node 22 or later and Chrome 141 or later. There is nothing to install.

| Where | What |
|---|---|
| `extension/lib/` | Logic. `browser.js` is the only file that opens, closes or moves tabs |
| `extension/ui/` | The interface |
| `extension/background.js` | Keeps Spaces beside Chrome, and records open tabs |

Two things rely on behaviour that nobody promises to keep. Each is in one file, and the rest works without it: Claude's marks in group names (`lib/claude.js`) and Arc's file format (`lib/arc.js`).

[MIT licence](LICENSE). See [SECURITY.md](SECURITY.md) to report a problem and [CONTRIBUTING.md](CONTRIBUTING.md) to help.

Not connected to The Browser Company, Google or Anthropic. Arc is a trademark of The Browser Company.
