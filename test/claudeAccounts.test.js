// Run with `npm test` (builds first, then tests the compiled modules).
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { keychainService, accountSlug } = require('../dist/providers/claudeAccounts')
const { shellAssign } = require('../dist/providers/http')
const { createClaudeProvider } = require('../dist/providers/claude')

test('claude accounts: the default folder uses the unsuffixed Keychain service', () => {
    assert.equal(keychainService('~/.claude', '/Users/u'), 'Claude Code-credentials')
    assert.equal(keychainService('/Users/u/.claude/', '/Users/u'), 'Claude Code-credentials')
})

// The hash pins a POSIX path; Keychain items only exist on macOS.
test('claude accounts: other folders get the first 8 hex chars of sha256(path)', { skip: process.platform === 'win32' }, () => {
    assert.equal(keychainService('/Users/singhible/.claude-account2'), 'Claude Code-credentials-7c92ff35')
    assert.equal(keychainService('~/.claude-account2/', '/Users/singhible'), 'Claude Code-credentials-7c92ff35')
})

test('claude accounts: slugs are placeholder-safe and fall back to the folder name', () => {
    assert.equal(accountSlug({ label: 'Work 2 🚀', configDir: 'x' }), 'work_2')
    assert.equal(accountSlug({ label: '', configDir: '~/.claude-account2' }), 'claude_account2')
})

test('claude accounts: shellAssign quotes spaces and single quotes', () => {
    assert.equal(shellAssign('CLAUDE_CONFIG_DIR', "/a b/it's"), "CLAUDE_CONFIG_DIR='/a b/it'\\''s'")
})

test('claude accounts: provider names and brands come from the label', () => {
    const work = createClaudeProvider({ label: 'Work', configDir: '/x' }, false)
    assert.equal(work.name, 'Claude · Work')
    assert.equal(work.brand, '✳ Work')
    const main = createClaudeProvider({ label: 'Claude', configDir: '~/.claude' }, true)
    assert.equal(main.id, 'claude')
    assert.equal(main.name, 'Claude')
    assert.equal(main.brand, '✳ Claude')
})

const { providersFor } = require('../dist/providers')

test('providers: no accounts keeps the 0.7.0 list', () => {
    assert.deepEqual(providersFor([]).map(p => p.id), ['claude', 'codex', 'agy'])
    assert.deepEqual(providersFor(undefined).map(p => p.id), ['claude', 'codex', 'agy'])
})

test('providers: each account becomes a provider, the first keeps the claude id', () => {
    const ids = providersFor([{ label: 'Main', configDir: '~/.claude' }, { label: 'Work', configDir: '~/.claude-work' }]).map(p => p.id)
    assert.deepEqual(ids, ['claude', 'claude:work', 'codex', 'agy'])
})

test('providers: accounts with the same label get distinct ids', () => {
    const ids = providersFor([
        { label: 'Main', configDir: '~/.claude' },
        { label: 'Work', configDir: '~/.claude-a' },
        { label: 'Work', configDir: '~/.claude-b' },
    ]).map(p => p.id)
    assert.deepEqual(ids, ['claude', 'claude:work', 'claude:work_2', 'codex', 'agy'])
})

test('providers: the same accounts return the same provider objects', () => {
    const a = [{ label: 'Main', configDir: '~/.claude' }, { label: 'Work', configDir: '~/.claude-work' }]
    const first = providersFor(a)
    const second = providersFor(JSON.parse(JSON.stringify(a)))
    first.forEach((p, i) => assert.equal(second[i], p))
})

const { discoverClaudeAccounts } = require('../dist/providers/claudeAccounts')

test('claude accounts: detection lists logged-in .claude and .claude-* folders, default first', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-home-'))
    for (const d of ['.claude-account2', '.claude', '.claude-empty']) {
        fs.mkdirSync(path.join(home, d))
    }
    fs.writeFileSync(path.join(home, '.claudex'), '')
    const found = await discoverClaudeAccounts(home, async dir => !dir.endsWith('.claude-empty'))
    assert.deepEqual(found, [
        { label: 'Claude', configDir: '~/.claude' },
        { label: 'account2', configDir: '~/.claude-account2' },
    ])
})

test('providers: accounts without a folder are skipped', () => {
    assert.deepEqual(providersFor([{ label: '', configDir: ' ' }]).map(p => p.id), ['claude', 'codex', 'agy'])
    assert.deepEqual(providersFor([{ label: 'Main', configDir: '~/.claude' }, { label: 'New', configDir: '' }]).map(p => p.id), ['claude', 'codex', 'agy'])
})

const { stateFor } = require('../dist/providerState')
const { refreshEnv } = require('../dist/providers/claudeAccounts')

test('provider state: the same login keeps its state', () => {
    const states = new Map()
    const p = { id: 'claude', key: '/h/.claude' }
    const st = stateFor(states, p)
    st.lastAttemptAt = 5
    assert.equal(stateFor(states, { ...p }), st)
    assert.equal(st.handover, false)
})

test('provider state: another login under the same id starts fresh and is marked as a handover', () => {
    const states = new Map()
    stateFor(states, { id: 'claude', key: '/h/.claude' }).lastAttemptAt = 5
    const st = stateFor(states, { id: 'claude', key: '/h/.claude-work' })
    assert.equal(st.lastAttemptAt, 0)
    assert.equal(st.usage, null)
    assert.equal(st.handover, true)
})

test('claude accounts: refreshing the ~/.claude login leaves CLAUDE_CONFIG_DIR unset', () => {
    assert.equal(refreshEnv('~/.claude', '/h'), undefined)
    assert.equal(refreshEnv('/h/.claude/', '/h'), undefined)
    assert.deepEqual(refreshEnv('~/.claude-work', '/h'), { CLAUDE_CONFIG_DIR: path.resolve('/h', '.claude-work') })
})
