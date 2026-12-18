import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // These compiler-oriented rules flag established patterns used here:
      // syncing query/subscription state inside effects and keeping the latest
      // fetcher callback in a ref so query deps stay primitive.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      // Context hooks, chart constants and table helpers are intentionally
      // co-located with their components; HMR still works for the module.
      'react-refresh/only-export-components': 'off',
    },
  },
])
