import { describe, expect, it } from '@jest/globals'
import fs from 'node:fs'
import path from 'node:path'

// Guard new creator workflows from untranslated or missing dynamic keys.
const locales = ['en', 'ko', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'ru', 'hi', 'ar', 'id', 'vi', 'th', 'it']
function read(locale: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '../locales', locale + '.json'), 'utf8'))
}
function leaves(value: unknown, prefix: string): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.assign({}, ...Object.entries(value).map(([key, child]) => leaves(child, prefix + '.' + key)))
  }
  throw new Error('Invalid localized value: ' + prefix)
}
const english = read('en')
const reference = { ...leaves(english.creator, 'creator'), ...leaves(english.publish, 'publish') }
const tokens = (s: string): string[] => (s.match(/{{\s*[^}]+\s*}}/g) ?? []).map(x => x.replace(/\s/g, '')).sort()

describe('creator translations', () => {
  it.each(locales)('%s has the same creator and publishing keys and interpolation tokens', locale => {
    const localized = read(locale)
    const actual = { ...leaves(localized.creator, 'creator'), ...leaves(localized.publish, 'publish') }
    expect(Object.keys(actual).sort()).toEqual(Object.keys(reference).sort())
    for (const key of Object.keys(reference)) {
      expect(actual[key].trim()).not.toBe('')
      expect(tokens(actual[key])).toEqual(tokens(reference[key]))
    }
  })
})
