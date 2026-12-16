/** 'claude', 'codex', 'agy', or `claude:<account>` for each additional Claude account. */
export type ProviderId = string

/** A Claude Code login, identified by its config folder (CLAUDE_CONFIG_DIR). */
export interface ClaudeAccount {
    label: string
    configDir: string
}

export type UsageErrorKind = 'auth' | 'rateLimited' | 'server' | 'network' | 'credentials' | 'notConfigured'

export class UsageError extends Error {
    constructor (
        public kind: UsageErrorKind,
        message: string,
        public retryAfterMs: number | null = null,
    ) {
        super(message)
    }
}

export interface UsageWindow {
    /** Full title for the details popover, e.g. "Weekly (Sonnet)". */
    title: string
    /** Short label for the status bar, e.g. "7d" or "Sonnet". */
    label: string
    percent: number
    resetsAt: Date | null
}

/** Spend or balance beyond the plan limits (Claude extra usage, Codex credits). */
export interface ExtraInfo {
    /** Popover title, e.g. "Extra usage (month)". */
    title: string
    /** Short status bar label, e.g. "extra". */
    label: string
    /** Display value, e.g. "1.20/50 USD". */
    text: string
    /** Percent of a cap, when there is one. */
    percent: number | null
}

/** Banked limit resets the user can redeem (Codex `rate_limit_reset_credits`, Claude `cedar_ember`). */
export interface ResetCredits {
    /** Resets held by the account. */
    available: number
    /** How many could be applied right now; null when not reported. */
    usableNow: number | null
    /** When the first of the held resets expires; absent or null when they do not expire or it is not reported. */
    expiresAt?: Date | null
}

export interface ProviderUsage {
    session: UsageWindow | null
    weekly: UsageWindow | null
    /** All windows, including session and weekly, in display order. */
    windows: UsageWindow[]
    extra: ExtraInfo | null
    /** Null when the provider does not report reset credits. */
    resetCredits: ResetCredits | null
    plan: string | null
    credentialSource: string
    fetchedAt: Date
}

export interface UsageProvider {
    id: ProviderId
    name: string
    /** Status bar brand, e.g. "✳ Claude". */
    brand: string
    color: string
    /** What the usage belongs to when the id can move between logins (a Claude config folder); defaults to the id. */
    key?: string
    fetchUsage (): Promise<ProviderUsage>
}
