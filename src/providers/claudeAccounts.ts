// Several Claude Code logins, one per config folder (CLAUDE_CONFIG_DIR).
// Claude Code keeps the login for ~/.claude under the Keychain service "Claude Code-credentials" and,
// for any other folder, under "Claude Code-credentials-<first 8 hex chars of sha256(folder)>".

import * as crypto from 'crypto'
import * as os from 'os'
import * as path from 'path'
import { ClaudeAccount } from './types'

export const KEYCHAIN_SERVICE = 'Claude Code-credentials'

export const DEFAULT_CLAUDE_ACCOUNT: ClaudeAccount = { label: 'Claude', configDir: '~/.claude' }

/** Absolute folder path: a leading `~` is expanded and a trailing slash dropped. */
export function resolveConfigDir (dir: string, home: string = os.homedir()): string {
    const expanded = dir === '~' || dir.startsWith('~/') ? path.join(home, dir.slice(1)) : dir
    return path.resolve(expanded)
}

export function keychainService (configDir: string, home: string = os.homedir()): string {
    const resolved = resolveConfigDir(configDir, home)
    if (resolved === path.join(home, '.claude')) {
        return KEYCHAIN_SERVICE
    }
    return `${KEYCHAIN_SERVICE}-${crypto.createHash('sha256').update(resolved).digest('hex').slice(0, 8)}`
}

const slugify = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')

/** The account's key in provider ids and format placeholders: `[a-z0-9_]+`, from the label or else the folder name. */
export function accountSlug (account: ClaudeAccount): string {
    return slugify(account.label ?? '') || slugify(path.basename(account.configDir ?? '')) || 'account'
}

/** The label to show: the configured one, or the folder name when it is empty. */
export function accountLabel (account: ClaudeAccount): string {
    return account.label?.trim() || path.basename(account.configDir ?? '').replace(/^\./, '') || 'Claude'
}
