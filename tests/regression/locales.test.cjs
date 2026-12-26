const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { root } = require('./helpers.cjs')

test('all 15 languages include labels and feedback for saved file actions', () => {
  const directory = path.join(root, 'src/locales')
  const locales = fs.readdirSync(directory).filter(name => name.endsWith('.json'))
  assert.equal(locales.length, 15)
  for (const locale of locales) {
    const data = JSON.parse(fs.readFileSync(path.join(directory, locale), 'utf8'))
    for (const key of [
      'buttons.openFile', 'buttons.showInFolder', 'job.savedLocation',
      'errors.outputFileMissing', 'errors.openFileFailed', 'errors.revealFileFailed'
    ]) {
      const value = key.split('.').reduce((value, part) => value?.[part], data)
      assert.equal(typeof value, 'string', `${locale}: ${key}`)
      assert.ok(value.trim().length > 0, `${locale}: ${key} is empty`)
    }
  }
})

test('all languages have localized trim, duration, and reorder controls', () => {
  const directory = path.join(root, 'src/locales')
  const keys = Object.keys(JSON.parse(fs.readFileSync(path.join(directory, 'en.json'), 'utf8')).trim)
  assert.ok(keys.length >= 14)
  for (const locale of fs.readdirSync(directory).filter(name => name.endsWith('.json'))) {
    const { trim } = JSON.parse(fs.readFileSync(path.join(directory, locale), 'utf8'))
    for (const key of keys) assert.ok(typeof trim?.[key] === 'string' && trim[key].trim(), locale + ': ' + key)
    assert.ok(trim.secondsValue.includes('{{value}}'), locale + ': duration placeholder')
  }
})

test('all 15 languages localize the music-first length and video tools controls', () => {
  const directory = path.join(root, 'src/locales')
  const keys = Object.keys(JSON.parse(fs.readFileSync(path.join(directory, 'en.json'), 'utf8')).playlist)
  assert.ok(keys.length >= 17)
  for (const locale of fs.readdirSync(directory).filter(name => name.endsWith('.json'))) {
    const { playlist } = JSON.parse(fs.readFileSync(path.join(directory, locale), 'utf8'))
    for (const key of keys) assert.ok(typeof playlist?.[key] === 'string' && playlist[key].trim(), locale + ': ' + key)
    assert.ok(playlist.hours.includes('{{count}}'))
    assert.ok(playlist.cycles.includes('{{count}}'))
  }
})
