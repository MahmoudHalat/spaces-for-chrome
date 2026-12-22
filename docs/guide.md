# Guide

## Set Chrome up around it

**To hide Chrome's own tabs,** since Spaces lists them: right-click the tab strip, choose to show tabs vertically, then fold that list down to icons.

**To choose which side Spaces sits on:** Settings → **Left side** or **Right side**. You can also drag it or change its size, and it stays there beside Chrome.

**To hide the row of saved group names:** right-click the bookmarks bar and untick the option for tab groups.

## Everyday use

| To | Do this |
|---|---|
| Switch space | Swipe sideways with two fingers anywhere on the helper, click its emoji, or press Option+S |
| Reorder spaces | Drag an emoji, or focus it and press Option+arrow |
| Add, edit or delete a space | Right-click an emoji, or use ⋯ beside the space's name |
| Pin a tab | Point at it and click the pin, or drag it up |
| Unpin | Point at the pin and click the crossed-out pin. The tab stays open |
| Choose several | ⌘-click rows. Shift-click selects everything from your current tab or last choice, and Shift-drag selects every row you cross. Then make them open tabs, unpin, pin, close or move them, or drag them together |
| Make a folder | ⋯ beside the space's name. Drag pins into it |
| Move something to another space | Drag it onto that space's emoji |
| Add a favourite | Drag a tab or pin to the top row |
| Find anything | Option+F, then type |
| Put idle tabs to sleep | The moon, or Option+Z |
| Close Claude's finished groups | **Close done**, or Option+C. Pages you've pinned are kept. Any group that isn't a space and starts with ✅ counts as finished |
| Open Mail, Calendar and Drive in each space's own Google account | Switch account once in Gmail inside that space, and the space remembers it. Or set it in **Edit space**. Each space keeps its own favourite tabs |

Change shortcuts at `chrome://extensions/shortcuts`. Chrome allows four suggested ones, so "Previous space" starts without one.

## Coming from Arc

Settings → **Import from Arc**, then choose `StorableSidebar.json` in `~/Library/Application Support/Arc`. You see what was found before anything is saved. Site icons appear once you visit each site. To get them all at once, tick **Load site icons** when importing, or use Settings → **Load missing site icons**: it opens each site once in a minimised window, so the sites see a visit and it appears in your history. Passwords and history don't come over: export passwords from Arc while it still runs.

## Keeping it safe

- **Back up** now and then from Settings. Removing the extension from Chrome deletes its saved spaces.
- After Chrome quits or crashes, the helper offers your last tabs back.
- All spaces share one set of logins. For separate logins, use separate Chrome profiles, each with its own Spaces.

## Turn off Chrome's AI features

An extension can't do this. In Chrome, go to Settings → AI Innovations.

To turn off more of them at once, [`chrome-ai.mobileconfig`](chrome-ai.mobileconfig) is an optional settings profile for the Mac. Open it, then approve it in System Settings → General → Device Management. It blocks Gemini in Chrome, the on-device AI model, AI Mode, Help Me Write, Tab Compare, AI themes and AI history search. Chrome will then say it's "managed by your organisation". Remove the profile in the same place to undo it. It hasn't been tested on every Mac; check `chrome://policy` to see what took effect.

## Known limits

These come from Chrome or macOS:

- Spaces is a window of its own, and Chrome can't keep it on top. So where Chrome's window would cover it, Chrome's edge moves aside.
- The title bars can't be removed or coloured.
- It serves one Chrome window at a time: the one whose toolbar icon you clicked.
- Undo brings back a closed tab's address, not its history or anything typed into it.
