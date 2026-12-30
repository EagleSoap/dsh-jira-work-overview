# dsh-jira-work-overview

Show **your** Jira work items — with their real workflow status — inside [DeepSeek Harness](https://github.com/deepseek-ai) (DSH): agent tools, a `/jira` slash command, and a left-sidebar panel with a live unread badge.

[![test](https://github.com/EagleSoap/dsh-jira-work-overview/actions/workflows/test.yml/badge.svg)](https://github.com/EagleSoap/dsh-jira-work-overview/actions/workflows/test.yml) [![release-check](https://github.com/EagleSoap/dsh-jira-work-overview/actions/workflows/release-check.yml/badge.svg)](https://github.com/EagleSoap/dsh-jira-work-overview/actions/workflows/release-check.yml)

> 中文说明见 [README.zh.md](README.zh.md) · Changelog: [CHANGELOG.md](CHANGELOG.md) · License: [MIT](LICENSE)

<p align="center">
  <img src="docs/images/panel.png" width="1040" alt="The Jira panel inside DSH: rows grouped by sprint, status chips, High/Highest highlights, project tabs and a status filter">
</p>

## What it does

- **Panel** — one row per issue, grouped by sprint (collapsible), with project tabs, a single-select **status filter**, an accurate total, a virtualized list, and each row's place in Jira's hierarchy (`↳ epic APP-123` / `↳ parent`). Rows are coloured by **Jira's own priority order** (`GET /rest/api/3/priority`, falling back to the names `Highest` / `High`).
- **Change status in place** — a row's status chip opens the issue's workflow transitions; only that row and the counts update, the list is not re-fetched.
- **Search all of Jira** — the header magnifier runs Jira's own `text ~ "…"` over summary / description / comments and reuses the same grouping, tabs, filter and total; an issue key or a pasted `/browse/APP-123` link jumps straight to that issue.
- **`☰ Plan`** — creates a plan-mode conversation for the issue and asks for **only the list of changes it intends to make**; nothing runs before you agree. One issue maps to one session, `×` archives it.
- **Live watch** — the host polls "assigned to me and not done"; new assignments and status changes raise a desktop notification, an unread badge and a "what changed" banner. A change **you** made stays silent.
- **Agent tools** — `jira_my_work`, `jira_issue`, `jira_transition` (preview unless `apply: true`).
- **Configurable and bilingual** — fetch size, watch switch and interval, notifications, UI language (zh / en, follows the DSH setting), and one-click access to `cordis.patch.yml`. No build step.

## Requirements

DSH **0.3.0-rc.1 or newer, up to 0.4.x** (Desktop or `dsh web`), with the plugin manager (`plugin_manager`) available. The plugin declares `engines.dsh: >=0.3.0-rc.1 <0.5.0` (lower bound keeps the prerelease suffix: `^0.3.0` would reject `0.3.0-rc.1`), so an older DSH refuses to load it instead of half-working, and the next DSH minor has to be checked on purpose before the range widens. A Jira Cloud or Server site, your login email, and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens) for your own account.

## Install

```bash
plugin_manager install_bundle(target="dsh-jira-work-overview")                   # npm registry
plugin_manager install_bundle(target="github:EagleSoap/dsh-jira-work-overview")  # GitHub
plugin_manager install_bundle(target="/absolute/path/to/a/checkout")             # local checkout
```

Or open the left icon rail → **Plugins** → paste the same spec. Installing adds the bundle to your profile and inserts the plugin row from `cordis.patch.yml`; **refresh the page** (Cmd/Ctrl+R) and the entry appears above Settings.

<img src="docs/images/sidebar-entry.png" width="248" alt="The 'My Jira work items' entry above Settings in the left sidebar, with an unread badge">

## First run

<img src="docs/images/panel-connect.png" width="1040" alt="First run: the panel body is a Connect Jira form with site URL, email, API token and Save and connect">

With nothing configured the panel body **is** a *Connect Jira* form — site URL, email, API token — sitting where the failure hint used to be. **Save and connect** verifies the email + token pair against `/rest/api/3/myself` before storing it; the token goes to the **DSH credential store** (key `JIRA_API_TOKEN`), never into the repo, the logs or the UI (the panel only ever shows a masked form such as `ATAT…0000`). Fields that are already saved can stay empty.

Everything else lives in **Configure** in the panel header. Prefer files? Add an override row to your profile's `cordis.patch.yml`:

```yaml
- id: jira-work-overview
  config:
    baseUrl: https://your-site.atlassian.net
    email: you@example.com
    projectKey: YOURKEY   # optional
    boardId: 42           # optional, for the active sprint
```

## Configuration

| Key | Default | Meaning |
| --- | --- | --- |
| `baseUrl` | `''` | Jira site root, e.g. `https://your-site.atlassian.net` (**required**) |
| `email` ✏️ | `''` | login email used for Basic auth |
| `apiToken` | `''` | fallback only — prefer the DSH credential store |
| `credentialKey` | `JIRA_API_TOKEN` | credential-store key that holds the token |
| `projectKey` | `''` | optional project label |
| `boardId` | — | agile board id, used to read the active sprint |
| `maxResults` ✏️ | `0` | fetch cap: `0` = unlimited, otherwise 10–5000 (safety net: 5000 items / 50 pages / one `timeoutMs` budget) |
| `timeoutMs` | `30000` | HTTP timeout, and the total budget for one paged fetch |
| `watchEnabled` ✏️ | `true` | background watch on/off |
| `watchIntervalMs` ✏️ | `60000` | watch interval (≥ 15000) |
| `notify` ✏️ | `true` | desktop notifications on changes |
| `language` ✏️ | `auto` | UI/tool language: `auto` / `zh` / `en` |
| `preferredEditor` ✏️ | `''` | last editor used for "open `cordis.patch.yml`" |

✏️ = editable from the panel: it is written into the **active profile's `cordis.patch.yml`** through the host `settings` service and applies immediately, no restart.

## Using it

**Panel.** Project tabs list every Jira project you can browse (including projects with no work items assigned to you) and filter by issue-key prefix; **Esc** closes the top-most layer (status menu → configure dialog → panel). The first page paints first (one round trip, no counts) and the full load replaces it in the background. The header total is the fetched row count once paging finishes; only a truncated fetch (`--limit=`, the 5000-item net, `timeoutMs`) asks Jira's `approximate-count`.

<img src="docs/images/panel-watch.png" width="1040" alt="The live-change banner and a row with its status dropdown open">

**Plan.** `☰ Plan` lands in the workspace the project is linked to, otherwise in DSH's default Workspace; the first message carries the issue key, title, status and link, and stops with "the Jira issue is unclear" instead of guessing when the card is too thin. To file plans under a project workspace, link it once: right-click the workspace row in the left sidebar → *Link Jira project…*, then open the panel and click a **dashed** project tab. Rows planned before linking keep their old conversation — archive it with `×`, then click *Plan* again.

<img src="docs/images/plan-flow.png" width="1040" alt="Four steps: link the workspace, click a dashed project tab, click Plan, the chip turns blue">

<img src="docs/images/panel-plan.png" width="1040" alt="Rows with the Plan chip: the two planned rows are outlined and bound to a conversation">

**Slash command.** It renders in the command surface, so it costs no model tokens:

```bash
/jira                         # my open items, as text
/jira --json                  # same, as JSON (what the panel calls)
/jira --limit=200             # cap this call (0 = unlimited)
/jira --status="IN QA"        # server-side status filter
/jira --search="login error"  # full-text search across all of Jira (or an issue key)
/jira APP-4051                # one issue in full
/jira project = APP AND duedate is not EMPTY
```

**Agent tools.** `jira_my_work` (my issues: `scope` = `open` / `sprint` / `all` or your own `jql`, plus `status` / `limit`; when the result is truncated the header carries the accurate total), `jira_issue` (one issue in full, description as plain text, optional comments / `worklog` / `changelog`), `jira_transition` (list an issue's transitions, or apply one with `apply: true`; `fields` supplies workflow-required fields such as Resolution).

<img src="docs/images/panel-search.png" width="1040" alt="A search inside the panel: the header field is open, hits are grouped by sprint with their epic line and the same filters">

## Platform notes

Notifications use `osascript` on macOS, a PowerShell Toast on Windows and `notify-send` elsewhere; opening `cordis.patch.yml`, the editor picker and the file-manager reveal follow the same per-platform dispatch. Windows and Linux are implemented and covered by the offline suites, but development happens on macOS — if something misbehaves there, open an issue with the panel's error text. Behind a corporate proxy, DSH needs the proxy env vars it was started with (`NODE_USE_ENV_PROXY=1`).

## Troubleshooting

| Symptom | Meaning |
| --- | --- |
| No sidebar entry, though `plugin_manager` says `active` | a build before **0.13.2** never loaded its browser half — reinstall and refresh |
| Configure dialog: `Reading the token state failed: HTTP 404` | a build before **0.15.1** never registered the `/api` routes — upgrade |
| Panel body is a *Connect Jira* form | nothing is configured yet: fill site / email / token, press **Save and connect** |
| `Jira rejected this email / token pair` | 401/403 from Jira: regenerate the token |
| `Cannot reach https://… (…): ECONNRESET` / `HTTP 000` | the machine cannot reach Jira right now (VPN / proxy / network) |
| "live watch unavailable" | the shell exposes no fetch transport; the panel and badge degrade, the tools still work |
| "No matching work items" with no error row | the query simply returned nothing — widen the filter or the project tab |

Upgrading means reinstalling the same spec and refreshing the page; your profile patch and the stored token are untouched. Per-version notes, the fixed-issue list and the full history live in [CHANGELOG.md](CHANGELOG.md) — the first public release was **0.13.4**, and npm has every version since **0.14.0**.

## Security and privacy

- The API token lives in the **DSH credential store**; the plugin only returns a masked form and its source, never the value.
- The plugin reads **only issues assigned to you** (`assignee = currentUser()`) and writes **only** the workflow transition you click, plus your own settings.
- Your site and email are personal configuration: they belong in your profile, not in this repository.

## Development

```
├── index.js            host half: tools, /jira command, fetch routes, watch loop, Jira client
├── client.js           web half: sidebar entry, panel, configure dialog (plain React via __ModuleLoader__)
├── cordis.patch.yml    the plugin row this bundle inserts (neutral defaults only)
├── locale/{zh,en}.json plugin-list title / description
├── docs/images/        README screenshots, rendered by test/dsh-jira-shot.mjs
└── test/               offline + real-Jira suites
```

```bash
BIN="/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness"
ELECTRON_RUN_AS_NODE=1 "$BIN" test/run-offline.mjs        # every offline suite
ELECTRON_RUN_AS_NODE=1 "$BIN" test/dsh-jira-visual.mjs    # rendering, virtualization, filters
ELECTRON_RUN_AS_NODE=1 "$BIN" test/dsh-jira-shot.mjs      # regenerate docs/images (headless Chrome, fake data)
```

The screenshots are generated too: real `client.js` components, real plugin CSS, a fixed set of **made-up** issues, shot offline — no real site, account or issue ever appears. Real-Jira suites read a token from `DSH_JIRA_ENV_FILE` and **skip** when the site is unreachable instead of reporting a false regression.

## License

[MIT](LICENSE) © 2026 Zhaohong Fei
