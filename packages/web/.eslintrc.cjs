module.exports = {
  root: true,
  env: { browser: true, es2022: true, node: true },
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } },
  plugins: ['@typescript-eslint'],
  ignorePatterns: ['dist/', 'node_modules/'],
  rules: {
    'no-debugger': 'error',
    'no-constant-condition': 'error',
    'no-duplicate-imports': 'error',
    '@typescript-eslint/no-unused-vars': 'warn',
  },
}
