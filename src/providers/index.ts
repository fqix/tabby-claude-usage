import { claudeProvider, createClaudeProvider } from './claude'
import { accountSlug } from './claudeAccounts'
import { codexProvider } from './codex'
import { agyProvider } from './agy'
import { ClaudeAccount, UsageProvider } from './types'

export * from './types'

/** Display order in the status bar and popover, without extra Claude accounts. */
export const PROVIDERS: UsageProvider[] = [claudeProvider, codexProvider, agyProvider]

let cached: { key: string, providers: UsageProvider[] } = { key: '[]', providers: PROVIDERS }

/**
 * Providers for the configured Claude accounts (none: the default login), then Codex and Antigravity.
 * The same accounts return the same objects, which keep per-account state such as the refresh cooldown.
 */
export function providersFor (accounts: ClaudeAccount[] | undefined): UsageProvider[] {
    // A row being added in settings has no folder yet.
    const list = (accounts ?? []).filter(a => a.configDir?.trim())
    const key = JSON.stringify(list.map(a => [a.label, a.configDir]))
    if (key !== cached.key) {
        const used = new Set<string>()
        const claude = list.map((account, i) => {
            const p = createClaudeProvider(account, i === 0)
            if (i === 0) {
                return p
            }
            let id = p.id
            for (let n = 2; used.has(id); n++) {
                id = `claude:${accountSlug(account)}_${n}`
            }
            used.add(id)
            return { ...p, id }
        })
        cached = { key, providers: [...claude.length ? claude : [claudeProvider], codexProvider, agyProvider] }
    }
    return cached.providers
}
