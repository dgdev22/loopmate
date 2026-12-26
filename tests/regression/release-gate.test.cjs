const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const yaml = require('js-yaml')
const { root } = require('./helpers.cjs')
const { collectReleaseAssets, publishRelease } = require('../../scripts/publish-release.cjs')

const dir = path.join(root, '.github/workflows')
const workflow = name => yaml.load(fs.readFileSync(path.join(dir, name + '.yml'), 'utf8'))

test('release publication depends on the shared quality gate and every platform build', () => {
  const release = workflow('build-release')
  assert.deepEqual(release.jobs.quality.needs, 'preflight')
  assert.equal(release.jobs.quality.uses, './.github/workflows/quality.yml')
  assert.equal(workflow('ci').jobs.quality.uses, release.jobs.quality.uses)
  assert.equal(release.jobs.package.needs, 'quality')
  assert.equal(release.jobs.store.needs, 'quality')
  assert.deepEqual(new Set(release.jobs.publish.needs), new Set(['preflight', 'quality', 'package', 'store']))
  assert.equal(release.jobs.publish.if, "success() && github.ref_type == 'tag'")
  assert.deepEqual(release.jobs.package.strategy.matrix.include.map(item => item.id), ['mac-arm64', 'mac-x64', 'windows-x64'])
  assert.ok(release.jobs.package.strategy.matrix.include.every(item => item.command.includes('--publish never')))
  for (const job of [release.jobs.package, workflow('build-msix').jobs['build-msix']]) {
    const steps = job.steps
    const native = steps.findIndex(step => step.run === 'npm run test:native')
    const upload = steps.findIndex(step => step.with?.name?.startsWith('package-'))
    assert.ok(native >= 0 && upload > native, 'Test actual package before making artifacts available')
    assert.equal(steps[native]['continue-on-error'], undefined)
    assert.equal(steps[upload].if, undefined)
  }
  const core = workflow('quality').jobs.core
  assert.equal(core['runs-on'], 'ubuntu-24.04', 'Pin a supported OS for the locked Playwright version')
  for (const cmd of ['npm run lint', 'npm run test:all', 'npm run test:e2e']) {
    assert.ok(core.steps.some(step => step.run === cmd && !step['continue-on-error']))
  }
})

test('no independent release workflow can bypass the gate', () => {
  for (const file of fs.readdirSync(dir).filter(file => file.endsWith('.yml'))) {
    const config = yaml.load(fs.readFileSync(path.join(dir, file), 'utf8'))
    assert.ok(config.on, file + ' must have a trigger')
    if (file !== 'build-release.yml') {
      assert.ok(!config.on.push?.tags, file + ' must not independently run on release tags')
      assert.notEqual(config.permissions?.contents, 'write')
      assert.ok(Object.values(config.jobs).every(job => job.permissions?.contents !== 'write'))
    }
    for (const [id, job] of Object.entries(config.jobs)) {
      if (id === 'publish' && file === 'build-release.yml') continue
      for (const step of job.steps || []) {
        assert.ok(!/action-gh-release|gh release (create|edit)|publish-release\.cjs/.test((step.uses || '') + (step.run || '')))
        if (/npm run build:/.test(step.run || '')) assert.ok(step.run.includes('--publish never'))
      }
    }
  }
})

const tag = 'v2.3.4'
function assets(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'loopmate-release-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const files = [
    'LoopMate-Mac-2.3.4-arm64.dmg', 'LoopMate-Mac-2.3.4-arm64.zip',
    'LoopMate-Mac-2.3.4-x64.dmg', 'LoopMate-Mac-2.3.4-x64.zip',
    'LoopMate-Windows-2.3.4-Portable.exe', 'LoopMate-Store-2.3.4.appx'
  ].map(name => path.join(folder, name))
  files.forEach(file => fs.writeFileSync(file, 'synthetic test artifact'))
  return { folder, files }
}

test('all six artifacts are required before drafting and then publishing', t => {
  const { folder, files } = assets(t)
  const calls = []
  publishRelease(folder, tag, args => calls.push(args))
  assert.deepEqual(calls[0], ['release', 'create', tag, '--verify-tag', '--draft', '--generate-notes', ...files])
  assert.deepEqual(calls[1], ['release', 'edit', tag, '--draft=false'])
})

for (const problem of ['missing', 'empty', 'duplicate']) {
  test(problem + ' asset prevents any release command', t => {
    const { folder, files } = assets(t)
    if (problem === 'missing') fs.unlinkSync(files[0])
    if (problem === 'empty') fs.writeFileSync(files[0], '')
    if (problem === 'duplicate') {
      fs.mkdirSync(path.join(folder, 'duplicate'))
      fs.copyFileSync(files[0], path.join(folder, 'duplicate', path.basename(files[0])))
    }
    assert.throws(() => publishRelease(folder, tag, () => assert.fail('Must not publish')), /Missing, empty or duplicated/)
  })
}

test('draft upload failure must not publish a partial release', t => {
  const { folder } = assets(t)
  const calls = []
  assert.throws(() => publishRelease(folder, tag, args => {
    calls.push(args)
    throw new Error('upload failed')
  }), /upload failed/)
  assert.equal(calls.length, 1)
  assert.ok(calls[0].includes('--draft'))
})

test('non-release tags cannot publish', t => {
  const { folder } = assets(t)
  for (const invalid of ['v2.3', 'v2.3.4-beta', 'v2.3.4oops', '2.3.4', 'v02.3.4']) {
    assert.throws(() => collectReleaseAssets(folder, invalid), /Release tag/)
  }
})

test('version sync uses the exact release tag, not a newer unrelated tag', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'loopmate-version-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  // Avoid inheriting runner checkout metadata or the parent repository's git directory.
  const env = { ...process.env }
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GITHUB_REF_TYPE', 'GITHUB_REF_NAME']) delete env[key]
  const git = (...args) => execFileSync('git', args, { cwd: folder, env, stdio: 'ignore' })
  git('init', '-q')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'user.name', 'Release Test')
  git('config', 'commit.gpgsign', 'false')
  git('commit', '--allow-empty', '-qm', 'first')
  git('tag', 'v1.2.3')
  git('commit', '--allow-empty', '-qm', 'second')
  git('tag', 'v9.0.0')
  git('checkout', '-q', 'v1.2.3')
  fs.mkdirSync(path.join(folder, 'scripts'))
  const file = path.join(folder, 'scripts/sync-version-from-tag.js')
  fs.copyFileSync(path.join(root, 'scripts/sync-version-from-tag.js'), file)
  const manifest = path.join(folder, 'package.json')
  fs.writeFileSync(manifest, JSON.stringify({ type: 'module', version: '1.0.0' }))
  const sync = (refType, ref) => execFileSync(process.execPath, [file], {
    cwd: folder, env: { ...env, GITHUB_REF_TYPE: refType, GITHUB_REF_NAME: ref }, stdio: 'pipe'
  })
  sync('tag', 'v1.2.3')
  assert.equal(JSON.parse(fs.readFileSync(manifest)).version, '1.2.3')
  assert.throws(() => sync('tag', 'v9.0.0'), /does not match/)
  assert.throws(() => sync('tag', 'v1.2.3-beta'), /Release tag/)
  sync('branch', 'main')
  assert.equal(JSON.parse(fs.readFileSync(manifest)).version, '1.2.3')
})

test('media binary digest check rejects changed downloads', () => {
  const { verifyDigest } = require('../../scripts/prepare-media-binaries.cjs')
  const crypto = require('node:crypto')
  const bytes = Buffer.from('synthetic asset')
  const hash = crypto.createHash('sha256').update(bytes).digest('hex')
  assert.doesNotThrow(() => verifyDigest(bytes, hash))
  assert.throws(() => verifyDigest(Buffer.from('changed'), hash), /checksum mismatch/)
})

test('every PR/main quality gate runs real packaged video workflows', () => {
  const smoke = workflow('quality').jobs['native-smoke']
  assert.ok(smoke)
  const build = smoke.steps.findIndex(step => step.run?.includes('electron-builder --mac --dir'))
  const native = smoke.steps.findIndex(step => step.run === 'npm run test:native')
  assert.ok(build >= 0 && native > build)
  assert.ok(smoke.steps[build].run.includes('--publish never'))
  assert.equal(smoke.if, undefined)
  assert.equal(smoke.steps[native]['continue-on-error'], undefined)
})
