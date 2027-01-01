import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals'
import { useSettingsStore, AUDIO_QUALITY_PRESETS } from '../store/useSettingsStore'
import type { AudioQualityPreset, FileExtensions } from '../store/useSettingsStore'

const defaults = useSettingsStore.getState()
const extensions = { image: ['.jpg'], video: ['.mp4'], audio: ['.wav'] }
const createApi = () => ({
  getFileExtensions: jest.fn<() => Promise<FileExtensions>>().mockResolvedValue(extensions),
  getAudioQuality: jest.fn<() => Promise<{ quality: string }>>().mockResolvedValue({ quality: 'medium' }),
  getFastMode: jest.fn<() => Promise<{ fastMode: boolean }>>().mockResolvedValue({ fastMode: false }),
  setFileExtensions: jest.fn<(value: FileExtensions) => Promise<{success: boolean}>>().mockResolvedValue({ success: true }),
  setAudioQuality: jest.fn<(value: { quality: AudioQualityPreset }) => Promise<{success: boolean}>>().mockResolvedValue({ success: true }),
  setFastMode: jest.fn<(value: { fastMode: boolean }) => Promise<{success: boolean}>>().mockResolvedValue({ success: true })
})
let api: ReturnType<typeof createApi>
function setApi(value: object) {
  global.window = { electronAPI: value } as unknown as Window & typeof globalThis
}
const state = () => useSettingsStore.getState()

describe('useSettingsStore', () => {
  beforeEach(() => {
    api = createApi()
    setApi(api)
    useSettingsStore.setState({ fileExtensions: defaults.fileExtensions, audioQuality: defaults.audioQuality,
      fastMode: defaults.fastMode, isLoading: false, error: null })
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => { jest.restoreAllMocks() })

  it('loads all persisted settings and keeps analytics consent out of the store', async () => {
    const loading = state().loadSettings()
    expect(state().isLoading).toBe(true)
    await loading
    expect(state()).toMatchObject({ fileExtensions: extensions, audioQuality: 'medium', fastMode: false, isLoading: false, error: null })
    expect(state().getAudioQualityConfig()).toEqual(AUDIO_QUALITY_PRESETS.medium)
    for (const property of ['analyticsConsent', 'hasSeenConsentModal', 'setAnalyticsConsent', 'markConsentModalAsSeen']) {
      expect(state()).not.toHaveProperty(property)
    }
  })
  it('allows the renderer to load defaults without a native bridge', async () => {
    setApi({})
    await state().loadSettings()
    expect(state()).toMatchObject({ audioQuality: 'high', fastMode: true, isLoading: false, error: null })
  })
  it('uses defaults when IPC returns corrupt settings and reports an error', async () => {
    api.getFileExtensions.mockResolvedValueOnce({ ...extensions, audio: [] })
    api.getAudioQuality.mockResolvedValueOnce({ quality: 'broken' })
    api.getFastMode.mockResolvedValueOnce({ fastMode: 'unexpected' as unknown as boolean })
    await state().loadSettings()
    expect(state()).toMatchObject({ fileExtensions: defaults.fileExtensions, audioQuality: 'high', fastMode: true, isLoading: false })
    expect(state().error).toBeTruthy()
    state().clearError()
    expect(state().error).toBeNull()
  })
  it('waits for all reads even if one fails early', async () => {
    let resolve!: (value: { fastMode: boolean }) => void
    api.getAudioQuality.mockRejectedValueOnce(new Error('offline'))
    api.getFastMode.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    const loading = state().loadSettings()
    await Promise.resolve()
    expect(state().isLoading).toBe(true)
    resolve({ fastMode: false })
    await loading
    expect(state()).toMatchObject({ error: 'offline', audioQuality: 'high', fastMode: false, isLoading: false })
  })
  it('saves canonical values and applies all three only on success', async () => {
    await state().saveFileExtensions({ image: ['PNG', '.png'], video: ['MP4'], audio: ['.wav'] })
    expect(api.setFileExtensions).toHaveBeenCalledWith({ image: ['.png'], video: ['.mp4'], audio: ['.wav'] })
    expect(state().fileExtensions.image).toEqual(['.png'])
    await state().saveAudioQuality('studio')
    await state().saveFastMode(false)
    expect(state()).toMatchObject({ audioQuality: 'studio', fastMode: false, isLoading: false, error: null })
    expect(state().getAudioQualityConfig()).toEqual(AUDIO_QUALITY_PRESETS.studio)
  })
  it('does not change locally stored preferences when the main process rejects a save', async () => {
    api.setFileExtensions.mockResolvedValueOnce({ success: false })
    api.setAudioQuality.mockResolvedValueOnce({ success: false })
    api.setFastMode.mockResolvedValueOnce({ success: false })
    await expect(state().saveFileExtensions(extensions)).rejects.toThrow()
    await expect(state().saveAudioQuality('studio')).rejects.toThrow()
    await expect(state().saveFastMode(false)).rejects.toThrow()
    expect(state()).toMatchObject({ fileExtensions: defaults.fileExtensions, audioQuality: 'high', fastMode: true, isLoading: false })
    expect(state().error).toBeTruthy()
  })
  it('rejects malformed save arguments before sending IPC', async () => {
    await expect(state().saveFileExtensions({ ...extensions, audio: [] })).rejects.toThrow()
    await expect(state().saveAudioQuality('invalid' as AudioQualityPreset)).rejects.toThrow()
    await expect(state().saveFastMode('false' as unknown as boolean)).rejects.toThrow()
    expect(api.setFileExtensions).not.toHaveBeenCalled()
    expect(api.setAudioQuality).not.toHaveBeenCalled()
    expect(api.setFastMode).not.toHaveBeenCalled()
  })
  it('rejects missing native save APIs and clears loading', async () => {
    setApi({})
    await expect(state().saveFileExtensions(extensions)).rejects.toThrow('Electron API not available')
    await expect(state().saveAudioQuality('low')).rejects.toThrow('Electron API not available')
    await expect(state().saveFastMode(false)).rejects.toThrow('Electron API not available')
    expect(state().isLoading).toBe(false)
  })
  it('resets via IPC and holds loading until every write settles', async () => {
    await state().loadSettings()
    let resolve!: (value: { success: boolean }) => void
    api.setFastMode.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    const reset = state().resetToDefaults()
    await Promise.resolve()
    expect(state().isLoading).toBe(true)
    resolve({ success: true })
    await reset
    expect(state()).toMatchObject({ fileExtensions: defaults.fileExtensions, audioQuality: 'high', fastMode: true, isLoading: false, error: null })
  })
  it('reports a failed reset only after all writes have settled', async () => {
    api.setAudioQuality.mockRejectedValueOnce(new Error('disk error'))
    let resolve!: (value: { success: boolean }) => void
    api.setFastMode.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    const reset = state().resetToDefaults()
    await Promise.resolve()
    expect(state().isLoading).toBe(true)
    resolve({ success: true })
    await expect(reset).rejects.toThrow('disk error')
    expect(state()).toMatchObject({ isLoading: false, error: 'disk error' })
  })
})
