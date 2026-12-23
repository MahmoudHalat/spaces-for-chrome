# Guide

## Set Chrome up around it

**To hide Chrome's own tabs,** since Spaces lists them: right-click the tab strip, choose to show tabs vertically, then fold that list down to icons.

**To choose which side Spaces sits on:** Settings → **Left side** or **Right side**. You can also drag it or change its size, and it stays there beside Chrome.

**To make the top bar blend in:** macOS tints it with your wallpaper. If it stands out from the sidebar in the dark look, open Settings → More → **Match the top bar**, then click an empty part of the bar.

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
| Clean up | The broom, or Option+Z. It closes tabs that are open twice, in one space or several, and puts idle ones to sleep. **Undo** brings everything back |
| Close Claude's finished groups | **Close done**, or Option+C. Pages you've pinned are kept. Any group that isn't a space and starts with ✅ counts as finished |
| Open Mail, Calendar, Drive and Meet in each space's own Google account | Switch account once in Gmail inside that space, and the space remembers it. Or set it in **Edit space**. Meet links from other apps, like Slack, follow it too. Each space keeps its own favourite tabs |

Change shortcuts at `chrome://extensions/shortcuts`. Chrome allows four suggested ones, so "Previous space" starts without one.

## Coming from Arc

Settings → **Import from Arc**, then choose `StorableSidebar.json` in `~/Library/Application Support/Arc`. You see what was found before anything is saved. Site icons appear once you visit each site. To get them all at once, tick **Load site icons** when importing, or use Settings → **Load missing site icons**: it opens each site once in a minimised window, so the sites see a visit and it appears in your history. Passwords and history don't come over: export passwords from Arc while it still runs.

## Keeping it safe

- **Back up** now and then from Settings. Removing the extension from Chrome deletes its saved spaces.
- After Chrome quits, crashes or loses its last window, your tabs come back by themselves the next time it opens: the page you were on first, the rest asleep in their spaces. Pages you closed yourself stay closed. To be asked instead, turn off Settings → More → **Bring back tabs**. **Reopen earlier tabs**, in the same place, has your last ten sessions.
- All spaces share one set of logins. For separate logins, use separate Chrome profiles, each with its own Spaces.

## Turn off Chrome's AI features

An extension can't do this. In Chrome, go to Settings → AI Innovations.

To turn off more of them at once, [`chrome-ai.mobileconfig`](chrome-ai.mobileconfig) is an optional settings profile for the Mac. Open it, then approve it in System Settings → General → Device Management. It blocks Gemini in Chrome, the on-device AI model, AI Mode, Help Me Write, Tab Compare, AI themes and AI history search. Chrome will then say it's "managed by your organisation". Remove the profile in the same place to undo it. It hasn't been tested on every Mac; check `chrome://policy` to see what took effect.

## Known limits

These come from Chrome or macOS:

- Spaces is a window of its own, and Chrome can't keep it on top. So where Chrome's window would cover it, Chrome's edge moves aside.
- The title bars can't be removed or coloured.
- It serves one Chrome window at a time: the one whose toolbar icon you clicked.
- Spaces can't see who a page is signed in as. **Clean up** counts two tabs as duplicates only if their address and title match, and for Google, the account too. It keeps the one used last, and never closes the current tab, one playing sound, or one of Claude's. If a site lets two tabs use different accounts and shows no sign of it in the address or title, use **Undo**.
- Undo brings back a closed tab's address, not its history or anything typed into it.
