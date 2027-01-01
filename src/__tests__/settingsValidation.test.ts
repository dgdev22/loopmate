import { describe, expect, it } from '@jest/globals'
import { isAudioQualityPreset, normalizeFileExtensions } from '../lib/settingsValidation'

describe('shared settings validation', () => {
  it('canonicalizes and deduplicates extensions without mutating input', () => {
    const input = { image: [' JPG ', '.jpg', '.PNG', 'bad/name'], video: ['MP4'], audio: ['.MP3', ' m4a '] }
    const before = JSON.stringify(input)
    expect(normalizeFileExtensions(input)).toEqual({ image: ['.jpg', '.png'], video: ['.mp4'], audio: ['.mp3', '.m4a'] })
    expect(JSON.stringify(input)).toBe(before)
  })
  it('rejects corrupted or empty categories', () => {
    const valid = { image: ['.png'], video: ['.mp4'], audio: ['.mp3'] }
    for (const value of [null, [], 5, {}, { ...valid, image: 1 }, { ...valid, video: [1] },
      { ...valid, audio: [] }, { ...valid, audio: ['../'] }, { ...valid, audio: Array(257).fill('mp3') }]) {
      expect(() => normalizeFileExtensions(value)).toThrow()
    }
  })
  it('recognizes the supported preset values only', () => {
    for (const value of ['low', 'medium', 'high', 'studio']) expect(isAudioQualityPreset(value)).toBe(true)
    for (const value of ['other', '', null, 4]) expect(isAudioQualityPreset(value)).toBe(false)
  })
})
