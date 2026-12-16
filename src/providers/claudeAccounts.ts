// Several Claude Code logins, one per config folder (CLAUDE_CONFIG_DIR).
// Without CLAUDE_CONFIG_DIR, Claude Code keeps the login under the Keychain service "Claude Code-credentials".
// With it set (to any folder, even ~/.claude), the service is "Claude Code-credentials-<first 8 hex chars of
// sha256(CLAUDE_CONFIG_DIR as written)>": a trailing slash or a relative path gives another item.

import * as crypto from 'crypto'
import * as fs from 'fs'
import { execFile } from 'child_process'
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

/**
 * CLAUDE_CONFIG_DIR for an account's folder, as the shell would pass it: a leading `~` expanded, the rest as
 * written. Undefined for ~/.claude, which is the login Claude Code uses without CLAUDE_CONFIG_DIR.
 */
export function claudeEnvDir (configDir: string, home: string = os.homedir()): string | undefined {
    if (resolveConfigDir(configDir, home) === path.resolve(home, '.claude')) {
        return undefined
    }
    return configDir === '~' || configDir.startsWith('~/') ? home + configDir.slice(1) : configDir
}

/** The Keychain service for a CLAUDE_CONFIG_DIR value (undefined: not set). */
export function keychainService (envDir: string | undefined): string {
    if (envDir === undefined) {
        return KEYCHAIN_SERVICE
    }
    return `${KEYCHAIN_SERVICE}-${crypto.createHash('sha256').update(envDir).digest('hex').slice(0, 8)}`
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

/** Whether `dir` holds a Claude Code login: a credentials file, or (macOS) a Keychain item. Never reads the secret. */
export async function hasClaudeLogin (dir: string): Promise<boolean> {
    try {
        await fs.promises.access(path.join(dir, '.credentials.json'))
        return true
    } catch { }
    if (process.platform !== 'darwin') {
        return false
    }
    // Without -w, `security` looks the item up by its attributes and prints no password.
    return new Promise(resolve => {
        execFile('/usr/bin/security', ['find-generic-password', '-s', keychainService(claudeEnvDir(dir))], { timeout: 10000 }, err => resolve(!err))
    })
}

/** Logged-in `~/.claude` and `~/.claude-*` folders: `.claude` first, then by name. */
export async function discoverClaudeAccounts (home: string = os.homedir(), hasLogin: (dir: string) => Promise<boolean> = hasClaudeLogin): Promise<ClaudeAccount[]> {
    const candidates = (await fs.promises.readdir(home)).filter(name => name === '.claude' || name.startsWith('.claude-'))
    // stat follows symlinks, e.g. a ~/.claude-work linked from a dotfiles repo.
    const isDir = async (name: string): Promise<boolean> => (await fs.promises.stat(path.join(home, name)).catch(() => null))?.isDirectory() ?? false
    const names = (await Promise.all(candidates.map(async name => await isDir(name) ? name : null)))
        .filter((name): name is string => !!name)
        .sort((a, b) => a === '.claude' ? -1 : b === '.claude' ? 1 : a.localeCompare(b))
    const found: ClaudeAccount[] = []
    for (const name of names) {
        if (await hasLogin(path.join(home, name))) {
            found.push({ label: name === '.claude' ? 'Claude' : name.slice('.claude-'.length), configDir: `~/${name}` })
        }
    }
    return found
}

/** Environment for the CLI refresh: none for ~/.claude, whose login Claude Code keeps without CLAUDE_CONFIG_DIR. */
export function refreshEnv (configDir: string, home: string = os.homedir()): Record<string, string> | undefined {
    const envDir = claudeEnvDir(configDir, home)
    return envDir === undefined ? undefined : { CLAUDE_CONFIG_DIR: envDir }
}
