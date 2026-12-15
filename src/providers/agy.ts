// Antigravity provider: runs the Antigravity CLI's own `agy usage --json`, which reports the account quota
// per model group (a 5h and a weekly limit each). The CLI owns the login; the plugin only reads its output.
//   binary: ~/.gemini/bin/agy (where the CLI installs itself), else `agy` on the login shell's PATH

import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFile } from 'child_process'
import { runCli } from './http'
import { ProviderUsage, UsageError, UsageProvider, UsageWindow } from './types'

const CLI_TIMEOUT_MS = 30000

// Raw output shapes (only the fields we read).
interface RawBucket { id?: string, window?: string, remaining_fraction?: number, reset_time?: string | null }
interface RawGroup { name?: string, buckets?: RawBucket[] | null }
interface RawUsage {
    status?: string
    response?: string
    command?: { data?: { groups?: RawGroup[] | null } | null } | null
}

function defaultBinary (): string {
    return path.join(os.homedir(), '.gemini', 'bin', process.platform === 'win32' ? 'agy.exe' : 'agy')
}

/** stdout of `agy usage --json`, and the binary that produced it. */
async function runUsage (): Promise<{ stdout: string, source: string }> {
    const bin = defaultBinary()
    if (fs.existsSync(bin)) {
        const stdout = await new Promise<string>(resolve => {
            execFile(bin, ['usage', '--json'], { timeout: CLI_TIMEOUT_MS, cwd: os.tmpdir(), windowsHide: true }, (_err, out) => resolve(out || ''))
        })
        return { stdout, source: bin }
    }
    // Only a missing CLI hides the provider; a failing run is reported like any other error.
    const found = await runCli(process.platform === 'win32' ? 'where agy' : 'command -v agy', 10000)
    if (!found.ok) {
        throw new UsageError('notConfigured', `Antigravity CLI not found (${bin}).`)
    }
    const { stdout } = await runCli('agy usage --json', CLI_TIMEOUT_MS)
    return { stdout, source: 'agy' }
}

const windowSpan = (w: string | undefined): string => w === 'weekly' ? '7d' : (w ?? '')

export function normalizeAgy (raw: RawUsage): Pick<ProviderUsage, 'session' | 'weekly' | 'windows' | 'extra' | 'resetCredits' | 'plan'> {
    const groups = raw.command?.data?.groups ?? []
    // The Gemini group gives the session and weekly limits; the other groups are model-specific limits.
    const isGemini = (g: RawGroup): boolean => /gemini/i.test(g.name ?? '') || !!g.buckets?.some(b => b.id?.startsWith('gemini-'))
    let session: UsageWindow | null = null
    let weekly: UsageWindow | null = null
    const extraWindows: UsageWindow[] = []
    for (const g of groups) {
        const gemini = isGemini(g)
        const name = (g.name ?? '').replace(/\s+models?$/i, '').trim() || 'Antigravity'
        for (const b of g.buckets ?? []) {
            if (typeof b.remaining_fraction !== 'number') {
                continue
            }
            const percent = Math.min(100, Math.max(0, Math.round((1 - b.remaining_fraction) * 10000) / 100))
            const resetsAt = b.reset_time ? new Date(b.reset_time) : null
            const span = windowSpan(b.window)
            if (gemini && b.window === '5h' && !session) {
                session = { title: 'Session (5h)', label: '5h', percent, resetsAt }
            } else if (gemini && b.window === 'weekly' && !weekly) {
                weekly = { title: 'Weekly (Gemini)', label: '7d', percent, resetsAt }
            } else {
                const short = name.replace(/\s+and\s+/gi, '/')
                extraWindows.push({ title: span ? `${name} (${span})` : name, label: span ? `${short} ${span}` : short, percent, resetsAt })
            }
        }
    }
    const windows = [session, weekly, ...extraWindows].filter((w): w is UsageWindow => !!w)
    return { session, weekly, windows, extra: null, resetCredits: null, plan: null }
}

async function fetchAgyUsage (): Promise<ProviderUsage> {
    const { stdout, source } = await runUsage()
    let raw: RawUsage | null = null
    // A login shell may print before the JSON.
    const start = stdout.indexOf('{')
    try {
        raw = start < 0 ? null : JSON.parse(stdout.slice(start))
    } catch { }
    if (!raw || typeof raw !== 'object') {
        throw new UsageError('server', `Unexpected output from \`agy usage --json\`: ${stdout.trim().slice(0, 200) || '(empty)'}`)
    }
    if (raw.status !== 'SUCCESS' || !raw.command?.data?.groups) {
        // The CLI does not say why; a lost login is one cause, so point at `agy` without claiming it.
        throw new UsageError('server', `\`agy usage\` failed: ${(raw.response ?? raw.status ?? '').slice(0, 200)}. Run \`agy\` to check its login.`)
    }
    return { ...normalizeAgy(raw), credentialSource: source, fetchedAt: new Date() }
}

export const agyProvider: UsageProvider = {
    id: 'agy',
    name: 'Antigravity',
    brand: '✦ Antigravity',
    color: '#4285f4',
    fetchUsage: fetchAgyUsage,
}
