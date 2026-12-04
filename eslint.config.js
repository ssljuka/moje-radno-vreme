import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'test-results/', 'playwright-report/', 'src/vendor/'] },
  js.configs.recommended,
  {
    // Kod aplikacije: browser, ES moduli
    files: ['src/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    // Service Worker: klasična skripta (ne modul), globalne promenljive SW-a
    files: ['src/sw.js'],
    languageOptions: { sourceType: 'script', globals: globals.serviceworker },
  },
  {
    // Konfiguracije, testovi i skripte: Node
    files: ['*.config.js', 'tests/**/*.js', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: 'error',
      'prefer-const': 'error',
    },
  },
];
