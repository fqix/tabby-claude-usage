// Run with `npm test` (builds first, then tests the compiled modules).
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { keychainService, accountSlug } = require('../dist/providers/claudeAccounts')
const { shellAssign } = require('../dist/providers/http')
const { createClaudeProvider } = require('../dist/providers/claude')

test('claude accounts: the default folder uses the unsuffixed Keychain service', () => {
    assert.equal(keychainService('~/.claude', '/Users/u'), 'Claude Code-credentials')
    assert.equal(keychainService('/Users/u/.claude/', '/Users/u'), 'Claude Code-credentials')
})

test('claude accounts: other folders get the first 8 hex chars of sha256(path)', () => {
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
