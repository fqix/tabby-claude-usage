# tabby-claude-usage

A [Tabby](https://github.com/Eugeny/tabby) plugin that shows your **Claude** (Claude Code / claude.ai plan) , **Codex** (ChatGPT plan) and **Antigravity** (`agy` CLI) usage limits in a status bar at the bottom of the window. Approach borrowed from [CodexBar](https://github.com/steipete/CodexBar)'s Claude and Codex providers.

The status bar shows one provider at a time: click its label (e.g. `✳ Claude ▾`) to pick another provider, click anywhere else for details. The details include a chart of the current 5h session (from the samples taken at each refresh) with the projected pace until the reset, and the banked limit resets you can redeem (`available`, plus how many are `usable now` when that differs; for Claude also when the first one expires). The plugin only shows them: redeem a reset in Claude or Codex itself.

When the current pace hits the 5h limit before its reset, the bar shows the time left next to it, e.g. `⚡1h20m`. This starts once the session is 30 minutes in and 20% used.

## Install

In Tabby: Settings → Plugins → search for `claude-usage` → Install, then restart Tabby.

## How it works

### Claude

- Reads Claude Code's OAuth login (read-only): `~/.claude/.credentials.json` (Linux / Windows, or `$CLAUDE_CONFIG_DIR`), and on macOS the Keychain item `Claude Code-credentials`.
- Calls `GET https://api.anthropic.com/api/oauth/usage?cedar_ember=1` (`anthropic-beta: oauth-2025-04-20`). `cedar_ember=1` asks for the banked limit resets; the server reports them only to Claude Code, so the request carries Claude Code's `User-Agent` (`claude-cli/<version> (external, cli)`).
- If the token has expired, runs `claude -p /status` (throttled to once per 5 min) so the CLI renews its own token. No model request is sent.
- Override the token with the `CLAUDE_USAGE_OAUTH_TOKEN` env var if needed (first account only).

### Multiple Claude accounts

If you run more than one Claude Code login, each with its own config folder (`CLAUDE_CONFIG_DIR=~/.claude-work claude`), list them in Settings → AI Usage → **Claude accounts**, or press **Detect accounts** to add every logged-in `~/.claude` and `~/.claude-*` folder. Each account shows up in the provider switcher with its own history, celebrations and webhook events.

For a folder other than `~/.claude`, Claude Code keeps the login in `<folder>/.credentials.json` or, on macOS, in the Keychain item `Claude Code-credentials-<first 8 hex chars of sha256($CLAUDE_CONFIG_DIR)>`. The hash is of the value exactly as you set it, so enter the folder the way you write it in `CLAUDE_CONFIG_DIR` (`~` is expanded; a trailing slash counts). `~/.claude` stands for the default login, used without `CLAUDE_CONFIG_DIR`. An expired token is renewed by running `claude -p /status` with that account's `CLAUDE_CONFIG_DIR`. Detection only checks that a login exists; it does not read it.

### Codex

- Reads the ChatGPT login from `$CODEX_HOME/auth.json` (default `~/.codex/auth.json`, read-only), written by the Codex CLI / app.
- Calls `GET https://chatgpt.com/backend-api/wham/usage` (honors `chatgpt_base_url` in `~/.codex/config.toml`).
- Shows the 5h and weekly windows, model-specific limits (e.g. Codex Spark) and the credits balance.
- Skipped automatically when there is no ChatGPT login. An expired login is not refreshed by the plugin; run `codex` to renew it.

### Antigravity

- Runs the Antigravity CLI's `agy usage --json` (`~/.gemini/bin/agy`, else `agy` on the login shell's `PATH`); the CLI uses its own login. No model request is sent.
- The Gemini models group gives the session (5h) and weekly limits; the other groups (e.g. Claude and GPT models) show as model-specific limits.
- Skipped automatically when the CLI is not installed. If `agy usage` fails, run `agy` to log in.

## Settings

Settings → **AI Usage** (stored under `claudeUsage` in Tabby's `config.yaml`):

| Key | Default | |
| --- | --- | --- |
| `enabled` | `true` | Show the status bar |
| `showClaude` / `showCodex` / `showAgy` | `true` | Enable each provider |
| `claudeAccounts` | `[]` | Claude logins as `{ label, configDir }`; empty uses the default login |
| `barProvider` | `claude` | Provider shown in the bar (`claude` / `claude:<account>` / `codex` / `agy`); picked from the label in the bar |
| `align` | `right` | `left` / `right` |
| `refreshInterval` | `5` | Minutes between refreshes |
| `warnThreshold` / `criticalThreshold` | `70` / `90` | Yellow / red at this % |
| `celebrateResets` | `true` | A full-window celebration, with the provider's name and color, when a usage limit resets (preview in Settings → AI Usage) |
| `celebrateEffect` | `fireworks` | `fireworks` / `confetti` / `balloons` / `emoji` (emoji rain) / `ripple` (water ripples bending the window) / `marquee` (lights around the window's edge) / `random` |
| `celebrateMinPercent` | `50` | A reset counts (celebration and webhooks) only when usage had reached this % |
| `webhookEnabled` | `false` | Send webhooks for the events below |
| `webhookUrl` | `''` | Webhook URL (stored in plain text) |
| `webhookTemplate` | generic JSON (below) | JSON request body POSTed for each event |
| `webhookRules` | session reset, weekly reset, any limit ≥ 90% | Events that send a webhook (see below) |
| `showBrand`, `showSession`, `showWeekly`, `showModelWeekly`, `showExtraUsage`, `showMeters`, `showResetTime`, `showLastUpdated` | `true` | Toggle individual items |
| `lastUpdatedMode` | `ago` | Last refresh item: time since the last refresh (`ago`) or a countdown to the next (`countdown`); click it in the bar to switch |
| `showSessionChart` | `true` | Chart of the current 5h session in the details popover |
| `useCustomFormat` | `false` | Use `format` instead of the item toggles |
| `format` | `''` | Custom template; replaces the item toggles when `useCustomFormat` is on |

Format placeholders: `{session}` `{session_reset}` `{weekly}` `{weekly_reset}` `{model}` `{model_name}` `{model_reset}` `{extra}` `{plan}` (Claude; also as `{claude_…}`), the same keys with a `codex_` prefix for Codex and an `agy_` prefix for Antigravity, and `{updated}`. Claude accounts after the first use their label: `{claude_work_session}`.
Example: `✳ {session} · {weekly} │ ◎ {codex_session} · {codex_weekly}`

## Webhooks

Settings → AI Usage → **Webhook**: turn it on, paste the URL, write the JSON template, then choose the events. Each event is a rule:

- **provider**: any / Claude / Codex / Antigravity
- **limit**: any (including model-specific limits) / Session (5h) / Weekly
- **event**: *resets*, *reaches* a percentage you choose, or *is on pace to hit the limit* before the reset (session limit only, once per session)

Several rules crossed by one window at once count as one event (the highest threshold). Each event is POSTed once, even with several Tabby windows open. **Send test** (and **Test** on each rule) posts a sample event.

### JSON template

The request body is your template, filled for each event. Placeholders:
`{{text}}` `{{type}}` `{{provider}}` `{{provider_name}}` `{{window}}` `{{kind}}` `{{label}}` `{{percent}}` `{{previous_percent}}` `{{threshold}}` `{{limit_at}}` `{{resets_at}}` `{{sent_at}}`.

A placeholder that is a whole string value becomes the raw JSON value (number, string or null); inside other text it is inserted as text. The default template:

```json
{
  "text": "{{text}}",
  "type": "{{type}}",
  "provider": "{{provider}}",
  "window": "{{window}}",
  "percent": "{{percent}}",
  "threshold": "{{threshold}}",
  "resets_at": "{{resets_at}}"
}
```

posts e.g. `{"text": "⚠️ Claude Session (5h) at 92% (≥ 90%), resets …", "type": "threshold", "provider": "claude", "window": "Session (5h)", "percent": 92, "threshold": 90, "resets_at": "2026-10-26T07:00:00.000Z"}`.

Chat tools need their own shape, e.g. Slack `{"text": "{{text}}"}`, Feishu `{"msg_type": "text", "content": {"text": "{{text}}"}}`, DingTalk / WeCom `{"msgtype": "text", "text": {"content": "{{text}}"}}`. A 200 response carrying a non-zero `code` / `errcode` counts as a failure. For DingTalk, use a keyword robot (e.g. keyword `Claude`); signed robots are not supported.

## Development

```bash
npm install
npm run build          # tsc -> dist/
npm test               # build + unit tests (node:test)
npm run install-local  # build and copy into Tabby's plugins dir (macOS / Linux / Windows)
TABBY_PLUGINS=$(pwd) /Applications/Tabby.app/Contents/MacOS/Tabby   # run with this checkout
```

## Release

CI ([ci.yml](.github/workflows/ci.yml)) builds and runs the tests on every push to `main` and every pull request (Linux, macOS, Windows).

Releases are started from a local machine (logged in with `gh auth login`):

```bash
npm run release -- patch   # or minor / major / x.y.z
```

This runs the tests, bumps the version (`chore(release): x.y.z` commit + `vX.Y.Z` tag), pushes the commit and tag, and creates the GitHub release (with `gh`) with GitHub's generated notes: the pull requests merged since the previous release and their authors. Commits pushed straight to `main` are only in the compare link.

The GitHub release starts [release.yml](.github/workflows/release.yml), which publishes to npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers): no npm token or 2FA. If it fails, re-run the job once the cause is fixed; a fix in the code needs a new version.
