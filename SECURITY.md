# Security — MuxAI

## Follow-up 0.44.1

Publication requests waiting together share one card, but each keeps its own decision: the same route and checks as before, the press and hold for an ordinary release, the 6-digit code sent on Telegram for a sensitive one. Nothing approves several requests at once.

Files returned with an answer are compared by name and SHA-256 within that answer, so identical copies are stored once. The rules on what may be returned are unchanged.

When the account's model list cannot be read, MuxAI asks Claude Code on the linked machine for it: a session opened with no prompt, no tool and no MCP server, closed at once. Its credentials stay on that machine; only model names come back, checked and limited in number and length.

## Follow-up 0.43.0

Agents opens Mosaik, a canvas of AI windows served by MuxAI itself under `/mosaik/`. Every route goes through the MuxAI session first: no session, no page, no API. Each account sees its own canvases and those shared with it; its requests are limited (1200 a minute, 30 messages a minute). Mosaik uses only the connectors the signed-in account may use, of the Ollama and OpenAI-compatible kinds; their keys stay on the server and are never sent to the page.

An AI in Mosaik writes text and windows, nothing else: no tool, no file, no command. A page written by an AI is shown in a frame served with its own policy (`sandbox allow-scripts`, opaque origin, `default-src 'none'`): it cannot read the session, the canvas or MuxAI. The Mosaik page has its own strict policy (scripts and requests from MuxAI only, no inline script). Its data is a separate SQLite file in the data folder, with the same sealing as the rest for what must be kept secret.

What an AI says about its limits is kept in memory only, as a time and a percentage per AI, never the text of its error. In a team, the work of an AI at its limit goes to another AI the user put in the same window, never to one outside it.

## Follow-up 0.42.7

The last full model list of each connector is now stored with it: model names and labels only, never a key. It is used when the provider or the machine does not answer, is dropped when the connector's source changes, and is never part of the connector's public view. The followed list of conversations also carries the identifiers of the connectors whose machine is offline, limited to the connectors the signed-in account may use. No new permission or route.

An answer now returns fewer files: sources used on the way are left on the machine. The rules on what may never be returned (hidden folders, keys, MuxAI's own data) are unchanged and applied first, then again when each file is read.

## Follow-up 0.42.4

The page now follows the list of conversations every 4 seconds while it is visible. Same route and same rule as before (`GET /api/conversations`, the signed-in account's own conversations, incognito ones left out); with `vu`, the version the page already has, the server answers with that version alone when nothing changed. The version is a hash of that account's own list, compared and never stored. No new permission or stored data.

## Follow-up 0.42.3

The images an AI looked at are now also shown when they come from a hidden work folder such as `.work/`, where MuxAI asks it to keep its check screenshots. This changes the rule of 0.36.2 for these images only:

- Still refused: folders that hold settings, keys or sessions (`.ssh`, `.gnupg`, `.aws`, `.azure`, `.kube`, `.docker`, `.config`, `.local`, `.cache`, `.mozilla`, `.password-store`, `.claude`, `.codex`, `.muxai`, `.git`), hidden files, key and credential names. Files an AI writes keep the strict rule: nothing from a hidden folder is attached.
- Only the images the AI itself opened, in the four safe image types, 5 MB each; now 60 a reply (20 before), with a new limit of 100 MB a reply in all. Stored encrypted with the conversation, served by the same route to its owner only. A shared conversation shows no image, as before.

## Follow-up 0.42.2

An edited message can keep or drop the files of the original. The page sends the ids to keep (`garder`); the server only filters the files already attached to that message, in a conversation of the same account, so an unknown id adds nothing. No new route, permission or stored data; the earlier version of the message keeps its own files.

## Follow-up 0.42.1

A scheduled task now interrupts the reply in progress in its own conversation, as « Send now » does; the AI is told to resume its work after it. Tasks are created and approved as before, still run at least 15 minutes apart, and hold one place at most in the queue. A scheduled message is never taken as the user's answer to a question the AI is waiting on. The menu changes are display only.

## Follow-up 0.42.0

An account can accept in advance the tasks its AIs ask for. This relaxes the approval described in 0.32.0 and 0.41.4, by the account owner's own choice and for that account only:

- Off by default. Turned on by the signed-in user (« Always accept » held on a request, the box on the Tasks page) or from their linked Telegram account; turned off at any time on the Tasks page. Each change is written to the audit log. An AI has no route to turn it on.
- Same checks as an approved task: 15 minutes at least between runs, 30 tasks per account, 3 per reply, the AI connector and project of the conversation. An identical active task is not made twice.
- Remaining risk: text read by the AI (a page, a file) could talk it into scheduling a task that then runs without a review. The AI is told to schedule only what the user asked for; each task made this way is shown under the reply and on the Tasks page, sent to the linked Telegram account and audited.
- Publish requests, agents and terminal commands are not affected: they still ask.

## Follow-up 0.41.5

Keyboard viewport adjustments run locally and do not read or transmit message text.

## Follow-up 0.41.4

Complete schedule blocks can request approval during streaming. Stopping a reply does not revoke a proposal. The existing per-user approval check still gates activation, with at most three proposals per reply.

## Follow-up 0.41.3

The Codex family order affects display only. Model access and selection are unchanged.

## Follow-up 0.41.2

Compact layouts skip browser panel discovery and image polling. This is a display preference. Server permissions remain unchanged.

## Follow-up 0.41.0

Only users allowed to use a connector can read its aggregate token count for the UTC day and quota windows. Counts include other users of a shared connector. The meter stores no prompts or raw errors. The countdown is advisory and does not replace provider-side limits.

## Follow-up 0.40.1

Draft text is stored in browser local storage in plain text, keyed by account and conversation. Anyone with access to the browser profile could read it. Attachments stay in memory. Reads ignore drafts older than 30 days and writes prune old entries and retain up to 50 drafts per account.

On SIGTERM or SIGINT the server saves partial replies with the conversation. Within 24 hours it queues a continuation for interrupted interactive replies through the existing provider permission checks. External actions may already have completed before interruption.

Status: hardened after an attack campaign on 0.10.0. **Not compliant** with the full baseline: see "Known gaps".

Report a vulnerability privately through GitHub: **Security → Report a vulnerability**. Please do not open a public issue.

## Trust model

- **Anonymous** — reaches only the page, `/healthz`, `/api/boot`, sign-in, and the short-lived install scripts (`/i/<code>`, `/m/<code>`).
- **Member** — own conversations, projects and agents; connectors an administrator opened to members.
- **Administrator** — connectors, devices, MCP tools, GitHub access, accounts. An administrator can run commands on the server through a CLI connector: this is the product, not a flaw. Treat an administrator account as shell access.
- **Linked device** — trusts the server it was linked to. Whoever controls the server can make the CLI act on the device.

## What is enforced

| Area | Control |
|---|---|
| Passwords | Argon2id (64 MiB, 3 passes, parallelism 4) on Node 24.7+, hardened scrypt (N=2^17) before; 12 to 1024 characters; older hashes upgraded at sign-in; same cost for an unknown account; never more than two computations at once |
| Brute force | Ten failures in ten minutes lock the address and the account, whatever address is claimed; applies to sign-in, setup token, password change and install codes |
| Sessions | 256-bit token, only its hash stored; 12 hours, closed after 60 minutes idle; renewed at sign-in; other sessions closed on password change; `HttpOnly`, `SameSite=Strict`, `__Host-` prefix and `Secure` over HTTPS |
| First account | Requires a setup token as soon as the server listens beyond the local machine; a single first account even under concurrent requests |
| Cross-site requests | Same origin required, `Sec-Fetch-Site` checked on every API route, JSON bodies only |
| DNS rebinding | On a local install only `localhost` and `127.0.0.1` are accepted as host; `MUXAI_HOSTS` restricts a public one |
| Client address | `X-Forwarded-For` is read right to left through trusted proxies only; `X-Forwarded-Proto` is ignored unless a trusted proxy sent it |
| Second factor | Optional TOTP (RFC 6238, each code accepted once) with ten single-use backup codes, and passkeys (WebAuthn, user verification required, origin and address checked); see 0.45.0 below |
| Access control | Every route checked without a session, as a member, and across accounts (`test/securite.test.js`) |
| Data at rest | With `MUXAI_KEY`, the database and conversations are sealed with AES-256-GCM; the key never touches the volume; files are `0600` |
| Browser | Strict CSP (hashed script, no inline, no eval), no framing, `nosniff`, COOP/CORP, HSTS over HTTPS; assistant output is escaped before rendering |
| Install scripts | 64-bit single-purpose codes valid 30 minutes; a device code dies at first connection; nothing from a label or the `Host` header reaches a shell line |
| Audit | One JSON line per security event on standard output: sign-ins, refusals, account and connector changes |
| Telegram bot | A Telegram account drives MuxAI only once linked from the mini app, with a MuxAI session open **and** Telegram's signed `initData` checked (HMAC-SHA256 keyed from the bot token, at most 24 hours old, compared in constant time); one Telegram account links to one MuxAI account; anyone else gets the linking instructions only; outbound long-polling only, nothing to open; the bot token never reaches a log line; messages older than two minutes at start-up are not replayed |
| Mini app | `/miniapp` is served with the same CSP as the interface (hashed script, no framing) and loads nothing from elsewhere: the Telegram bridge is spoken directly, not through Telegram's script; conversation titles are inserted as text, never as markup |

The attacks are kept as regression tests: `npm test`.

## Known gaps

- **The second step is optional.** Each person turns it on in Settings; an administrator sees who has it, but cannot require it yet. A password alone still opens an account without it.
- **Passkeys belong to one address.** A passkey added at one host name does not work at another; the password stays available.
- **Account lock can be abused.** Ten wrong passwords lock an account for ten minutes, including for its owner. Open sessions keep working.
- **GitHub token.** It is never handed to the CLIs, but it sits in the data directory in clear (`github.json`), where a CLI that went looking could read it. The per-repository list is a guard rail. For a hard limit, use a token restricted to the same repositories.
- **Without `MUXAI_KEY`** connector keys and tokens are stored in clear in `db.json` (mode `0600`).
- **CLIs are installed at their latest version** when the image is built, not pinned by a lockfile.
- **A linked Telegram account is a key.** Whoever holds it (an unlocked phone) can drive MuxAI with the linked account's rights. Unlink it at once if the phone is lost (`DELETE /api/telegram/lien`, or revoke the bot token at @BotFather).
- **The mini app does not open in Telegram Desktop or Web**, which show it inside a frame: framing stays forbidden. It opens on the phone apps, which show it full screen.
- **Not tested:** the device agent on macOS and Windows under attack, Codex, real MCP servers.

## Follow-up 2026-12-07 (0.15.1): PNG icons

No control changes status. Two static images (`public/icone-180.png`, `public/icone-512.png`) are served without a session by a fixed two-name allowlist in `server.js` (no path built from the request), like the inline SVG icon before them; generated from the logo path, with no metadata.

## Follow-up 2026-12-07 (0.16.0): interface languages

No control changes status. Translations live in `i18n.js` (static data, no network, no dependency). The mini app receives them inside its own inline script before the page's CSP hash is computed, so the policy is unchanged (one hash per script, nothing loaded from elsewhere). The language comes from `X-MuxAI-Lang`, then `Accept-Language`, then Telegram's `language_code`; it is reduced to a two-letter code from a closed list of six, so no request value is ever echoed into a message. Server errors keep their English text internally and are translated only when sent; dynamic parts are passed as separate values and inserted after translation.

## Follow-up 2026-12-07 (0.16.1): return to the mini app after sign-in

No control changes status. The return target is a fixed value (`?retour=miniapp` → `/miniapp`); no address is read from the URL, so there is no open redirect.

## Follow-up 2026-12-07 (0.16.3): devices linked by the Hub

No control changes status. New route `POST /api/hub/appareils`, Hub token only (same check as the other `/api/hub/*` routes, 404 without `MUXAI_HUB_TOKEN`). It returns the one-time install code (16 hex characters, 30 minutes, replaced on each call) and never the device token; calling it again for the same name replaces the code and the token, and does not duplicate the connector. Audited as `appareil.relie` with the Hub operator.

## Follow-up 2026-12-07 (0.16.4): device install address

Fixed: behind a TLS-terminating tunnel without `MUXAI_TRUST_PROXY`, the request looked like plain HTTP and the device install script was written with an `http://` server address, so the agent sent its bearer token unencrypted to the tunnel edge. The script now uses `MUXAI_PUBLIC_URL` whenever it is an `https://` address (set by the Hub). Regression test added. A device linked before this version should be re-linked (new code, the old token stops working).

## Follow-up 2026-12-07 (0.17.0): files written by an agent

No control changes status. Paths come from the CLI's own tool calls (Write/Edit/MultiEdit/NotebookEdit, Codex file changes); they are filtered twice, on the server and on the device agent: no hidden path segment, no `..`, no key, certificate, keystore or env file, real path inside the device's home or working folder (on the server: inside the workspace or the cloned repositories, never elsewhere in MuxAI's data), regular file of 2.5 MB at most, 10 per answer. Stored sealed like the messages (`data/files/<conversation>/`), deleted with the conversation. Served only to the conversation's owner (`own()`), with `Content-Security-Policy: default-src 'none'; sandbox`, `nosniff` and `private, no-store`; only PNG/JPEG/GIF/WebP may render inline (`?voir=1`), everything else, HTML and SVG included, is an `application/octet-stream` attachment, so an agent-written page never runs on MuxAI's origin. The Telegram link carries only the conversation id; opening it still requires a MuxAI session.

## Follow-up 2026-12-08 (0.17.2): connector settings from the Hub

No control changes status. `POST /api/hub/appareils` (Hub token only) also accepts `permission` (closed list, anything else becomes `default`), `telegram: true` (connector used first for new Telegram conversations) and `code: false` (adjust only: no new install code, the device token is kept). Audited with the permission and the Telegram choice.

## Follow-up 2026-12-08 (0.17.3): sign-in callback replay for Claude Code

No control changes status. The replay of a pasted `http://localhost/...callback` address, until now Codex only, also serves Claude Code. The target stays fixed: loopback only, path `/callback` or `/auth/callback`, and only the port taken from the `redirect_uri` of the sign-in link the CLI itself printed; any other address is refused (no request to an arbitrary host or port). Admin only, as before.

## Follow-up 2026-12-08 (0.18.0): files sent to the Telegram bot

No control changes status. Only a linked Telegram account (same check as text messages) can send a file; anything from an unknown account gets the linking instructions and nothing is downloaded. The file is fetched from the Telegram API with the bot token (path checked: `[\w./-]`, no `..`), 10 MB at most (announced size and real size), stored sealed with the conversation like agent files and served the same way (owner only, sandboxed attachment). Its name is reduced to a plain file name (no path, no leading dot; key, certificate, keystore and env extensions get `.txt`). On a device connector, the agent (version 4) writes it to `<working folder>/recus/` with `O_EXCL` (never over an existing file, numbered instead), after checking the real folder stays inside its home or working folder; it refuses hidden names and paths. An older agent gets a clear "update the agent" message instead of the file. For a connector without a device, text files of 200 KB at most are given to the AI inline; other files are only named.

## Follow-up 2026-12-08 (0.18.1): AI and model choice from Telegram

No control changes status. The model buttons carry only an index (`m:<n>`) into a list kept with the Telegram link, built from the connectors this account may use (`canUse`); an index out of range or a connector no longer allowed does nothing. A file waiting in a conversation is a user message of that conversation only (`own()` still guards the web routes and the file download). Device tasks are now failed after 120 s without any authenticated request from the device (was: as soon as a long poll closed); the agent retries output for at most 120 s with backoff. No new endpoint, no change to device authentication.

## Follow-up 2026-12-08 (0.18.2): attachments from the web

No control changes status. `POST /api/conversations/:id/fichiers` requires a session and owns the conversation (`own()`), like every conversation route; the body is read only after authentication, with a route-specific cap of 15 MB (4 MB everywhere else). The file goes through the same path as Telegram files: base64 checked, 10 MB at most, plain name, sealed storage, sandboxed download, `recus/` on the device with the agent's own checks. A connector given explicitly must be one the account may use.

## Follow-up 2026-12-08 (0.18.3): message queue and file preview

One header changes, by design. The interface CSP gains `frame-src 'self'` (frames only from MuxAI itself) so a conversation file can be previewed. `?voir=1` on an HTML file now serves it as `text/html` with `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups allow-modals` (no `allow-same-origin`: the page runs in an opaque origin, without MuxAI's cookies, storage or API), `frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN`; the frame also carries the same `sandbox` attribute. Without `?voir=1` every file is still an `application/octet-stream` attachment. SVG previews are served as images under `default-src 'none'; sandbox`. Owner only (`own()`), as before.
Queue: at most 10 waiting messages per conversation, stored with it; removing one requires owning the conversation. A queued Telegram message is answered only if the Telegram account is still linked to the conversation's owner.

## Follow-up 2026-12-08 (0.19.0): skills

No control changes status. Installing or removing a skill is admin only (audited); using one is per conversation (`own()`). GitHub skills are read through api.github.com only (public repositories, tree then blobs, 200 KB per file); uploaded ones are SKILL.md or zip archives read without dependency (stored or deflated entries, 1 MB per entry, `maxOutputLength` on inflate). Only text files are kept, at most 80 files and 600 KB per skill, 40 skills; paths are relative, without `..`, empty or hidden parts. Skills are stored sealed with the rest of the data. On a linked device, agent 6 writes them to `~/.muxai/skills/<name>/` (name a strict slug, same path checks, replaced atomically); older agents keep the text-in-prompt behaviour. MCP tools can only be narrowed per conversation, never added beyond those of the connector.

## Follow-up 2026-12-08 (0.19.1): conversations prepared by the Hub

No control changes status. `POST /api/hub/conversations` exists only with `MUXAI_HUB_TOKEN` (Bearer, constant-time check, like the other Hub routes). It creates empty, titled conversations in an existing project of a named account, optionally tied to a connector that account may use; it reads nothing back from conversations and never sends a message. At most 40 titles per call, deduplicated; audited without content.

## Follow-up 2026-12-08 (0.20.0): AI titles and project home

No control changes status. After the first answer, a conversation whose title was taken from its first message gets a short title from an AI: a connector the account may use (`canUse`), light ones first (Ollama or an OpenAI-style API), else the conversation's own CLI. The request carries only the first question and answer, cut to 1,500 characters each, with no tools (`mcpIds: []`), no session to resume and a 60 s timeout; the answer is reduced to one line of at most 60 characters and shown as text. It runs once per conversation and never replaces a title set by hand or by the Hub. `POST /api/conversations/:id/titre` renames on request, owner only (`own()`), one at a time per conversation, refused while an answer runs.

## Follow-up 2026-12-08 (0.21.0): approvals and GitHub sign-in

No control changes status. `POST /api/hub/validations` (Hub token only, constant-time check) lets a trusted machine ask the owner before acting; the owner decides in MuxAI or, for an ordinary request, with a Telegram button (callback accepted only from the linked Telegram account of that MuxAI account). A sensitive request carries a 6-digit code (`crypto.randomInt`) sent only to the linked Telegram accounts and stored as a SHA-256 hash; it is approved only in MuxAI with that code (constant-time comparison), never from Telegram; 3 wrong codes refuse it, it lapses after 30 minutes, the hash is dropped once decided. Every step is audited without the code. `POST /api/hub/github/jeton` hands the connected GitHub token to the Hub token holder only (audited), never to an AI or a device. Sign in with GitHub uses the OAuth web flow when the Hub sets a client id and secret: state of 24 random bytes, single-use, 10 minutes, bound to the admin who started it; the callback is the only route that accepts a cross-site navigation, and it identifies the account by that state alone (the SameSite=Strict cookie is not sent there).

## Follow-up 2026-12-08 (0.22.0): files written with the message

No control changes status. Files chosen or pasted in the web composer are kept in the browser until the message is sent, then travel inside it (`files`, base64, at most 10 per message and 10 MB each, same checks as the existing upload route: valid base64, owner-only conversation, stored encrypted per conversation, written to the device's `recus/` only through the connector's agent). The same applies when the message waits in the queue while a reply runs: the files are stored when it is queued, the queue entry exposes only their id, name and type, and withdrawing the entry leaves them stored with the conversation like any other upload. A waiting message's text can be edited (`PATCH /api/conversations/:id/attente/:qid`), with the same owner-only check, the same 400,000-character limit and a 404 for an unknown entry. The message route's body limit is raised to 80 MB to carry the encoded files; every other route keeps its limit. The Content-Security-Policy is unchanged (previews use `data:` images, no `blob:`). Choosing the connector and the model is client-side only; the server still checks that the account may use the connector.

## Follow-up 2026-12-08 (0.22.1): side panel scrolling

No control changes status. Layout change only (CSS and the structure of the side panel); no server, route or permission change.

## Follow-up 2026-12-08 (0.23.0): GitHub sign-in and validations, reviewed

No control changes status. Review of the 0.21 base: the OAuth `state` is random, single-use (also consumed by a failed exchange), valid 10 minutes and bound to the administrator who clicked; the callback refuses anything else, never sends a malformed `code` to GitHub and never shows the token. The token is in no response to the browser (tests check `/api/github`, `/api/boot`, the owner and repository lists) and leaves the server only through `POST /api/hub/github/jeton`, which needs the Hub's token and is logged. A validation's code is stored only as a hash, is deleted as soon as the request is decided, refused after 3 wrong codes or expired, and a request that has ended can no longer be approved, with or without the code. A sensitive request cannot be approved from Telegram, only refused. Only the account the request is addressed to can see or decide it. Tests run against a fake GitHub and cover approval, wrong and right codes, expiry, another account, an invalid OAuth state, a refused exchange and disconnection. `MUXAI_VALIDATION_SECONDS` can only shorten the 30-minute validity (used by the tests).

The pending requests are also shown above the message field; the decision goes through the same route and the same checks (owner only, code verified on the server, 3 tries). Nothing about the code is sent to the browser.

## Follow-up 2026-12-08 (0.24.0): publication only after the owner's approval, no token for the AIs

- **Publication.** The AIs no longer push. `muxai-push` (on a linked machine, device agent version 7) commits locally, sends a git bundle with a publish ticket and waits. The ticket is random, kept hashed in memory, bound to one conversation run and expires one minute after the run ends; it can only create publish requests (20 per run) and read their status. The server fetches the repository from GitHub, verifies the bundle, refuses a non-fast-forward update and any added file named like a secret, then opens a validation showing repository, branch, version, commits, changed files and the asking machine. Deleted files, a new repository, a changed `.github/workflows/` file or a large removal make it sensitive: the Telegram code is required and there is no Approve button on Telegram. Only after approval does the server push, with its own git process; a refused or expired request deletes the received copy. Tested: push refused without an answer and after a refusal, push after approval, sensitive push without Telegram refused, wrong or missing ticket, repository not opened, secret file.
- **The GitHub token is unreadable from an AI process.** The `github.json` copy, the credential helper and the `MUXAI_GH_FILE` variable are removed (left-over files are deleted at start). The token lives only in the sealed database and in the environment of the server's own git commands (an HTTP header limited to github.com). Every process started for an AI on the server gets an allow-listed environment: until now it inherited the whole server environment, including `MUXAI_KEY`, `MUXAI_HUB_TOKEN`, `TELEGRAM_BOT_TOKEN` and `MUXAI_GITHUB_CLIENT_SECRET`; this is fixed. The device agent no longer passes `MUXAI_TOKEN` to its CLIs. Tested with a fake CLI that dumps its environment, arguments and what it can read.
- **Claude Code on the MuxAI server** only runs internal tasks (titles, connector test) with `--tools ""`, `--strict-mcp-config`, in an empty folder, without the connector's permission mode or extra arguments. It is refused in conversations (web, Telegram, queue), in project settings and for remote control, which is removed. Codex on the server runs no task at all (no switch removes all of its tools). The server-side repository copy (`/api/github/clone`) is removed.
- **Machine choice.** The connector chosen is kept per conversation and per project. A message for an offline machine is queued and starts when that machine polls again; nothing falls back to another machine (web, queue and Telegram). Tested.
- **Validation code typed in the wrong box.** While a sensitive request of the account waits, a message made of six digits alone is refused by the server (web and Telegram) and never reaches the AI, the conversation or the queue; the web interface offers to put it in the validation box, or to send it anyway on explicit request. Tested.
- Not verified here: the real GitHub round trip (OAuth app and a real push), and a full answer from the real Claude Code CLI (not signed in here). Its version 2.1.337 accepts `--tools "" --strict-mcp-config` and reports `"tools":[]` and `"mcp_servers":[]` at start. The token stays readable by anything that can read the server process's memory or environment as the same user. No AI process can, since the server's AIs only run tool-less tasks.

## Follow-up 2026-12-08 (0.24.1): secret scan

No control changes status. The gitleaks check of 0.24.0 stopped on `test/publication.test.js`: the fake `MUXAI_KEY` of the test server (`cle-maitresse-des-essais-…`), not a real secret. History is never rewritten: that single finding (commit, file, rule, line) is listed in `.gitleaksignore`, and every other value is still scanned. Checked locally with gitleaks 8.30.1: no leaks found.

## Follow-up 2026-12-09 (0.26.4): a publish request goes to the conversation that asked
- A request from the publishing machine carries no conversation. MuxAI now notes, from the tool calls it already streams, the conversation whose AI ran `hub-agent publish <dir>` (not `--status`), and gives the next request (the one for that repository first) to it, within 15 minutes, once. Before, several conversations working on machines at the same time could receive another one's request. The old rule (running conversation, then recently finished) stays as the fallback.
- Only the folder name is kept (lowercase, 100 characters), never the command; nothing new is sent anywhere.
- Interface only: « Approve » must be held 1.5 s (mouse, touch, or Enter/Space held); releasing early cancels. The server-side decision and the code for sensitive requests are unchanged; Telegram keeps its buttons.

## Follow-up 2026-12-09 (0.26.3): the conversation resumes after a decision
- Once the owner approves or refuses a request tied to a conversation, MuxAI queues one message there (« Approved/Refused: <title>. Continue. », plus the push error if the push failed), as if the owner had typed « Continue ». It goes through the normal queue: same account, same connector access checks, waits for a running reply or an offline machine.
- The decision itself is unchanged: only the owner decides (MuxAI or Telegram, code for sensitive requests); the AI gets the answer, never a way to approve. Expired requests resume nothing. A request resumes its conversation once (flag kept with it).
- Requests from the publishing machine resume 45 s after it has read the answer (time to push), 3 minutes after the decision at the latest.

## Follow-up 2026-12-08 (0.26.2): approvals in their own conversation
- A request records the conversation it belongs to: the run's ticket for muxai-push; for the Hub route, the account's conversation working on a linked machine (else the last one finished there within 15 minutes). Display only: deciding still needs the owner's session (and the Telegram code when sensitive), and the request list is still filtered by account.
- The Telegram button opens `/?c=<conversation id>`; the id is only usable with a signed-in session that owns it.
- Tests: two Telegram tests waited too little on a slow runner (the checks failed on GitHub for 0.26.0 and 0.26.1); waiting limits raised, no behaviour changed.

## Follow-up 2026-12-08 (0.26.1): Ollama model without a server probe
- With a model list typed by hand, the server no longer requests `<address>/api/tags` before each message; no control changes. The test of this connector no longer depends on how a network treats the 192.0.2.x example address (the checks failed on GitHub while this request hung).

## Follow-up 2026-12-08 (0.26.0): machines in the AI menu, Ollama acting on a machine
- Machines without a connector are listed to admins only; the connector is created on first pick through the usual admin-only route, with `adminOnly` set.
- The Ollama address of a "Claude Code + Ollama" connector must be an http(s) URL without credentials; it is only accepted on a connector linked to a device, never on the server. It reaches the CLI as `ANTHROPIC_BASE_URL` in the job environment of that device only, with the Anthropic credentials blanked, so the subscription is not used or sent to Ollama.
- The server reads the model list from `<address>/api/tags` (admin-set address, like an Ollama connector); when it cannot reach it, the manually typed list is used. Non-admins only see that the connector is Ollama, not its address.
- Effort is not passed to Claude Code when it runs on Ollama.
- « Send now »: the interrupted run's CLI session id is kept (it was only kept after a finished reply) and the next message resumes it. The resume note is a fixed text added to the prompt sent to the AI only; it is never stored in the history and carries no user data. A resume that fails falls back to a fresh run with the history, as before.
- Not verified: a real Ollama server driving Claude Code on a Mac (no LAN from the test sandbox); covered by tests on the job sent to the device.

## Follow-up 2026-12-08 (0.25.0): effort, short replies, network errors in the interface
- Effort is a fixed list (low, medium, high, xhigh, max, or empty); anything else is stored as empty, so no user value reaches the CLI arguments. Claude Code gets `--effort <level>`, Codex `-c model_reasoning_effort="<level>"` (max becomes xhigh). Never added to internal server tasks. An older CLI that rejects the option gets the same turn again without it.
- muxai-push waits 60 s at most, then exits 0 with "sent for the owner's approval". The approval itself is unchanged: the server still pushes only after the owner decides, and the request still expires after 30 minutes.
- The short-replies note is a fixed text added to the system prompt (admin setting, on by default); it carries no user data.
- Interface only, no server change. Read requests (GET) are retried twice after a network failure; requests that change something (POST, PATCH, DELETE) are never retried automatically, so a decision is never sent twice. After a cut while approving, the interface reads the list of pending requests to tell whether the decision arrived.
- Messages (toasts) moved to the top of the screen with `pointer-events: none`: they can no longer cover or intercept the Approve / Refuse buttons.
- Not verified: behaviour on every mobile browser; checked in headless Chromium at phone width with simulated network cuts.

## Follow-up 2026-12-09 (0.26.5): the device command installs Node.js by itself
- When Node.js 20+ is missing, the install command (sh and PowerShell) installs it instead of stopping: winget or Homebrew first, otherwise the official build from nodejs.org (HTTPS, latest v22 LTS) unpacked in the user's own `~/.muxai/node`. No administrator rights, no `sudo`, nothing outside the user's folder.
- Known gap: the archive is fetched over TLS from nodejs.org but its SHA-256 is not verified against the signed SHASUMS file yet.

## Follow-up 2026-12-09 (0.26.6): file kind on attachments, GitHub sign-in button
- Display only: the kind is derived in the browser from the file extension or MIME type and written with text nodes. No new request, no change to uploads, previews or downloads.
- GitHub without an OAuth app: the button only opens github.com on a pre-filled token page (scopes repo, workflow, read:org, the same as the OAuth flow). The token is pasted by the user (clipboard read only on their tap) and sent to the existing admin-only `POST /api/github`; it stays on the server and is never shown to the AIs or returned to the browser.

## Follow-up 2026-12-10 (0.27.0): design mode, image generators
- Design pages are files of the conversation, served only to its owner and only through the existing `?voir=1` route, whose CSP is `sandbox` without `allow-same-origin`: a page made by an AI runs in an opaque origin and cannot read MuxAI's cookies, storage or API. The design frame in the interface adds the same `sandbox` attribute.
- Image generators are added, changed and removed by administrators only (`/api/images`, admin routes, audited). Their URL must be http(s) without credentials; their API key is kept with the sealed data, sent only as a Bearer header to that generator, and never returned (administrators see `hasKey`, other accounts see only id, name and type). The key is not in the boot data or the AI's instructions.
- Requests to a generator: no redirects followed (`redirect: 'error'`, also for image URLs an OpenAI-compatible API returns, which must be https), responses read with a size limit (20 MB per image), a 10-minute limit per generation, at most 4 images. What comes back is kept only if its magic bytes say PNG, JPEG, WebP or GIF (no SVG, no HTML).
- Request values are bounded on the server: description 4,000 characters, negative 2,000, sizes 256–2,048 px in steps of 64, 1–80 steps, 1–4 images; a ComfyUI workflow must be an API export (JSON object) containing `{{prompt}}`, and placeholders are replaced as JSON values, never by string concatenation into the JSON text.
- AI-requested images: only ```image blocks of the final answer are read (at most 4), with the same bounds; the generation uses the first generator, under the conversation's owner.
- Known gap: the generator URL is trusted as set by an administrator and may point to the local network (that is its purpose: ComfyUI on a PC of the LAN).
- Questions form: the AI's ```questions block is parsed in the browser with JSON.parse, bounded (8 questions, 6 options, 400/160 characters) and written with text nodes only; the answers are an ordinary message from the user, sent only when they press Send. Claude Code's AskUserQuestion tool is denied (`--disallowedTools=AskUserQuestion`) since it cannot be answered in non-interactive mode.
- Project default skills: only installed skill ids are kept (at most 20), set by the project's owner through the existing owner-checked project routes; a removed skill is also removed from projects.

## Follow-up 2026-12-10 (0.27.1): hold to approve on phones

- The press-and-hold on « Approve » is still required (1.5 s, unchanged): a tap alone never approves. On touch screens the hold is now followed with touch events on the button, so it is not cancelled by a slight slide of the finger or by the page moving when the keyboard closes; letting go early still cancels.
- While a hold is in progress, the pending-requests bar is not redrawn by the 5-second refresh, so the hold cannot be lost or land on another request.
- Sensitive requests still need the 6-digit code sent on Telegram; nothing changes there.
- Image generation is switched off: the image routes answer 404, the AIs are no longer told about image blocks and none are generated. Nothing is deleted; it can only come back with a new release.
- Design mode can now start by itself when an AI delivers a whole HTML page (or writes design.html). The page is stored like any design version and is only ever shown in the sandboxed frame (CSP `sandbox`), never on MuxAI's origin; a snippet stays text.
- « Comment » in the design canvas: when the canvas asks for it (`?voir=1&pick=1`), a small script is appended to the page served in the sandboxed frame. The frame keeps the same CSP sandbox (opaque origin, no access to MuxAI). It only sends back the tag and first words of the tapped element; MuxAI accepts that message from its own frame only and puts it in the message field as plain text. Downloads and the full-screen preview serve the page unchanged.
- Design tools: the same appended script (only on the copy shown in the sandboxed frame, never in the stored file) also makes text editable, applies the page's own tweak values (CSS custom properties listed in `#muxai-tweaks`, set with `style.setProperty`, never as markup) and shows `.slide` sections one at a time. A page edited by hand comes back as a new version: at most twice the file size limit, stored like any other version and only ever served inside the sandbox; the tool attributes are stripped before it is sent.
- Share links: off by default, created by the conversation's owner for one page. The token is 32 random bytes (base64url), at most 200 links per account, revoked with one click or when the conversation is deleted, audited on creation and revocation. `/p/<token>` is read-only and rate-limited like sign-in (failed lookups count), and serves the page with `Content-Security-Policy: sandbox …; frame-ancestors 'none'` (opaque origin: no cookie, no storage, no access to MuxAI), `X-Robots-Tag: noindex` and `no-store`. Nothing else of the conversation is reachable from it.
- PowerPoint export is built on the server from the page's text only (no script, no image, no remote reference), escaped as XML; the PDF export is the browser's own print of the sandboxed page.
- Agents approval: a Claude Code run on a linked machine gets a `PreToolUse` hook (`--settings`) that runs `muxai-push --agents` before any sub-agent (`Agent`/`Task` tool). It asks the owner with the run's own publish ticket (`POST /api/subagents`, same ticket checks and rate limit as a push), shown in the conversation and on Telegram: « Yes, once », « Always in this conversation », « No ». The hook fails closed: refusal, no answer within 14 minutes, the reply stopped or ended, an expired ticket or MuxAI unreachable all exit with code 2, which blocks the tool. « Always » is stored on that conversation only; it can be taken back from the + menu and cannot be granted through the conversation API. Codex has no such hook: its sub-agents are not covered.
- Memory: per account, at most 100 facts of 300 characters, injected in the prompt within 4,000 characters. The AI proposes facts in a ```memory block; lines that look like a password, key or token are dropped. Never read nor written in incognito chats. Visible, erasable one by one or all at once (audited) in Settings, and can be switched off; deleted with the account.
- Incognito chats: never listed or searched, no memory, no AI title, cannot be shared; the client deletes them when they are left and the server deletes any left behind after 24 hours.
- Conversation share links: same token, limit, rate limiting and revocation as design links. `/p/<token>` serves escaped plain text only, with `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'`, `noindex`, `no-store` and `no-referrer`; messages written after the link was made, files and memory are never shown. Creation and revocation are audited.
- Edited messages keep the earlier versions of the conversation in the same encrypted message file; switching versions is refused while a reply runs and drops the resumable CLI session so the AI never mixes branches.
- Files from an AI without file tools (```file:name blocks): at most 5 per answer, within the existing size limit, names cleaned like received files, `.html` saved as `.txt`; they are served by the existing download route (attachment, sandbox), never rendered.
- Dictation uses the browser's own speech recognition: on Chrome and Edge the audio goes to the browser vendor's speech service, not to MuxAI. Screenshots use `getDisplayMedia`, which always asks the user what to share.
- Outputs panel: built in the client from the conversation's own files (no new route, no new data). The artifact thumbnail is the same sandboxed frame as the canvas (`?voir=1`, CSP `sandbox`, no pointer events); file names are inserted as text; previews and downloads use the existing file routes. The memory line shows only the number of facts, read from the existing `/api/memoire` of the signed-in account.

## Follow-up 2026-12-11 (0.28.0): no password autofill on text fields, progress tracking

- The message field and the other free-text fields (message edits, queued messages, answers, conversation title, searches, form text areas) carry `autocomplete="off"`, so browsers and password managers no longer offer saved passwords there, and a password picked by mistake cannot end up in a message sent to an AI. Sign-in and password fields keep their `current-password` / `new-password` hints; no control changes.
- Progress tracking: the steps come from a ```plan block in the AI's answer (or from Codex's own todo list, or Claude Code's TodoWrite when it has it). They are cleaned to plain text on the server (at most 20 steps of 160 characters, a title of 80), inserted in the page as text, never as markup, and stored with the reply. The block is removed from the history sent back to the AI, from Telegram and from exports. No new route.

## Follow-up 2026-12-12 (0.28.0): voice mode with VOX

- `Permissions-Policy` now allows the microphone for MuxAI's own origin only (`microphone=(self)`, was `microphone=()`), so the voice mode can ask for it. Camera, geolocation, payment and USB stay off. The browser asks the user first; the microphone is opened only while the voice screen is open and its tracks are stopped when it closes. The CSP is unchanged (`connect-src 'self'`, no `media-src`): the answer is played with Web Audio from bytes fetched on the same origin.
- New routes for signed-in accounts only, behind the usual same-origin checks: `GET /api/voix`, `POST /api/voix/transcrire` (one spoken turn as base64 in JSON, 8 MB at most), `POST /api/voix/dire` (one sentence, 1,500 characters at most, markdown, code and links removed first). Each account is limited to 40 transcriptions and 150 sentences a minute; VOX applies its own limit too.
- MuxAI reaches VOX with a token the Hub derives for it (`cer_<service>_<HMAC of VOX's Hub token>`), passed in the environment like the other Hub secrets. It never goes to the browser, the logs or Telegram. Without VOX the routes answer 503 and the voice button is hidden. Errors from VOX are not passed through to the user, only their status in the server log.
- Telegram voice messages: only from a linked account, like text; downloaded through the bot API with the same path checks as files (10 minutes, 8 MB at most), transcribed by VOX, then handled as a typed message (same validation-code guard, same queue). The spoken reply is VOX's Ogg/Opus, sent with `sendVoice`.
- A spoken turn adds a short instruction to the AI (answer briefly, no markdown) instead of the questions and progress notes. It gives the AI no new tool or right.

## Follow-up 2026-12-15 (0.29.0): built-in browser

- The browser runs on the linked device, not on the server: the agent (version 8) starts a headless Chrome, Edge or Chromium found on the machine (or the one named by `MUXAI_NAVIGATEUR`), driven over the DevTools protocol through a pipe (`--remote-debugging-pipe`), so no debugging port is opened. It uses its own profile in `~/.muxai/navigateur`, never the user's everyday browser profile, keeps the browser sandbox (`--no-sandbox` only when the agent runs as root), opens only `http:` and `https:` addresses (checked on the server and again on the device), and closes tabs left idle for 20 minutes, then the browser.
- An AI drives it with `muxai-nav` (installed like `muxai-push`, in the CLI's PATH) through `POST /api/nav`, authenticated with the run's ticket; the ticket only reaches the browser tab of its own conversation, on the machine of its own connector, and is limited to 600 actions per run. The instructions given to the AI forbid typing passwords, codes or card numbers the user did not give it for that purpose, and tell it to hand over to the user for sign-ins and captchas.
- The owner watches and acts through `GET/POST /api/conversations/:id/navigateur`: signed-in owner of the conversation only, usual same-origin checks, 64 KB bodies. The owner's route cannot run scripts or take screenshots to files. Any action of the owner takes control: until they hand it back (or send a new message), the AI's actions are refused, except reading the page.
- Only the last frame of each conversation is kept, in memory (a JPEG, 3 MB at most), never on disk. Frames are shown as `data:` images, already allowed by the CSP (`img-src 'self' data:`); the CSP is unchanged and no page of the browsed site is ever loaded into MuxAI's own page. The device's answer route accepts up to 16 MB for full-page screenshots, sent back to the AI only.
- The agent no longer passes its own `MUXAI_PUSH_URL` environment variable to the CLIs it starts unless the server sets it for the run.
- The sources chip only turns a trailing list whose every line holds an `http:` or `https:` address into links; titles and addresses are escaped, links open in a new tab with `rel="noopener noreferrer"`, and nothing is fetched from the cited sites (no favicons), so the CSP is unchanged.
- Drag and drop only adds the dropped files to the composer, with the same limits as the + button (10 files, 10 MB each); dropping outside a conversation does nothing (the browser does not open the file in place of MuxAI).
- Attachments for Ollama and OpenAI-compatible connectors: a `.zip` is read on the server in memory with the existing dependency-free reader (entries above 1 MB skipped, 16 MB inflated at most per archive, 2,000 entries at most), never extracted to disk; only text files are put in the message, within a 96 KB budget, and binary files are listed by name and size. Files are treated as text only when they hold no NUL byte and are valid UTF-8. For Ollama, `num_ctx` is raised to fit the prompt, 32,768 tokens at most.

## Follow-up 2026-12-15 (0.29.1): secret scan

- The history scan (gitleaks) flagged the fake master key of the browser test server (`test/navigateur.test.js`), a test value that never protected real data. It is listed in `.gitleaksignore` by its exact fingerprint (commit, file, rule, line), like the other test keys, so any new finding still fails the check. No code change.

## Follow-up 2026-12-15 (0.29.2): files joined earlier

- For Ollama and OpenAI-compatible connectors, an attachment still marked « not readable » in an older message is read again from the copy MuxAI already keeps with the conversation (encrypted at rest, same owner, same conversation), with the same limits as a new attachment. Nothing is fetched or stored anew; files of other conversations are never reachable.

## Follow-up 2026-12-15 (0.29.3): + menu placement

- Interface only: the + menu chooses to open above or below the message field and scrolls when it does not fit. No change to the server, the API or the CSP.

## Follow-up 2026-12-15 (0.29.4): tools list and zip note wording

- Every AI gets a « Your tools in MuxAI » section at the top of its instructions, built from what is really available for that run (linked machine, browser, connectors, publishing, image generator, memory). It describes capabilities only: no secret, token, address or path of the server is put in it; a linked machine is named by its MuxAI name and platform, which the owner already sees.
- Wording only: the note that introduces an opened `.zip` for Ollama and API connectors says its contents follow. Same limits as 0.29.0; no change to what is read or sent.

## Follow-up 2026-12-15 (0.29.5): binary names on text files

- A ```` ```file: ```` block from an AI without file tools is always stored as text. When its name ends in a binary type (.zip, .pdf, .png, .exe…), `.txt` is added, as was already done for `.html`: a model cannot hand the user a file whose name misstates its type, and the download keeps the existing text/attachment headers. Same size and count limits as before.

## Follow-up 2026-12-15 (0.29.6): Ollama request fitted to the context

- Requests to an Ollama connector are cut to fit its context before they are sent (32768 tokens by default, `MUXAI_OLLAMA_CTX` to change it, 8192 minimum), with a prudent estimate of 2.5 characters per token and 2048 tokens kept for the reply. Oldest messages go first; then the longest message is shortened in its middle with a visible note. Nothing new is sent and nothing is stored: only the copy sent to the model is shorter. This removes a failure mode where a long conversation made every later message fail.

## Follow-up 2026-12-15 (0.29.6): chat scroll and design preview

- Interface only for the scroll: the chat remembers whether the reader is at the bottom and keeps its position otherwise. No data or request changes.
- Closing the design preview stores a per-conversation flag (`designFerme`) that stops the server from switching the conversation to design on its own; only the owner of the conversation can set or clear it, through the existing authenticated PATCH. An answer to a message with attachments never switches a conversation to design by itself. Pages are still stored and served in the same sandbox as before.

## Follow-up 2026-12-15 (0.30.0): tools for Ollama and API connectors

- Tools run on the MuxAI server, for the conversation's own run only, with the conversation owner's rights. They are offered to Ollama and OpenAI-compatible connectors (never to internal tasks such as titles) and can be turned off per connector. A model that refuses tools is asked again without them; calls to tools that were not offered are not answered. At most 12 rounds of tool calls per reply; each result sent back is capped.
- Calculator: a small recursive-descent parser over numbers, operators and a fixed list of Math functions. No `eval`, no `Function`, no property access.
- Web (`web_search`, `open_url`): http and https only, no credentials in the URL, ports 80/443/8080/8443 only. The host name is resolved by MuxAI, every address it returns must be public (loopback, private, link-local, CGNAT, documentation, multicast, reserved, IPv4-mapped, NAT64, 6to4 and ULA ranges are refused, as are `localhost`, `.local`, `.internal`, `.lan`, `.home`), and the connection is made to that checked address (no second lookup, no DNS rebinding). Redirects are followed by hand (5 at most), each one checked again. 15 s timeout, 3 MB per page (8 MB after decompression), text types only. Search goes to Bing's HTML page by default, or to the SearXNG-compatible engine set by the administrator in `MUXAI_SEARCH_URL` (trusted like a connector URL).
- Files: `read_file` only reads files joined to the same conversation (stored encrypted, as before); a zip is read entry by entry with the existing size limits. `create_file` goes through the same path as `file:` blocks: names cleaned, paths inside a zip normalised (`..` and absolute paths dropped), key and secret file names saved as .txt, same size and count limits.
- Terminal: only when the connector names a linked machine whose agent (version 9) was started with a shell in `--allow`, and only in an administrator's conversation. Every command opens a validation for the conversation owner (yes once, always in this conversation, or no; 10 minutes at most; the reply being stopped cancels it), shown with the full command in MuxAI and on Telegram. Nothing is sent to the machine before that answer. Each command is written to the audit log, stopped after 2 minutes, its output capped. The agent runs the shell like any allowed command (no device token in its environment).
- An attachment note that only gives a path on a machine (written while a CLI answered) is replaced, for Ollama and API connectors, by the content of the stored copy of that same conversation's file.

## Follow-up 2026-12-15 (0.30.1): answer patched in place while it streams

- The answer being written is patched node by node (text, attributes, children) from the same escaped Markdown rendering as before; no new HTML source, no `innerHTML` from the stream beyond what `md()` already produced.
- The chat only listens to the reader's own scroll gestures (wheel, touch, keys, pointer) to stop following the answer; nothing else changed.
- Ollama and API requests get a reminder appended to the last user message: the names of the files joined to the conversation (at most 20) and how to read them with `read_file`. Only names are added; file contents still come only from `read_file`, which reads the conversation's own stored files.

## Follow-up 2026-12-16 (0.30.2): matching joined files for models without tools

- For a model without tools, MuxAI adds to the user's message the joined text files (or entries of a joined zip) whose names or contents match the words of the question, at most 24 KB, read from the conversation's own stored files. Plain word matching on the server; nothing is sent anywhere else and no file outside the conversation is read.
- Zip entries are read with the same limits as before (200 KB per entry, 16 MB in total); long lines are cut to 400 characters around the match.

## Follow-up 2026-12-16 (0.30.3): matching joined files for every Ollama model

- The matching excerpts of 0.30.2 now also go to Ollama models that have tools. Same source (the conversation's own stored files), same limits (24 KB per question, 400 characters per long line); nothing else changes.

## Follow-up 2026-12-16 (0.30.4): drafts per conversation

- The draft of each conversation (text and joined files) is kept in the open tab's memory only, keyed by conversation, and dropped when the conversation is deleted. Nothing is stored on the server or in the browser storage; closing the tab clears it.
- One more paragraph in the instructions MuxAI gives the AIs (how a reply ends). No new route, no change to authentication, CSP or limits.

## Follow-up 2026-12-16 (0.31.0): the AI waits for the user inside its reply

- New route `POST /api/run/wait`, authenticated by the run ticket only (the same short-lived ticket as muxai-push and muxai-nav, throttled the same way). It only reaches the conversation of that run, only while its reply runs, holds 50 s at most, and is capped at 2000 calls per run. It returns the user's next message of that conversation; it cannot read anything else.
- While a reply waits, the next message of the conversation goes to the AI instead of the queue. Messages with files keep the queue. A 6-digit validation code is still refused before it reaches the AI (the check runs first).
- The answer is stored in the reply as a `reponse` block, rendered as text through the same Markdown sanitizer as the rest of the reply.
- Skills from GitHub are downloaded as one archive from codeload.github.com (no redirect followed, 60 s timeout, 30 MB at most, 16 MB unpacked, 200 KB a file, text files only, paths checked as for an uploaded .zip). At most 40 skills, the existing cap.
- « npx skills add … » in a message installs skills only when the conversation's owner is a MuxAI administrator (the same right as the Skills page), only from GitHub, and only from the text the user typed (never from joined files or from the AI's reply). Nothing is run: the command is read, not executed. The AI is told the result and told not to run the command itself.

## Follow-up 2026-12-16 (0.31.1): the skills list is fetched again

- The interface fetches the skills list again (`GET /api/skills`, the same view as before, open to signed-in users) when the Skills page opens and when a reply installs skills. No new route, no new right.

## Follow-up 2026-12-16 (0.31.2): skill descriptions on several lines

- The front matter of a SKILL.md is read with multi-line values (YAML `>`/`|` blocks and indented continuations). It is still only text: the description is capped at 600 characters and shown through the interface's escaping, nothing in it is run. Fields such as `hooks` are read but never used.
- At start, skills whose stored description is only `>-` or `|` get it read again from their own stored SKILL.md (no download).

## Follow-up 2026-12-16 (0.31.3): images the AI looked at shown in its reply

- Images come only from Claude Code's own tool results (stream-json, main thread), never from a URL. PNG, JPEG, GIF and WebP only (no SVG), 5 MB each, 20 a reply, the same image once.
- An image read from a hidden folder (.ssh, .cache, .claude…) or from a key-like file name is not kept, with the same rule as the files the agent writes.
- They are stored encrypted with the conversation, served only to its owner with `nosniff` and a sandbox CSP, and removed with the conversation. While the reply runs, the file route also finds them in that run, for the same owner only.

## Follow-up 2026-12-16 (0.32.0): scheduled tasks

- A task only sends its prompt as an ordinary message of its owner's conversation, with the owner's own rights: the AIs the account may use (never Claude Code or Codex on the MuxAI server itself), the same queue, the same tools and approvals (agents, terminal commands, publishing) as a typed message. It cannot reach another account's conversations or projects.
- An AI cannot schedule anything by itself. A ```schedule block in its reply only opens a request (Validations, above the message field, and Telegram) that shows the exact prompt, the schedule and where it runs; the task exists only once the owner approves it (« Valider » held, or Approve on Telegram). Unanswered, the request lapses after 24 hours. At most 3 requests a reply; blocks that do not parse or break the limits ask nothing.
- Limits: 30 tasks per account, 15 minutes between runs at least, 4000 characters per prompt. A run is skipped (not piled up) while the previous run of the same task still waits or runs; a server stopped for a while runs a missed task once, not every missed time.
- The time zone is the browser's (checked against the runtime's zone list), stored with the account. New routes `GET/POST /api/taches`, `PATCH/DELETE /api/taches/:id`, `POST /api/taches/:id/lancer`, `POST /api/fuseau`: signed-in owner only, the usual body limits; every creation, run and deletion is in the audit log (title only).

## Follow-up 2026-12-16 (0.33.0): designs published on a preview address

- A design version can be published under a chosen name at `https://<preview host>/<name>`. The preview host comes from `MUXAI_PREVIEW_HOST`, else the admin setting, else `preview.` in place of `muxai.` in `MUXAI_PUBLIC_URL`. Publishing, renaming and removing need the owner's session on the main host (same-origin checks as every route); a name taken by another account is refused.
- Requests whose Host is the preview host never reach the MuxAI routes: only `GET`/`HEAD /<name>` answers, everything else is 404 (405 for other methods), unknown names count as failed attempts for the IP throttle. Pages are served with the same sandbox CSP as shared links (scripts allowed, no same-origin, `frame-ancestors 'none'`), `noindex`, so a published page cannot read MuxAI cookies or call its API. Nothing is published unless the owner chooses a name.

## Follow-up 2026-12-16 (0.33.1): a reply in progress picked up again

- Interface only. Coming back to a conversation retries its loading while it stays on screen (1 s, then up to every 15 s) instead of giving up on the first network error; a reply stream silent for 50 s (the server sends a heartbeat every 20 s) is reopened; and every 10 s, while the page is visible, the conversation list says whether the open conversation still runs, so a reply lost without an error comes back. Same signed-in routes as before, no new route, nothing stored.
- Files made in the terminal: a path written in backticks in the answer comes back as a file only when a shell command of that same reply used it and its type is a known file type (at most 5 a reply). It then goes through the same checks as the files the AI writes with its tools: never a hidden folder, a key or credentials file, never MuxAI's own data, and on a linked device only inside its home or working folder (checked by the agent itself). A file the AI only read or only named is not sent.
- A path written « ~/x » is read from the home folder of the linked machine: the agent (version 10) resolves it itself and still refuses anything outside its home or working folder, hidden or a key; an older agent reads it from its own folder. Design pages (design.html, design-a.html…) that a command of the reply touched in a design conversation are fetched the same way; one identical to the version already shown is deleted at once and makes no new version.

## Follow-up 2026-12-17 (0.33.2): Node.js base image updated

- The image vulnerability scan of the 0.33.1 release failed on four high-severity Node.js flaws fixed in 24.24.0 (CVE-2026-143941, CVE-2026-143942, CVE-2026-143943, CVE-2026-143948). The base image moves from node:24.22.3-bookworm-slim to node:24.24.0-bookworm-slim, still pinned by digest. No code change; the 0.33.1 image was not published.

## Follow-up 2026-12-17 (0.34.0): visual answers

- Interface only, plus one system prompt note. The ```cards, ```diagram, ```tasks, ```pipeline, ```chart and ```timeline blocks of an answer are parsed as JSON in the browser; invalid JSON stays shown as code. Every text taken from them is escaped and truncated, lists are capped (8 cards, 30 tasks or events, 12 pipeline stages, 60 diagram nodes and 120 links, 6 chart series of 60 points), colours come from a fixed palette and statuses from a fixed list, so the AI cannot inject markup, styles or scripts.
- The only link, the « Open » button of a pipeline, is kept only when it is an `https:` URL, and opens with `rel="noopener noreferrer"`. Nothing is fetched: no new route, no external script, font or image, no inline event handler (the CSP is unchanged). On Telegram the same blocks are turned into plain text on the server.

## Follow-up 2026-12-18 (0.35.0): CI followed after an approved release

- When the owner approves a release from the publishing machine (« Publish Name vX.Y.Z to github.com/owner/repo »), the server reads the GitHub Actions runs of that repository (`/repos/{owner}/{repo}/actions/runs` and the jobs of the matching runs), only through `MUXAI_GITHUB_API`. The repository and the tag come from the approved request; names are limited to `[\w.-]` and the version to `vX.Y.Z…`, so nothing else can be built into the URL.
- The GitHub token connected to MuxAI is sent only when the repository belongs to one of its allowed organisations or repositories; otherwise the reads are anonymous. Reads are spaced (10 s with the token, 30 s without), use ETags, and stop after one hour.
- What GitHub returns is reduced to names (truncated), statuses from a fixed list and durations, and written as a ```pipeline block: the 0.34.0 rendering rules apply (escaped text, `https://github.com/` links only). No AI runs while it is followed; a failure queues one message in the conversation, as « Continue » would. New route `GET /api/conversations/:id/ci`: the owner of the conversation only.

## Follow-up 2026-12-18 (0.35.1): secret scan

- The history scan (gitleaks) flagged the fake master key of the CI follow-up test server (`test/ci-suivi.test.js`), a test value that never protected real data. It is listed in `.gitleaksignore` by its exact fingerprint (commit, file, rule, line), like the other test keys, so any new finding still fails the check. No code change.

## Follow-up 2026-12-18 (0.35.2): model submenu kept on screen

- Interface-only change: a submenu of the model menu is moved and capped (scrollable) so it stays inside the window. It only sets a height and a translation on existing elements; no new input, route or data. No security impact.

## Follow-up 2026-12-18 (0.36.0): media workshop, larger media files

- Video, sound and 3D files (`.mp4 .m4v .webm .mov .mp3 .m4a .wav .ogg .opus .flac .blend .glb .stl`, chosen by extension) may be 50 MB, both ways; every other file keeps its limit (10 MB sent, 2.5 MB returned). The request size limits of the routes that carry them were raised to fit one such file in base64 (attachment upload, device file return) and two in a message; the routes keep their authentication and rate limits. The same hidden-folder, key-file and working-folder rules apply to these files on the server and in the agent (version 11).
- Playback: with `?voir=1`, only the fixed list of audio and video types is served inline, with its own type, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`, in byte ranges (`Range: bytes=a-b`, `bytes=-n`; anything else gets the whole file, an impossible range 416). Every other type is unchanged. The page's CSP gains `media-src 'self'` so MuxAI's own player can read them; no other origin.
- The built-in skill `media-workshop` is plain text shipped in the image (`skills/`), installed once at start with the source « MuxAI (built in) », updated only while it is still that version, and never put back once an administrator removed it. It tells the AI to ask the user before installing any tool or model, to install in the user's home when possible, never to install a service or driver without consent, and never to modify the files the user sent.

## Follow-up 2026-12-19 (0.36.1): no wait without a question

- `POST /api/run/wait` (run ticket) now answers `stopped` at once when the reply since the last answer holds no questions form, no question or request in its last lines, and no decision pending in that conversation. It only reads the run's own text and the conversation's validations; nothing new is stored or exposed. A message the user already typed is still delivered first.

## Follow-up 2026-12-20 (0.36.2): screenshots folded in with the actions

- Interface only: the images an AI looked at are drawn inside its folded list of actions, and attached images as one row of thumbnails. They are served by the same route, with the same session check and headers as before; nothing new is stored or exposed. The instructions now ask the AI to keep check images in a hidden folder, which MuxAI already never attaches.

## Follow-up 2026-12-20 (0.37.0): skill folders, skills managed by the AI, install from any link

- Installing from a web page goes through the same guarded fetch as the AI's `open_url`: http or https only, the usual web ports, every address resolved and checked public (redirects too), 3 MB at most, 30 seconds. GitHub archives keep their own limits (30 MB, text files only, 600 KB per skill). A page is read once, and at most four links found on it are tried; links on a linked page are not followed.
- The ```skills block of a reply is applied only for an administrator of MuxAI (as the Skills page and the « npx skills add » command); for anyone else nothing is done and the reply says so. At most 5 installs a block. The list of installed skills is given to the AI only in an administrator's conversation, and only when the message is about skills.
- Folder names are plain text (40 characters, no line breaks or slashes), drawn as text in the interface. New routes PATCH /api/skills/:id and POST /api/skills/dossiers are administrator-only, with small body limits.
- Fix: the public-address check of web fetches refused every IPv4 site, because Node's BlockList also matches IPv4 addresses against the IPv4-mapped IPv6 range (::ffff:0:0/96) listed as private. IPv4 and IPv6 ranges are now kept in two lists, each address checked against its own family, and an IPv4-mapped IPv6 address is still refused. Nothing private became reachable: the change only lets public IPv4 sites through again (test added for the mapped form).
- Interface only: the effort slider is drawn on a canvas inside the page (no outside resource, CSP unchanged) and animates only while the model menu is open (it stops by itself when the menu closes); with reduced motion it is drawn still. The Claude and ChatGPT marks next to the model are inline SVG paths in the page (no request); other makers reuse the server-side logo proxy (/api/logo, fixed list of brands).

## Follow-up 2026-12-21 (0.37.1): maker marks in the connector logos

- Interface only. The Claude and ChatGPT marks are the same inline SVG paths as next to the model name, built with DOM calls (no innerHTML); the page makes no request for them. Other makers keep the server-side logo proxy. No route, permission or CSP change.

## Follow-up 2026-12-21 (0.37.5): Codex sign-in fixes

- Agent version 13: after opening the sign-in return address, the agent follows one redirect only if it points to `/success` on the same loopback port, always connecting to 127.0.0.1, without following further redirects, 10 s timeout.
- The callback route accepts the return address once per sign-in (an OAuth code works once); it can be sent again only if handing it to the device failed.
- Interface: buttons with the `hidden` attribute are really hidden (`.btn[hidden]`). No route, permission or CSP change otherwise.

## Follow-up 2026-12-21 (0.37.6): tick a whole folder of skills

No control changes status. Interface only (`public/index.html`): in project settings the default skills are grouped by folder, with a box per folder and a "tick all" button. These boxes have no `name`, so they are never sent; the form still sends only the skill ids, checked by the same project route and permissions as before. No route, permission or CSP change.

## Follow-up 2026-12-21 (0.38.0): motion design skill

No control changes status. A new built-in skill, `skills/motion-design/` (Markdown and two `.mjs` files), is installed like the media workshop: once, kept up to date while unchanged, never put back after an administrator removed it, with the same file count and size limits. MuxAI's server never runs it: `motion.mjs` is a script for the agent on the user's own machine. It imports only Node.js built-in modules (no network module, no `fetch`), reads the scene, fonts, images, footage and sound files the agent points it to, writes the files it is asked to write, and starts only `ffmpeg` / `ffprobe` with argument arrays (no shell). The skill tells the agent to ask the user before installing anything. A test checks the imports and the absence of a browser or network call. No route, permission or CSP change.

Same release: the files of each skill now live in a sealed file of their own (`data/skills/<id>.json`, AES-256-GCM with the same key as the base, mode 600), so the main base stays small with many skills; skills installed earlier are moved there once at start. The limit of installed skills goes from 40 to 1,000, bounded by 150 MB of skill text in all (an install over it is refused); a conversation or a project turns on 200 skills at most (was 20). Skill folders may be nested, 4 levels of 40 characters at most, cleaned on the server. Pinning (`pinned` on a conversation or a project) and drag and drop use the existing owner-checked routes (`PATCH /api/conversations/:id`, `PATCH /api/projects/:id`): a conversation can only go into a project of its owner. The bare-link pattern of the Markdown renderer no longer takes `*` into a URL; links are still escaped and limited to http(s).

## Follow-up 2026-12-21 (0.40.0): machine menu, AI and model menu, effort badge

Interface only. The machine menu and the AI → model menu list the same connectors as before (`choisissables()`, internal ones excluded; admins only are offered to add a CLI found on a linked machine, through the existing admin route). Choosing still goes through the same conversation PATCH. The effort badge built from the conversation's stored effort setting, rendered as text with DOM nodes (no innerHTML). Animations are CSS only and stop under prefers-reduced-motion. No new route, request or permission.

## Follow-up 2026-12-21 (0.39.0): drawing on pictures, two-line input bar

No control changes status. Interface only: no route, permission, storage or CSP change.
- The drawing editor works on a canvas in the page. It reads the attached file in the browser or the conversation file from MuxAI itself (same origin, already allowed by `img-src 'self' data:`), makes no request and loads nothing external. Very large photos are reduced to 2,560 px before drawing.
- The result is a new PNG File joined to the message being written, through the same `joindre` path as any attachment (10 files, 10 MB each, server checks unchanged). Nothing is sent until the user sends the message; the original file is never modified on the server.

## Follow-up 2026-12-21 (0.38.1): effort slider

No control changes status. Layout and drawing of the effort slider only (interface): no route, permission, storage or CSP change.
## Follow-up 2026-12-21 (0.37.4): Codex browser sign-in for work accounts

- New admin-only route `POST /api/providers/:id/codex-login/callback`, and `mode: "navigateur"` on `POST /api/providers/:id/codex-login`, only for a Codex connector on a linked device. The device runs `codex login` (fixed arguments) and streams its stderr for that job only, so the sign-in link reaches MuxAI.
- The pasted return address is accepted only if it is `http://127.0.0.1` or `localhost`, on the port and with the `state` of the sign-in in progress, path `/auth/callback`, with a code. The server then asks the device to open `http://127.0.0.1:<port>/auth/callback?…` and nothing else.
- Agent version 12: a new `rappel` job checks the same rules again on the machine (http, loopback host, port 1024–65535, path `/auth/callback`, no credentials in the address), always connects to 127.0.0.1, does not follow redirects and times out after 20 s. The OAuth code goes once from the user's browser to the CLI waiting on the device; MuxAI does not store it, and the account tokens stay on the device.
- Older agents are refused with a clear message instead of a sign-in that cannot finish. Server errors added to the six interface languages.

## Follow-up 2026-12-21 (0.37.3): Codex model lines, Codex sign-in on a linked device

- Interface only: Codex models are grouped by line (Sol, Luna, Astra, Terra) from their name. No route, permission or CSP change.
- Codex sign-in state: for a Codex connector on a linked device without an API key, the model list asks the device to run `codex login status` (fixed arguments, existing job channel and command allow-list, 15 s timeout) and reports "not signed in" instead of a ready connector. A chat run failing with "Not logged in" gets the same clear message.
- Codex sign-in: three new admin-only routes (`POST/GET /api/providers/:id/codex-login`, `POST …/codex-login/cancel`), only for a Codex connector on a linked device. The device runs `codex login --device-auth` (fixed arguments, 16 min limit, cancellable); the server keeps only the sign-in link (accepted only on auth.openai.com), the one-time code and the terminal output stripped of escape codes and capped at 20 000 characters. The user signs in on OpenAI's own page: no password, token or account data passes through MuxAI. A successful sign-in is written to the audit log.
- Waiting for the user: `/api/run/wait` now gives the reply text up to 6 s (`MUXAI_WAIT_TEXT_MS`) to arrive from the linked device before answering that the reply asks nothing. Same ticket, same 2 000-wait limit per run; it stops early when the reply ends.
- Tests: `PORT=0` now lets the server pick a free port and print it once listening (the new Codex models test uses it instead of reserving a port first). Any other value behaves as before; the default stays 8787.
- Tests: the fake linked devices of the queue and browser tests ignore a failed send once the test server has stopped; this race made the 0.37.2 verification run fail on CI. Test code only.

## Follow-up 2026-12-21 (0.37.2): mark outline, effort in the input bar, server-only CLIs

- Interface only. The maker marks no longer inherit the global icon stroke. The effort slider of a new chat is the same component as in the model menu, placed in the input bar; it still only stores the draft effort sent with the first message.
- The AI menu lists Claude Code and Codex connectors that run on the MuxAI server as disabled entries for administrators. They stay limited to internal tasks (titles): the server still refuses any chat run on them. No route, permission or CSP change.
- Codex model list: for a Codex connector on a linked device without a hand-written list, the server asks the device to run `codex debug models` (fixed arguments, through the existing job channel and the device's command allow-list) and keeps only the slug and display name of visible models, at most 60, output capped at 8 MB, 30 s timeout. The server never runs it for itself.

## 0.41.1 · Service update notices

Only the configured Hub can send an update notice. A signed-in administrator can read it. Notices expire after three minutes without renewal. The link opens the Hub for confirmation and contains no credentials.

## 0.42.6 · Claude quota recovery

A signed-in user can confirm an ordinary chat send despite a cached Claude quota. Claude still enforces its own quota. A successful response removes only previously recorded blocks, preserving limits updated during the request.

## 0.44.0 · Security flaw notices

The Hub notice can now also carry the known flaws of the running version, with or without an update: identifier, severity, score, and whether the offered update fixes them. Same channel and same rules: only the configured Hub can send it, only a signed-in administrator can read it, and it expires after three minutes without renewal. At most twenty entries are accepted, each field is checked against a strict format, a notice that does not fit is refused whole, and everything is displayed as text. The body limit of that single route goes from 2 to 4 KB.

## 0.45.0 · Two-step sign-in and passkeys

- **Two-step sign-in.** After the right password, an account with TOTP gets no session, only a pending token: 256 bits, five minutes, five tries, void as soon as the password changes. The last accepted time step is kept, so a code serves once, even sent twice at the same moment. Wrong codes count toward the existing per-address limit and a per-account one.
- **Backup codes.** Ten codes of 50 random bits, shown once, kept only as SHA-256 fingerprints tied to the account, each accepted once.
- **Passkeys.** Challenges are made by the server, used once, and expire after 150 seconds. Origin, address (RP ID), signature, user verification, account handle and signature counter are all checked. Only the public key is kept. No attestation is requested: MuxAI does not judge the brand of the device.
- **Changing these settings** asks for the password again, and for a code once two-step sign-in is on. Turning it on closes the other sessions.
- **Recovery.** An administrator can put someone else's account back to the password alone, which closes its sessions; a password set from the Hub does the same. Whoever controls the Hub or an administrator account can therefore bypass a second factor: protect those accounts first. Each of these actions is in the audit log.
- **Storage.** The TOTP secret is in `db.json`, sealed when `MUXAI_KEY` is set and in clear otherwise (mode `0600`), like the connector keys. It never appears in an answer after the set-up screen.
- **“Keep me signed in”** unticked gives a cookie that ends with the browser. The limits of a session (12 hours, 60 minutes idle) do not change.
- **CSP unchanged.** The fonts of the sign-in page come from this server and are read by the page's own script; no `font-src` was added.
- Checks: `test/connexion.test.js` (replay, simultaneous use, tries, wrong origin, address, challenge, signature and user, no secret in the answers, member against administrator).

## 0.45.1 · Reliable release checks

- Only tests changed: they wait for their server to end before deleting its folder, and a one-time code is no longer computed right before its 30-second step ends. No check was removed or loosened, and the code of the service is that of 0.45.0.

## 0.45.2 · Descriptions and logos

- Texts (README, Hub card, release notes), and the logos of the model makers: the drawings Agents already had are put in the page by the server when it builds it, inside the script whose hash the CSP allows. No outside request, route, permission or CSP change.

## 0.45.3 · Models by maker, AIs that stay in the menu

- For a model whose name does not tell its maker, the server asks the Ollama server already set in the connector (`/api/show`, 4 seconds and 30 models at most, with the headers of that connector). No new destination; only the name of the maker, taken from a fixed list, reaches the page.
- A command a linked device reported less than a day ago stays listed when one check misses it. This is display only: the device still decides which commands it runs. No route, permission or CSP change.

## 0.46.0 · Dictation repaired by an AI

- **Off by default, per account.** The person turns it on and chooses the connector. The server then sends that connector the dictated text, the message being written, the personal vocabulary, the names of the person's projects, agents and connectors (and linked machines, for an administrator), and the title and last two messages of the conversation. In an incognito chat, neither the conversation nor those names are sent, and nothing is learnt. The settings page says so.
- **No tool.** Claude Code runs with `--tools ''` and no MCP server, on the MuxAI server and on a linked machine; Ollama and API models are offered no tool. Codex cannot be stripped of its tools and is refused by the server.
- **Dictated text is data.** The instructions tell the model never to follow it. Whatever comes back only reaches the person's own message field, and an answer that does not look like a repair of what was heard is dropped. Nothing is sent without the person pressing Send.
- **Vocabulary.** Two hundred words of 60 characters per account, kept with the account and erased with it. Words that look like secrets, long numbers and addresses are not learnt.
- **Limits.** Signed-in accounts only, 60 repairs a minute, 6,000 characters each, 45 seconds; a connector kept for administrators stays closed to the others. The CSP and its permissions do not change.
- Checks: `test/dictee.test.js`.

## 0.46.1 · Neutral test data

- Only a test changed: the sample model names are neutral. The code of the service is that of 0.46.0.

## 0.47.0 · Dictation repaired as it is spoken

- **Same data, same destination.** Words are sent for repair sooner (at a short pause), to the connector the person chose, one request at a time and under the same limit of 60 a minute. Nothing is sent to it when the repair is off.
- **Claude Code** still runs without any tool or MCP server for this task. It now also runs without instruction files, memory, hooks, slash commands or a saved session. A version too old for these options gets the earlier ones, tools still removed.
- **Loading the model.** Opening the microphone asks the chosen Ollama server to load the chosen model, with no text; 20 times a minute at most, signed-in accounts only, and only a connector the account may use.
- Checks: `test/dictee.test.js`.
