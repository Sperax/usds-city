import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import globals from 'globals';

/** Files indented with tabs; everything else uses two spaces. Same list as .editorconfig. */
const TABS = ['mcp/**/*.mjs', 'test/brain-client.test.mjs', 'test/bubbles.test.mjs', 'test/share.test.mjs'];

export default [
  // mcp/shared is a copy of shared/, and src/vendor comes unchanged from three.ws.
  { ignores: ['**/node_modules/', 'dist/', 'public/', 'shots/', 'mcp/shared/', 'mcp/.wrangler/', 'src/vendor/'] },
  js.configs.recommended,
  { files: ['src/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['*.js', '{server,scripts,test,mcp}/**/*.mjs'], languageOptions: { globals: globals.node } },
  // page.evaluate() callbacks in the browser checks run in the page.
  { files: ['scripts/*.mjs'], languageOptions: { globals: globals.browser } },
  // Workers have the web's globals, and shared/ runs in both the browser and Node.
  { files: ['mcp/*.mjs', 'shared/**/*.js'], languageOptions: { globals: globals['shared-node-browser'] } },
  // Leaving a key out with { key: _unused, ...rest } is deliberate.
  { rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] } },
  { plugins: { '@stylistic': stylistic }, rules: { '@stylistic/no-tabs': 'error', '@stylistic/no-trailing-spaces': 'error', '@stylistic/eol-last': 'error' } },
  { files: TABS, rules: { '@stylistic/no-tabs': 'off', '@stylistic/indent': ['error', 'tab', { SwitchCase: 1 }] } },
];
