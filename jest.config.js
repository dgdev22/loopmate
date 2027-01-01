/** @type {import('jest').Config} */
export default {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src/__tests__'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1'
  },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      tsconfig: {
        esModuleInterop: true,
        allowSyntheticDefaultImports: true
      }
    }]
  },
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/main.tsx',
    '!src/vite-env.d.ts',
    'electron/utils/creatorPro.ts',
    'electron/utils/creatorAudio.ts',
    'electron/utils/creatorPublish.ts',
    'electron/utils/videoAnalysis.ts'
  ],
  // Critical workflows must not silently lose coverage as the app grows.
  // These gates are intentionally scoped to tested business boundaries, not
  // a misleading global percentage that would hide low-coverage modules.
  coverageThreshold: {
    './electron/utils/videoAnalysis.ts': { statements: 85, branches: 70, functions: 90, lines: 85 },
    './electron/utils/creatorAudio.ts': { statements: 90, branches: 80, functions: 90, lines: 90 },
    './electron/utils/creatorPro.ts': { statements: 90, branches: 80, functions: 90, lines: 95 },
    './electron/utils/creatorPublish.ts': { statements: 95, branches: 90, functions: 95, lines: 95 },
    './src/lib/publishKit.ts': { statements: 95, branches: 90, functions: 95, lines: 95 },
    './src/lib/queueState.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
    './src/lib/loopDuration.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
    './src/lib/settingsValidation.ts': { statements: 95, branches: 95, functions: 95, lines: 95 },
    './src/hooks/useHistory.ts': { statements: 95, branches: 90, functions: 95, lines: 95 },
    './src/store/useSettingsStore.ts': { statements: 90, branches: 80, functions: 90, lines: 95 }
  },
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html', 'json', 'json-summary']
}
