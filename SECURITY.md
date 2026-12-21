# Security

Spaces can see the titles and addresses of your tabs. It is built so that it can't send them anywhere.

**What it promises:**

- Four permissions only: `tabs`, `tabGroups`, `storage` and `favicon`. No access to page contents.
- No network requests of its own. The page policy blocks every connection, and there is no analytics.
- No outside code: no packages and no build step. The files in `extension/` are exactly what runs.
- Page titles are only ever shown as text, never run as code.
- Tabs are opened only for what you click, reopen or undo, or once per site if you choose to load site icons.
- Only `http` and `https` addresses are opened, including from imported or restored files.
- Off in incognito windows.

`npm test` checks these rules against every file, so a change that breaks one fails the tests.

## Reporting a problem

Please don't open a public issue for a security problem. Use GitHub's **Report a vulnerability** button on the Security tab of this repository, which sends a private report. Say what someone could do and how, and we'll reply as soon as we can.
