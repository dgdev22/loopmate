const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { loadFunctions, loadHandler } = require('./helpers.cjs')

function fixture(t, shell = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loopmate-file-actions-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, '영상.mp4')
  fs.writeFileSync(file, 'completed video')
  const calls = []
  const context = vm.createContext({ fs, path,
    log: { error() {} },
    shell: {
      openPath: async value => { calls.push(value); return '' },
      showItemInFolder: value => calls.push(value),
      ...shell
    }
  })
  loadFunctions('electron/utils/fsSafe.ts', ['isExistingFile'], context)
  return { context, file, dir, calls }
}

for (const channel of ['file:open', 'file:reveal']) {
  test(`${channel}: dispatches an existing file`, async t => {
    const f = fixture(t)
    const handler = loadHandler(channel, f.context)
    assert.equal((await handler(null, f.file)).success, true)
    assert.deepEqual(f.calls, [f.file])
  })

  test(`${channel}: rejects missing files, directories, relative paths and invalid input`, async t => {
    const f = fixture(t)
    const handler = loadHandler(channel, f.context)
    for (const invalid of [path.join(f.dir, 'missing.mp4'), f.dir, 'relative.mp4', '', null, 123]) {
      const result = await handler(null, invalid)
      assert.equal(result.success, false)
      assert.equal(result.error, 'not-found')
    }
    assert.deepEqual(f.calls, [])
  })
}

test('file:open handles Electron openPath returning an error string', async t => {
  const f = fixture(t, { openPath: async () => 'No application is associated with this file' })
  const result = await loadHandler('file:open', f.context)(null, f.file)
  assert.equal(result.success, false)
  assert.equal(result.error, 'open-failed')
})

for (const [channel, method, error] of [
  ['file:open', 'openPath', 'open-failed'],
  ['file:reveal', 'showItemInFolder', 'reveal-failed']
]) {
  test(`${channel}: reports shell exceptions without exposing native details`, async t => {
    const f = fixture(t, { [method]: () => { throw new Error('/private/native/error') } })
    const result = await loadHandler(channel, f.context)(null, f.file)
    assert.equal(result.success, false)
    assert.equal(result.error, error)
    assert.ok(!JSON.stringify(result).includes('/private'))
  })
}

for (const failure of [null, 'copy', 'rename']) {
  test(`thumbnail replacement ${failure ? `survives ${failure} failure` : 'keeps the final file and cleans staging'}`, t => {
    const f = fixture(t)
    const sourceDir = path.join(f.dir, 'os-temp')
    fs.mkdirSync(sourceDir)
    const source = path.join(sourceDir, 'thumbnail-version.mp4')
    fs.writeFileSync(source, 'video with thumbnail')
    f.context.fs = {
      ...fs,
      copyFileSync: (...args) => {
        if (failure === 'copy') throw new Error('copy failed')
        return fs.copyFileSync(...args)
      },
      renameSync: (from, to) => {
        if (from === source) throw Object.assign(new Error('different volume'), { code: 'EXDEV' })
        assert.equal(path.dirname(path.dirname(from)), path.dirname(to))
        if (failure === 'rename') throw new Error('rename failed')
        return fs.renameSync(from, to)
      }
    }
    loadFunctions('electron/utils/fsSafe.ts', ['replaceFileFromTempSync', 'safeRmSync'], f.context)
    vm.runInContext('const DEFAULT_MAX_RETRIES = 6; const DEFAULT_RETRY_DELAY_MS = 150', f.context)
    if (failure) assert.throws(() => f.context.replaceFileFromTempSync(source, f.file), /failed/)
    else f.context.replaceFileFromTempSync(source, f.file)
    assert.equal(fs.readFileSync(f.file, 'utf8'), failure ? 'completed video' : 'video with thumbnail')
    assert.deepEqual(fs.readdirSync(f.dir).sort(), ['os-temp', '영상.mp4'].sort())
  })
}

test('thumbnail replacement on the same volume avoids copying a large video', t => {
  const f = fixture(t)
  const source = path.join(f.dir, 'with-thumbnail.mp4')
  fs.writeFileSync(source, 'with thumbnail')
  f.context.fs = { ...fs, copyFileSync: () => { throw new Error('unexpected copy') } }
  loadFunctions('electron/utils/fsSafe.ts', ['replaceFileFromTempSync'], f.context)
  f.context.replaceFileFromTempSync(source, f.file)
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'with thumbnail')
  assert.equal(fs.existsSync(source), false)
})

test('a locked destination is kept intact and the replacement error is reported', t => {
  const f = fixture(t)
  const source = path.join(f.dir, 'with-thumbnail.mp4')
  fs.writeFileSync(source, 'with thumbnail')
  f.context.fs = { ...fs, renameSync: () => { throw Object.assign(new Error('locked'), { code: 'EPERM' }) } }
  loadFunctions('electron/utils/fsSafe.ts', ['replaceFileFromTempSync'], f.context)
  assert.throws(() => f.context.replaceFileFromTempSync(source, f.file), /locked/)
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'completed video')
  assert.equal(fs.existsSync(source), true)
})
