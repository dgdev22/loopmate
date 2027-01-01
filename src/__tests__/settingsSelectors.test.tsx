/** @jest-environment jsdom */
import { afterEach, describe, expect, it } from '@jest/globals'
import { act, renderHook } from '@testing-library/react'
import {
  AUDIO_QUALITY_PRESETS, useAudioQuality, useAudioQualityConfig, useFastMode,
  useFileExtensions, useSettingsError, useSettingsLoading, useSettingsStore
} from '../store/useSettingsStore'

const initial = useSettingsStore.getState()
afterEach(() => {
  useSettingsStore.setState({
    fileExtensions: initial.fileExtensions, audioQuality: initial.audioQuality,
    fastMode: initial.fastMode, error: initial.error, isLoading: initial.isLoading
  })
})

describe('settings selector hooks', () => {
  it('updates subscribers as settings, error and loading change', () => {
    const { result } = renderHook(() => ({
      extensions: useFileExtensions(), quality: useAudioQuality(), config: useAudioQualityConfig(),
      fast: useFastMode(), error: useSettingsError(), loading: useSettingsLoading()
    }))
    expect(result.current).toMatchObject({ quality: 'high', config: AUDIO_QUALITY_PRESETS.high, fast: true, error: null, loading: false })
    const extensions = { image: ['.png'], video: ['.mp4'], audio: ['.wav'] }
    act(() => useSettingsStore.setState({ fileExtensions: extensions, audioQuality: 'studio', fastMode: false, error: 'disk', isLoading: true }))
    expect(result.current).toEqual({ extensions, quality: 'studio', config: AUDIO_QUALITY_PRESETS.studio, fast: false, error: 'disk', loading: true })
  })
})
