# Security

Spaces can see the titles and addresses of your tabs. It never sends them anywhere.

**What it promises:**

- Four permissions only: `tabs`, `tabGroups`, `storage` and `favicon`. No access to page contents.
- No network requests of its own. The page policy blocks network requests from its pages, and there is no analytics.
- No outside code: no packages and no build step. The files in `extension/` are exactly what runs.
- Page titles are only ever shown as text, never run as code.
- Web addresses are opened only for what you click, reopen or undo; for the tabs you had open when Chrome last closed, unless you turn that off; or once per site if you choose to load site icons.
- Only `http` and `https` addresses are opened, including from imported or restored files.
- Off in incognito windows.

**What it keeps, on this Mac only:** your spaces and pinned links; the titles and addresses of the tabs open in your last ten sessions, and the page you were last on, to bring them back after Chrome quits or crashes; where each pin's tab last was; and one address per pinned site, to show its icon. Clearing Chrome's history doesn't clear these. Removing the extension does.

`npm test` looks for the usual ways to break these rules in every file. It's a safety net, not a proof, so changes are read too.

## Reporting a problem

Please don't open a public issue for a security problem. Use GitHub's **Report a vulnerability** button on the Security tab of this repository, which sends a private report. Say what someone could do and how, and we'll reply as soon as we can.
