const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { root, evaluate } = require('./helpers.cjs')

function bridge() {
  let api
  const calls = []
  const result = { success: false, error: 'not-found' }
  const context = vm.createContext({
    exports: {},
    require: name => {
      assert.equal(name, 'electron')
      return {
        contextBridge: { exposeInMainWorld: (name, surface) => {
          assert.equal(name, 'electronAPI')
          api = surface
        } },
        ipcRenderer: { invoke: async (...args) => { calls.push(args); return result } }
      }
    }
  })
  evaluate(fs.readFileSync(path.join(root, 'electron/preload.ts'), 'utf8'), context)
  return { api, calls, result }
}

for (const [method, channel] of [['openFile', 'file:open'], ['revealFile', 'file:reveal']]) {
  test(`preload ${method} forwards the exact path and preserves error feedback`, async () => {
    const f = bridge()
    const file = path.join(osTempRoot(), '음악', 'playlist.mp4')
    assert.equal(await f.api[method](file), f.result)
    assert.deepEqual(f.calls, [[channel, file]])
  })
}

function osTempRoot() {
  return require('node:os').tmpdir()
}

test('preload keeps unrestricted IPC invocation outside the renderer API', () => {
  const { api } = bridge()
  assert.equal(api.ipcRenderer, undefined)
  assert.equal(api.invoke, undefined)
})

test('trim IPC exposes only the expected range and input path', async () => {
  const f = bridge()
  const inputPath = path.join(osTempRoot(), 'clip.mp4')
  await f.api.getTrimDuration(inputPath)
  await f.api.trimVideo({ inputPath, start: 1.25, end: 2.75 })
  assert.deepEqual(f.calls, [
    ['video:trim-duration', inputPath],
    ['video:trim', { inputPath, start: 1.25, end: 2.75 }]
  ])
})
