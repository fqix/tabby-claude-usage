// Local release: bump the version, publish to npm, push the commit and tag, create the GitHub release.
//   npm run release -- patch|minor|major|<version>
// npm asks for 2FA in the browser during publish; `prepublishOnly` runs the tests first.
const { execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const bump = process.argv[2]
if (!bump) {
    console.error('Usage: npm run release -- <patch|minor|major|x.y.z>')
    process.exit(1)
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' })
const out = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf-8' }).trim()

if (out('git', ['branch', '--show-current']) !== 'main') {
    console.error('Release from the main branch.')
    process.exit(1)
}
if (out('git', ['status', '--porcelain'])) {
    console.error('Working tree is not clean; commit or stash first.')
    process.exit(1)
}
run('git', ['pull', '--ff-only'])

// Creates the "chore(release): x.y.z" commit and the vX.Y.Z tag.
run(npm, ['version', bump, '-m', 'chore(release): %s'])
try {
    run(npm, ['publish'])
} catch (e) {
    const version = require('../package.json').version
    console.error(`\nPublish failed. To retry: npm publish\nTo undo the bump: git tag -d v${version} && git reset --hard HEAD~1`)
    process.exit(1)
}
run('git', ['push', '--follow-tags'])

// GitHub release notes from the feat / fix commits since the previous tag.
const version = require('../package.json').version
const tag = `v${version}`
let prev
try {
    prev = out('git', ['describe', '--tags', '--abbrev=0', `${tag}^`])
} catch {
    // First release: compare against the root commit.
    prev = out('git', ['rev-list', '--max-parents=0', tag]).split('\n')[0]
}
const repoUrl = require('../package.json').repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
const sections = { feat: ['Features', []], fix: ['Fixes', []] }
for (const entry of out('git', ['log', '--reverse', '--format=%s%x1f%b%x1e', `${prev}..${tag}`]).split('\x1e')) {
    const [subject, body = ''] = entry.trim().split('\x1f')
    const m = /^(feat|fix)(\([^)]*\))?!?: (.+)$/.exec(subject ?? '')
    if (m) {
        // Commit bodies are wrapped at ~72 columns; unwrap each paragraph.
        const paragraphs = body.trim().split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ')).filter(Boolean)
        sections[m[1]][1].push([`- ${m[3][0].toUpperCase()}${m[3].slice(1)}`, ...paragraphs.map(p => `  ${p}`)].join('\n\n'))
    }
}
const notes = ['## What\'s Changed', '']
for (const [title, items] of Object.values(sections)) {
    if (items.length) {
        notes.push(`### ${title}`, '', ...items, '')
    }
}
notes.push(`**Full Changelog**: ${repoUrl}/compare/${prev}...${tag}`, '')
const notesFile = path.join(os.tmpdir(), `release-notes-${tag}.md`)
fs.writeFileSync(notesFile, notes.join('\n'))
try {
    // gh is a real executable on every platform: no shell, so a temp path with spaces stays one argument.
    execFileSync('gh', ['release', 'create', tag, '--title', tag, '--notes-file', notesFile, '--verify-tag'], { stdio: 'inherit' })
} catch (e) {
    console.error(`\nGitHub release failed (npm and git are done). To retry:\n  gh release create ${tag} --title ${tag} --notes-file ${notesFile} --verify-tag`)
    process.exit(1)
}
