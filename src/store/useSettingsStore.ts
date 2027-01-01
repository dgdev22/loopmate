import { create } from 'zustand'
import { isAudioQualityPreset, normalizeFileExtensions } from '../lib/settingsValidation'
import type { AudioQualityPreset, FileExtensions } from '../lib/settingsValidation'
export type { AudioQualityPreset, FileExtensions } from '../lib/settingsValidation'

/**
 * Settings Store for managing user preferences
 * Uses Zustand for state management with electron-store persistence via IPC
 */

// Note: window.electronAPI is typed globally in src/types/electronAPI.d.ts

export interface AudioQualityConfig {
  preset: AudioQualityPreset
  codec: string
  bitrate: string
  sampleRate: string
}

export const AUDIO_QUALITY_PRESETS: Record<AudioQualityPreset, AudioQualityConfig> = {
  low: {
    preset: 'low',
    codec: 'aac',
    bitrate: '128k',
    sampleRate: '44100'
  },
  medium: {
    preset: 'medium',
    codec: 'aac',
    bitrate: '192k',
    sampleRate: '44100'
  },
  high: {
    preset: 'high',
    codec: 'aac',
    bitrate: '256k',
    sampleRate: '48000'
  },
  studio: {
    preset: 'studio',
    codec: 'aac',
    bitrate: '320k',
    sampleRate: '48000'
  }
}

// Default settings constants
const DEFAULT_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']
const DEFAULT_VIDEO_EXTENSIONS = ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.flv', '.wmv']
const DEFAULT_AUDIO_EXTENSIONS = ['.mp3', '.wav', '.aac', '.ogg', '.flac', '.m4a', '.wma', '.opus', '.aiff', '.aif', '.alac']
const DEFAULT_AUDIO_QUALITY: AudioQualityPreset = 'high'

const DEFAULT_FILE_EXTENSIONS: FileExtensions = {
  image: DEFAULT_IMAGE_EXTENSIONS,
  video: DEFAULT_VIDEO_EXTENSIONS,
  audio: DEFAULT_AUDIO_EXTENSIONS
}

export interface SettingsState {
  // State
  fileExtensions: FileExtensions
  audioQuality: AudioQualityPreset
  fastMode: boolean
  error: string | null
  isLoading: boolean

  // Actions
  loadSettings: () => Promise<void>
  loadFileExtensions: () => Promise<void>
  saveFileExtensions: (extensions: FileExtensions) => Promise<void>
  loadAudioQuality: () => Promise<void>
  saveAudioQuality: (quality: AudioQualityPreset) => Promise<void>
  loadFastMode: () => Promise<void>
  saveFastMode: (fastMode: boolean) => Promise<void>

  // Helpers
  getAudioQualityConfig: () => AudioQualityConfig
  resetToDefaults: () => Promise<void>
  clearError: () => void
}

async function waitForAll(operations: Promise<void>[]): Promise<void> {
  const result = await Promise.allSettled(operations)
  const failed = result.find(item => item.status === 'rejected')
  if (failed?.status === 'rejected') throw failed.reason
}

export const useSettingsStore = create<SettingsState>((set, get) => {
  let pending = 0
  function begin() {
    pending++
    set({ isLoading: true, error: null })
  }
  function end() {
    pending--
    set({ isLoading: pending > 0 })
  }
  return ({
  // Initial state
  fileExtensions: DEFAULT_FILE_EXTENSIONS,
  audioQuality: DEFAULT_AUDIO_QUALITY,
  fastMode: true, // Default to Fast Mode for best performance
  error: null,
  isLoading: false,

  /**
   * Load all settings from electron-store
   */
  loadSettings: async (): Promise<void> => {
    begin()
    try {
      await waitForAll([
        get().loadFileExtensions(),
        get().loadAudioQuality(),
        get().loadFastMode()
      ])
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to load settings'
      set({ error: errorMessage })
      console.error('Failed to load settings:', error)
    } finally { end() }
  },

  /**
   * Load file extensions from electron-store
   */
  loadFileExtensions: async (): Promise<void> => {
    try {
      if (window.electronAPI?.getFileExtensions) {
        const extensions = normalizeFileExtensions(await window.electronAPI.getFileExtensions())
        set({ fileExtensions: extensions })
      } else {
        console.warn('Electron API not available, using default file extensions')
      }
    } catch (error) {
      console.error('Failed to load file extensions:', error)
      // Fallback to defaults on error
      set({ fileExtensions: normalizeFileExtensions(DEFAULT_FILE_EXTENSIONS) })
      throw error
    }
  },

  /**
   * Save file extensions to electron-store
   */
  saveFileExtensions: async (extensions: FileExtensions): Promise<void> => {
    begin()
    try {
      if (window.electronAPI?.setFileExtensions) {
        const normalized = normalizeFileExtensions(extensions)
        const result = await window.electronAPI.setFileExtensions(normalized)
        if (!result.success) throw new Error('Failed to save file extensions')
        set({ fileExtensions: normalized })
      } else {
        throw new Error('Electron API not available')
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to save file extensions'
      set({ error: errorMessage })
      console.error('Failed to save file extensions:', error)
      throw error
    } finally { end() }
  },

  /**
   * Load audio quality from electron-store
   */
  loadAudioQuality: async (): Promise<void> => {
    try {
      if (window.electronAPI?.getAudioQuality) {
        const result = await window.electronAPI.getAudioQuality()
        if (!isAudioQualityPreset(result.quality)) throw new Error('Invalid stored audio quality')
        set({ audioQuality: result.quality })
      } else {
        console.warn('Electron API not available, using default audio quality')
      }
    } catch (error) {
      console.error('Failed to load audio quality:', error)
      // Fallback to default on error
      set({ audioQuality: DEFAULT_AUDIO_QUALITY })
      throw error
    }
  },

  /**
   * Save audio quality to electron-store
   */
  saveAudioQuality: async (quality: AudioQualityPreset): Promise<void> => {
    begin()
    try {
      if (window.electronAPI?.setAudioQuality) {
        if (!isAudioQualityPreset(quality)) throw new Error('Invalid audio quality')
        const result = await window.electronAPI.setAudioQuality({ quality })
        if (!result.success) throw new Error('Failed to save audio quality')
        set({ audioQuality: quality })
      } else {
        throw new Error('Electron API not available')
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to save audio quality'
      set({ error: errorMessage })
      console.error('Failed to save audio quality:', error)
      throw error
    } finally { end() }
  },

  /**
   * Load fast mode setting from electron-store
   */
  loadFastMode: async (): Promise<void> => {
    try {
      if (window.electronAPI?.getFastMode) {
        const result = await window.electronAPI.getFastMode()
        if (typeof result.fastMode !== 'boolean') throw new Error('Invalid stored fast mode')
        set({ fastMode: result.fastMode })
      } else {
        console.warn('Electron API not available, using default fast mode')
      }
    } catch (error) {
      console.error('Failed to load fast mode:', error)
      // Fallback to default on error
      set({ fastMode: true })
      throw error
    }
  },

  /**
   * Save fast mode setting to electron-store
   */
  saveFastMode: async (fastMode: boolean): Promise<void> => {
    begin()
    try {
      if (window.electronAPI?.setFastMode) {
        if (typeof fastMode !== 'boolean') throw new Error('Invalid fast mode')
        const result = await window.electronAPI.setFastMode({ fastMode })
        if (!result.success) throw new Error('Failed to save fast mode')
        set({ fastMode })
      } else {
        throw new Error('Electron API not available')
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to save fast mode'
      set({ error: errorMessage })
      console.error('Failed to save fast mode:', error)
      throw error
    } finally { end() }
  },

  /**
   * Get the current audio quality configuration
   */
  getAudioQualityConfig: (): AudioQualityConfig => {
    return AUDIO_QUALITY_PRESETS[get().audioQuality] ?? AUDIO_QUALITY_PRESETS.high
  },

  /**
   * Reset all settings to default values
   */
  resetToDefaults: async (): Promise<void> => {
    begin()
    try {
      await waitForAll([
        get().saveFileExtensions(DEFAULT_FILE_EXTENSIONS),
        get().saveAudioQuality(DEFAULT_AUDIO_QUALITY),
        get().saveFastMode(true)
      ])
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to reset settings'
      set({ error: errorMessage })
      console.error('Failed to reset settings:', error)
      throw error
    } finally { end() }
  },

  /**
   * Clear error state
   */
  clearError: (): void => {
    set({ error: null })
  }
  })
})

// Selector hooks for optimized re-renders
export const useFileExtensions = () => useSettingsStore(state => state.fileExtensions)
export const useAudioQuality = () => useSettingsStore(state => state.audioQuality)
export const useAudioQualityConfig = () => useSettingsStore(state => state.getAudioQualityConfig())
export const useFastMode = () => useSettingsStore(state => state.fastMode)
export const useSettingsError = () => useSettingsStore(state => state.error)
export const useSettingsLoading = () => useSettingsStore(state => state.isLoading)