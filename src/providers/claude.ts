// Claude provider, modeled on CodexBar's Claude OAuth provider:
//   credentials: <config folder>/.credentials.json, then macOS Keychain "Claude Code-credentials[-<hash>]"
//   (one provider per config folder, see claudeAccounts.ts)
//   endpoint:    GET https://api.anthropic.com/api/oauth/usage?cedar_ember=1  (anthropic-beta: oauth-2025-04-20)
// Read-only: never rewrites Claude Code's credentials, never redeems a limit reset.

import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFile } from 'child_process'
import { httpGet, retryAfterMs, runCli } from './http'
import { accountLabel, accountSlug, claudeEnvDir, DEFAULT_CLAUDE_ACCOUNT, keychainService, resolveConfigDir } from './claudeAccounts'
import { ClaudeAccount, ExtraInfo, ProviderUsage, ResetCredits, UsageError, UsageProvider, UsageWindow } from './types'

// `cedar_ember=1` asks for the banked limit resets (the API's name for that program), as Claude Code does.
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage?cedar_ember=1'
const BETA_HEADER = 'oauth-2025-04-20'
const FALLBACK_CLI_VERSION = '2.1.0'
const DELEGATED_REFRESH_COOLDOWN_MS = 5 * 60 * 1000

interface Credentials {
    accessToken: string
    expiresAt: number | null
    subscriptionType: string | null
    source: string
}

// Raw response shapes (only the fields we read).
interface RawWindow { utilization?: number, resets_at?: string | null }
interface RawLimit {
    kind?: string
    group?: string
    percent?: number
    resets_at?: string | null
    scope?: { model?: { display_name?: string } }
}
interface RawResetGrant {
    id?: string
    resets_total?: number
    resets_left?: number
    ends_at?: string | null
    /** Limits this grant resets, e.g. "five_hour", "seven_day". */
    clears?: string[] | null
    /** Limits that keep the grant from being used, unless it clears them itself. */
    blocking?: string[] | null
    paused?: boolean
    usable_now?: boolean
    /** Unless false, the grant can only be used once one of the limits it clears is exhausted. */
    use_requires_limit?: boolean
    /** The grant also gives back the weekly limit, even when `clears` does not list it. */
    gives_back_weekly?: boolean
}
interface RawResets {
    eligible?: boolean
    at_limit?: boolean
    exhausted?: string[] | null
    grants?: RawResetGrant[] | null
    cooldown_until?: string | null
}
interface RawUsage {
    five_hour?: RawWindow | null
    seven_day?: RawWindow | null
    seven_day_sonnet?: RawWindow | null
    seven_day_opus?: RawWindow | null
    limits?: RawLimit[] | null
    extra_usage?: { is_enabled?: boolean, monthly_limit?: number, used_credits?: number, currency?: string } | null
    cedar_ember?: RawResets | null
}

const isExpired = (creds: Credentials): boolean => !!creds.expiresAt && creds.expiresAt < Date.now() + 60 * 1000

function parseCredentials (raw: string, source: string): Credentials {
    let json: any
    try {
        json = JSON.parse(raw)
    } catch {
        throw new UsageError('credentials', `Cannot parse Claude credentials from ${source}`)
    }
    const oauth = json?.claudeAiOauth
    if (!oauth?.accessToken) {
        throw new UsageError('credentials', `No claudeAiOauth token in ${source}. Run \`claude\` and log in.`)
    }
    return {
        accessToken: oauth.accessToken,
        expiresAt: oauth.expiresAt ? Number(oauth.expiresAt) : null,
        subscriptionType: oauth.subscriptionType ?? null,
        source,
    }
}

function readKeychain (service: string): Promise<string> {
    return new Promise((resolve, reject) => {
        if (process.platform !== 'darwin') {
            reject(new UsageError('credentials', 'Claude credentials not found (~/.claude/.credentials.json missing).'))
            return
        }
        execFile('/usr/bin/security', ['find-generic-password', '-s', service, '-w'], { timeout: 30000 }, (err, stdout) => {
            if (err) {
                reject(new UsageError('credentials', 'Cannot read Claude Code credentials from Keychain. Run `claude` and log in, then allow Keychain access.'))
                return
            }
            resolve(stdout.trim())
        })
    })
}

/** Credentials for the login Claude Code uses with this CLAUDE_CONFIG_DIR (undefined: not set). */
async function loadCredentials (envDir: string | undefined, useEnvToken: boolean): Promise<Credentials> {
    const envToken = useEnvToken ? process.env.CLAUDE_USAGE_OAUTH_TOKEN : undefined
    if (envToken) {
        return { accessToken: envToken, expiresAt: null, subscriptionType: null, source: 'env' }
    }
    const file = path.join(envDir ?? path.join(os.homedir(), '.claude'), '.credentials.json')
    try {
        const creds = parseCredentials(await fs.promises.readFile(file, 'utf-8'), file)
        // Prefer the file unless it's expired and the Keychain may hold a newer token.
        if (!isExpired(creds) || process.platform !== 'darwin') {
            return creds
        }
    } catch (e) {
        if (e instanceof UsageError && process.platform !== 'darwin') {
            throw e
        }
    }
    return parseCredentials(await readKeychain(keychainService(envDir)), 'Keychain')
}

let cachedCliVersion: string | null = null
async function detectCliVersion (): Promise<string> {
    if (!cachedCliVersion) {
        const { stdout } = await runCli('claude --version', 10000)
        cachedCliVersion = /(\d+\.\d+\.\d+)/.exec(stdout)?.[1] ?? FALLBACK_CLI_VERSION
    }
    return cachedCliVersion
}


function toWindow (w: RawWindow | null | undefined, title: string, label: string): UsageWindow | null {
    if (typeof w?.utilization !== 'number') {
        return null
    }
    return { title, label, percent: w.utilization, resetsAt: w.resets_at ? new Date(w.resets_at) : null }
}

const strings = (v: unknown): string[] => Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []

/** Banked limit resets: grants that still hold resets, are not paused and have not expired. */
function toResetCredits (r: RawResets | null | undefined, now: number): ResetCredits | null {
    // Not eligible covers accounts without the program and callers the server does not serve it to.
    if (r?.eligible !== true) {
        return null
    }
    const cooling = !!r.cooldown_until && Date.parse(r.cooldown_until) > now
    const exhausted = r.at_limit === true ? strings(r.exhausted) : []
    let available = 0
    let usableNow = 0
    let expiresAt: number | null = null
    const seen = new Set<string>()
    const count = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0
    for (const g of Array.isArray(r.grants) ? r.grants : []) {
        const left = Math.min(count(g?.resets_left), count(g?.resets_total))
        const endsAt = g?.ends_at ? Date.parse(g.ends_at) : NaN
        // Same grants Claude's own apps count: well-formed, listed once, not spent, paused or expired.
        if (typeof g?.id !== 'string' || seen.has(g.id) || left <= 0 || g.paused === true || !(endsAt > now)) {
            continue
        }
        seen.add(g.id)
        available += left
        if (expiresAt === null || endsAt < expiresAt) {
            expiresAt = endsAt
        }
        const clears = strings(g.clears)
        const blocked = strings(g.blocking).some(b => !clears.includes(b))
        // A grant that gives the week back counts the weekly limit as one it clears.
        const lifts = g.gives_back_weekly === true ? [...clears, 'seven_day'] : clears
        const limitMet = g.use_requires_limit === false || lifts.some(c => exhausted.includes(c))
        if (g.usable_now === true && !cooling && !blocked && limitMet) {
            usableNow += left
        }
    }
    return { available, usableNow, expiresAt: expiresAt === null ? null : new Date(expiresAt) }
}

export function normalizeClaude (raw: RawUsage, now: number = Date.now()): Pick<ProviderUsage, 'session' | 'weekly' | 'windows' | 'extra' | 'resetCredits'> {
    const session = toWindow(raw.five_hour, 'Session (5h)', '5h')
    const weekly = toWindow(raw.seven_day, 'Weekly (all models)', '7d')
    const windows = [
        session,
        weekly,
        toWindow(raw.seven_day_sonnet, 'Weekly (Sonnet)', 'Sonnet'),
        toWindow(raw.seven_day_opus, 'Weekly (Opus)', 'Opus'),
    ].filter((w): w is UsageWindow => !!w)

    const seen = new Set(windows.map(w => w.title))
    for (const limit of raw.limits ?? []) {
        if (limit.group !== 'weekly' || limit.kind !== 'weekly_scoped' || typeof limit.percent !== 'number') {
            continue
        }
        const name = limit.scope?.model?.display_name
        if (!name || /^all models$/i.test(name)) {
            continue
        }
        const title = `Weekly (${name})`
        if (seen.has(title)) {
            continue
        }
        seen.add(title)
        windows.push({ title, label: name, percent: limit.percent, resetsAt: limit.resets_at ? new Date(limit.resets_at) : null })
    }

    let extra: ExtraInfo | null = null
    const e = raw.extra_usage
    if (e?.is_enabled && typeof e.used_credits === 'number' && typeof e.monthly_limit === 'number') {
        // OAuth extra usage is reported in cents.
        const used = e.used_credits / 100
        const limit = e.monthly_limit / 100
        const currency = e.currency?.trim() || 'USD'
        extra = {
            title: 'Extra usage (month)',
            label: 'extra',
            text: `${used.toFixed(2)}/${limit.toFixed(0)} ${currency}`,
            percent: limit > 0 ? Math.round(used / limit * 100) : null,
        }
    }

    return { session, weekly, windows, extra, resetCredits: toResetCredits(raw.cedar_ember, now) }
}

/** Fetch usage for the login at `envDir` (see loadCredentials); `refresh` runs the CLI to renew an expired token. */
async function fetchClaudeUsage (envDir: string | undefined, useEnvToken: boolean, refresh: () => Promise<void>): Promise<ProviderUsage> {
    let creds = await loadCredentials(envDir, useEnvToken)
    if (isExpired(creds) && creds.source !== 'env') {
        await refresh()
        creds = await loadCredentials(envDir, useEnvToken)
    }
    if (isExpired(creds)) {
        throw new UsageError('auth', 'Claude OAuth token expired. Run `claude` once to refresh it.')
    }
    const res = await httpGet(USAGE_URL, {
        Authorization: `Bearer ${creds.accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'anthropic-beta': BETA_HEADER,
        // Claude Code's own User-Agent: the server reports limit resets only to a client it recognizes.
        'User-Agent': `claude-cli/${await detectCliVersion()} (external, cli)`,
    })
    if (res.status === 200) {
        let raw: RawUsage
        try {
            raw = JSON.parse(res.body)
        } catch {
            throw new UsageError('server', 'Invalid JSON from Claude usage endpoint')
        }
        return { ...normalizeClaude(raw), plan: creds.subscriptionType, credentialSource: creds.source, fetchedAt: new Date() }
    }
    if (res.status === 401) {
        throw new UsageError('auth', 'Claude OAuth unauthorized. Run `claude` to re-authenticate.')
    }
    if (res.status === 403 && res.body.includes('user:profile')) {
        throw new UsageError('auth', 'Token lacks the user:profile scope. Log in with `claude` (not `claude setup-token`).')
    }
    if (res.status === 429) {
        throw new UsageError('rateLimited', 'Claude usage endpoint is rate limited.', retryAfterMs(res.headers['retry-after']))
    }
    throw new UsageError('server', `Claude usage HTTP ${res.status}: ${res.body.slice(0, 200)}`)
}

/**
 * A provider for one Claude Code login. The primary one keeps the id `claude`; others are `claude:<slug>`.
 * Without configured accounts the primary provider is DEFAULT_CLAUDE_ACCOUNT, which still honours
 * CLAUDE_CONFIG_DIR and CLAUDE_USAGE_OAUTH_TOKEN from Tabby's environment.
 */
export function createClaudeProvider (account: ClaudeAccount, primary: boolean): UsageProvider {
    // CLAUDE_CONFIG_DIR as Claude Code sees it for this login; it names the Keychain item.
    const envDir = account === DEFAULT_CLAUDE_ACCOUNT ? process.env.CLAUDE_CONFIG_DIR || undefined : claudeEnvDir(account.configDir)

    // Claude Code only refreshes its OAuth token when the CLI runs. `claude -p /status` makes the CLI
    // load (and refresh) the folder's credentials without sending a model request. Throttled per account.
    let lastDelegatedRefresh = 0
    const refresh = async (): Promise<void> => {
        if (Date.now() - lastDelegatedRefresh < DELEGATED_REFRESH_COOLDOWN_MS) {
            return
        }
        lastDelegatedRefresh = Date.now()
        await runCli('claude -p /status', 45000, envDir === undefined ? undefined : { CLAUDE_CONFIG_DIR: envDir })
    }

    const label = accountLabel(account)
    return {
        id: primary ? 'claude' : `claude:${accountSlug(account)}`,
        name: label === 'Claude' ? 'Claude' : `Claude · ${label}`,
        brand: `✳ ${label}`,
        color: '#d97757',
        // The same login keeps its state whether or not accounts are configured.
        key: resolveConfigDir(envDir ?? '~/.claude'),
        fetchUsage: () => fetchClaudeUsage(envDir, primary, refresh),
    }
}

export const claudeProvider: UsageProvider = createClaudeProvider(DEFAULT_CLAUDE_ACCOUNT, true)
