import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'

export default tseslint.config(
  { ignores: ['out/**', 'dist/**', 'coverage/**', 'node_modules/**', '.agents/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['src/**/*.ts', 'src/**/*.tsx', '*.ts'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  { files: ['scripts/**/*.{js,mjs}', '*.mjs'], languageOptions: { globals: globals.node } },
  { files: ['devtools/ui-inspector/**/*.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } }
)
