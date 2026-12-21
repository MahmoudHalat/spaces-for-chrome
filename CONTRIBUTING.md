# Contributing

Thanks for helping. A few things keep Spaces safe and easy to trust:

- **No dependencies and no build step.** Plain JavaScript modules only, so anyone can read exactly what runs.
- **No new permissions** without a discussion first, and no network requests at all.
- **Only `extension/lib/browser.js` opens, closes, moves or groups tabs.** The tests check this.
- **Tests come with every change.** `npm test` runs in seconds. `npm run test:chrome` drives a real, invisible Chrome with temporary profiles and never touches your own.
- Keep text in the interface short and plain.

Open an issue before starting anything large, so we can agree on the approach first.
