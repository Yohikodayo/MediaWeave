/**
 * @file 整合 TypeScript、Vue 與執行環境的 lint 規則，排除生成檔案。
 */
import js from '@eslint/js';
import ts from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import globals from 'globals';

export default ts.config(
  { ignores: ['node_modules/**', 'out/**', '.vite/**', 'resources/bin/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  ...vue.configs['flat/recommended'],
  { files: ['**/*.{ts,vue,mjs}'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  { files: ['**/*.vue'], languageOptions: { parserOptions: { parser: ts.parser } }, rules: {
    'vue/multi-word-component-names': 'off', 'vue/max-attributes-per-line': 'off',
    'vue/html-self-closing': 'off', 'vue/singleline-html-element-content-newline': 'off'
  } }
);
