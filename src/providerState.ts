import { ProviderUsage, UsageError, UsageProvider } from './providers/types'

export interface ProviderState {
    usage: ProviderUsage | null
    error: UsageError | Error | null
    loading: boolean
    lastAttemptAt: number
    backoffUntil: number
    /** The login this state belongs to (provider `key`, else id). */
    key: string
    /** The id belonged to another login until now: its snapshot and history must not be compared with this one. */
    handover: boolean
}

/**
 * The provider's state, bound to its login: the first Claude account is always `claude`, so removing or
 * reordering accounts can hand that id to another folder. Its state then starts over.
 */
export function stateFor (states: Map<string, ProviderState>, p: Pick<UsageProvider, 'id' | 'key'>): ProviderState {
    const key = p.key ?? p.id
    const old = states.get(p.id)
    if (old && old.key === key) {
        return old
    }
    const st: ProviderState = { usage: null, error: null, loading: false, lastAttemptAt: 0, backoffUntil: 0, key, handover: !!old }
    states.set(p.id, st)
    return st
}
