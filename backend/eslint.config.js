// ESLint (flat config). CommonJS + Node 런타임, 테스트는 node:test.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      // `_`로 시작하는 인자는 일부러 받는 것(Express 에러 핸들러의 _next 등)
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
];
