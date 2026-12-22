import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      'apps/api/drizzle/**',
      'apps/api/bundle/app.mjs',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // CLAUDE.md non-negotiable: no `any`
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: [
      'apps/api/**/*.ts',
      'packages/types/**/*.ts',
      'apps/miniapp/vite.config.ts',
      // Operator scripts, run with `node` — Buffer, process and console are
      // theirs by right. Listed rather than exempted: the ignore block above
      // says plain-JS scripts should be linted, not silently skipped.
      'apps/miniapp/scripts/**/*.mjs',
      'apps/api/{scripts/**/*,*.config}.mjs',
      // Linted by the root `check:lint`, since no workspace holds them.
      '.claude/hooks/**/*.mjs',
      '.github/scripts/**/*.mjs',
      'scripts/**/*.mjs',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    // A promise nobody awaits or catches fails silently: in a route it is an
    // unhandled rejection, which ends the process. Needs type information, so
    // it covers what each app's tsconfig includes.
    files: ['apps/api/{src,api}/**/*.ts', 'apps/miniapp/src/**/*.{ts,tsx}'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    files: ['apps/miniapp/**/*.{ts,tsx}'],
    plugins: { react, 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    // Not 'detect': eslint-plugin-react 7.37.5 detects through
    // context.getFilename, which ESLint 10 removed, and every react/* rule
    // then throws. Raise this with React's major/minor.
    settings: { react: { version: '19.3' } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat['jsx-runtime'].rules,
      ...reactHooks.configs['recommended-latest'].rules,
      'react/prop-types': 'off', // TypeScript covers prop validation
    },
  },
)
