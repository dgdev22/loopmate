const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { root, evaluate } = require('./helpers.cjs')

function configuration(env = {}) {
  const exports = {}
  const context = vm.createContext({
    exports,
    process: { env },
    require: name => {
      assert.equal(name, '@playwright/test')
      return { defineConfig: config => config, devices: { 'Desktop Chrome': { browserName: 'chromium' } } }
    }
  })
  evaluate(fs.readFileSync(path.join(root, 'playwright.config.ts'), 'utf8'), context)
  return exports.default
}

test('local browser tests do not require the optional video recorder', () => {
  const config = configuration({ PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: '/custom/chrome' })
  assert.equal(config.use.video, 'off')
  assert.equal(config.use.launchOptions.executablePath, '/custom/chrome')
})

test('screenshots and traces are kept on the first local failure without retries', () => {
  const config = configuration()
  assert.equal(config.retries, 0)
  assert.equal(config.use.screenshot, 'only-on-failure')
  assert.equal(config.use.trace, 'retain-on-failure')
})

test('video can be explicitly enabled where Playwright FFmpeg is installed', () => {
  assert.equal(configuration({ PLAYWRIGHT_RECORD_VIDEO: '1', CI: '1' }).use.video, 'retain-on-failure')
  assert.equal(configuration({ PLAYWRIGHT_RECORD_VIDEO: '0' }).use.video, 'off')
})
