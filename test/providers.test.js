// Run with `npm test` (builds first, then tests the compiled provider modules).
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { normalizeClaude } = require('../dist/providers/claude')
const { normalizeCodex, jwtExpiry } = require('../dist/providers/codex')
const { normalizeAgy } = require('../dist/providers/agy')

test('claude: session, weekly and model-scoped windows', () => {
    const u = normalizeClaude({
        five_hour: { utilization: 6, resets_at: '2026-10-14T07:09:59Z' },
        seven_day: { utilization: 10, resets_at: '2026-10-16T16:00:00Z' },
        seven_day_sonnet: { utilization: 3, resets_at: null },
        limits: [
            { kind: 'weekly_scoped', group: 'weekly', percent: 6, resets_at: '2026-10-16T16:00:00Z', scope: { model: { display_name: 'Fable' } } },
            { kind: 'weekly_scoped', group: 'weekly', percent: 9, scope: { model: { display_name: 'All models' } } },
            { kind: 'weekly_scoped', group: 'weekly', percent: 1, scope: { model: { display_name: 'Sonnet' } } },
        ],
    })
    assert.equal(u.session.label, '5h')
    assert.equal(u.session.percent, 6)
    assert.equal(u.weekly.label, '7d')
    assert.deepEqual(u.windows.map(w => w.title), ['Session (5h)', 'Weekly (all models)', 'Weekly (Sonnet)', 'Weekly (Fable)'])
    assert.equal(u.windows[3].label, 'Fable')
    assert.equal(u.extra, null)
    assert.equal(u.resetCredits, null)
})

test('claude: extra usage is reported in cents', () => {
    const u = normalizeClaude({ extra_usage: { is_enabled: true, used_credits: 120, monthly_limit: 5000, currency: 'USD' } })
    assert.equal(u.extra.text, '1.20/50 USD')
    assert.equal(u.extra.percent, 2)
    assert.equal(normalizeClaude({ extra_usage: { is_enabled: false, used_credits: 1, monthly_limit: 2 } }).extra, null)
})

test('claude: banked limit resets', () => {
    const now = Date.parse('2026-12-07T10:00:00Z')
    const resets = (r) => normalizeClaude({ cedar_ember: r }, now).resetCredits
    let ids = 0
    const grant = (g) => ({ id: `grant-${ids++}`, resets_total: 3, resets_left: 1, ends_at: '2026-12-16T04:59:00Z', clears: ['five_hour', 'seven_day'], usable_now: true, use_requires_limit: false, ...g })

    // Not reported, or not served to this caller / account.
    assert.equal(resets(undefined), null)
    assert.equal(resets(null), null)
    assert.equal(resets({ eligible: false, ineligible_reason: 'surface', grants: [] }), null)
    assert.deepEqual(resets({ eligible: true, grants: [] }), { available: 0, usableNow: 0, expiresAt: null })

    // Counts add up across grants; the earliest expiry wins.
    assert.deepEqual(
        resets({ eligible: true, grants: [grant({ resets_left: 2 }), grant({ ends_at: '2026-12-10T22:00:00Z' }), grant({ ends_at: '2027-03-09T07:59:00Z' })] }),
        { available: 4, usableNow: 4, expiresAt: new Date('2026-12-10T22:00:00Z') },
    )

    // Spent, paused, expired and malformed grants are not held; a grant listed twice counts once, capped at its total.
    const none = { available: 0, usableNow: 0, expiresAt: null }
    for (const g of [{ resets_left: 0 }, { paused: true }, { ends_at: '2026-12-07T09:59:59Z' }, { ends_at: null }, { ends_at: 'soon' }, { resets_left: 'x' }, { resets_total: undefined }, { id: undefined }]) {
        assert.deepEqual(resets({ eligible: true, grants: [grant(g)] }), none, JSON.stringify(g))
    }
    assert.deepEqual(resets({ eligible: true, grants: [null, 'x'] }), none)
    assert.equal(resets({ eligible: true, grants: [grant({ id: 'a' }), grant({ id: 'a' })] }).available, 1)
    assert.equal(resets({ eligible: true, grants: [grant({ resets_left: 9 })] }).available, 3)

    // Held but not usable right now.
    const held = (r) => resets({ eligible: true, ...r }).usableNow
    assert.equal(held({ grants: [grant({ usable_now: false })] }), 0)
    assert.equal(held({ grants: [grant()], cooldown_until: '2026-12-07T11:00:00Z' }), 0)
    assert.equal(held({ grants: [grant()], cooldown_until: '2026-12-07T09:00:00Z' }), 1)
    assert.equal(held({ grants: [grant({ blocking: ['seven_day_opus'] })] }), 0)
    assert.equal(held({ grants: [grant({ blocking: ['seven_day'] })] }), 1)

    // A grant that needs a limit to be hit is usable only once one of the limits it clears is exhausted.
    const needsLimit = (g) => grant({ use_requires_limit: undefined, ...g })
    assert.equal(held({ grants: [needsLimit()] }), 0)
    assert.equal(held({ grants: [needsLimit()], at_limit: true, exhausted: ['seven_day_opus'] }), 0)
    assert.equal(held({ grants: [needsLimit()], at_limit: true, exhausted: ['five_hour'] }), 1)
    assert.equal(held({ grants: [needsLimit()], at_limit: false, exhausted: ['five_hour'] }), 0)
    // One that gives the week back also counts the weekly limit.
    assert.equal(held({ grants: [needsLimit({ clears: ['five_hour'] })], at_limit: true, exhausted: ['seven_day'] }), 0)
    assert.equal(held({ grants: [needsLimit({ clears: ['five_hour'], gives_back_weekly: true })], at_limit: true, exhausted: ['seven_day'] }), 1)
})

test('codex: primary/secondary windows, plan and credits', () => {
    const u = normalizeCodex({
        plan_type: 'plus',
        rate_limit: {
            primary_window: { used_percent: 22, limit_window_seconds: 18000, reset_at: 1792410635 },
            secondary_window: { used_percent: 36, limit_window_seconds: 604800, reset_at: 1792902913 },
        },
        additional_rate_limits: null,
        credits: { has_credits: true, unlimited: false, balance: '62215.8439275000' },
    })
    assert.equal(u.plan, 'plus')
    assert.equal(u.session.label, '5h')
    assert.equal(u.session.percent, 22)
    assert.equal(u.session.resetsAt.getTime(), 1792410635 * 1000)
    assert.equal(u.weekly.label, '7d')
    assert.equal(u.windows.length, 2)
    assert.deepEqual(u.extra, { title: 'Credits balance', label: 'credits', text: '62,215', percent: null })
})

test('codex: additional model-specific limits', () => {
    const u = normalizeCodex({
        rate_limit: { primary_window: { used_percent: 1, limit_window_seconds: 18000 } },
        additional_rate_limits: [{
            limit_name: 'GPT-5.3-Codex-Spark',
            rate_limit: {
                primary_window: { used_percent: 40, limit_window_seconds: 18000, reset_at: 1 },
                secondary_window: { used_percent: 12, limit_window_seconds: 604800, reset_at: 2 },
            },
        }],
    })
    assert.equal(u.weekly, null)
    assert.deepEqual(u.windows.map(w => w.label), ['5h', 'GPT-5.3-Codex-Spark 5h', 'GPT-5.3-Codex-Spark 7d'])
})

test('codex: unlimited / missing credits', () => {
    assert.equal(normalizeCodex({ credits: { has_credits: true, unlimited: true } }).extra.text, 'unlimited')
    assert.equal(normalizeCodex({ credits: { has_credits: false, balance: '5' } }).extra, null)
    assert.equal(normalizeCodex({}).session, null)
})

test('codex: jwtExpiry reads the exp claim', () => {
    const payload = Buffer.from(JSON.stringify({ exp: 1792410635 })).toString('base64url')
    assert.equal(jwtExpiry(`h.${payload}.s`), 1792410635 * 1000)
    assert.equal(jwtExpiry('opaque-token'), null)
    assert.equal(jwtExpiry(`h.${Buffer.from('{"exp":"x"}').toString('base64url')}.s`), null)
})

test('codex: banked limit resets', () => {
    const counts = (r) => normalizeCodex({ rate_limit_reset_credits: r }).resetCredits
    assert.deepEqual(counts({ available_count: 2, applicable_available_count: 0 }), { available: 2, usableNow: 0 })
    assert.deepEqual(counts({ available_count: 1 }), { available: 1, usableNow: null })
    assert.deepEqual(counts({ available_count: 0, applicable_available_count: 0 }), { available: 0, usableNow: 0 })
    assert.equal(counts(null), null)
    assert.deepEqual(counts({ available_count: '3', applicable_available_count: '1' }), { available: 3, usableNow: 1 })
    assert.equal(counts({ available_count: 'x' }), null)
    assert.equal(counts({ available_count: '' }), null)
    assert.equal(counts({ available_count: -1 }), null)
    assert.equal(normalizeCodex({}).resetCredits, null)
})

test('agy: Gemini group as session/weekly, other groups as model limits', () => {
    const u = normalizeAgy({
        status: 'SUCCESS',
        command: { data: { groups: [
            { name: 'Gemini Models', buckets: [
                { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.75, reset_time: '2026-12-22T07:30:56Z' },
                { id: 'gemini-5h', window: '5h', remaining_fraction: 0.3, reset_time: '2026-12-15T12:30:56Z' },
            ] },
            { name: 'Claude and GPT models', buckets: [
                { id: '3p-weekly', window: 'weekly', remaining_fraction: 1 },
                { id: '3p-5h', window: '5h', remaining_fraction: 0.4 },
                { id: 'broken', window: '5h' },
            ] },
        ] } },
    })
    assert.equal(u.session.label, '5h')
    assert.equal(u.session.percent, 70)
    assert.equal(u.session.resetsAt.toISOString(), '2026-12-15T12:30:56.000Z')
    assert.equal(u.weekly.label, '7d')
    assert.equal(u.weekly.percent, 25)
    assert.deepEqual(u.windows.map(w => w.title), ['Session (5h)', 'Weekly (Gemini)', 'Claude and GPT (7d)', 'Claude and GPT (5h)'])
    assert.deepEqual(u.windows.slice(2).map(w => [w.label, w.percent, w.resetsAt]), [['Claude/GPT 7d', 0, null], ['Claude/GPT 5h', 60, null]])
    assert.equal(u.extra, null)
    assert.equal(u.resetCredits, null)
})

test('agy: no groups', () => {
    const u = normalizeAgy({ status: 'SUCCESS', command: { data: {} } })
    assert.equal(u.session, null)
    assert.equal(u.weekly, null)
    assert.deepEqual(u.windows, [])
})
