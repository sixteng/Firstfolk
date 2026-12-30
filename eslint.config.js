// @ts-check
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Packages whose code runs inside the deterministic simulation.
 * Everything here must give bit-identical results on every machine.
 */
const SIM_CODE = [
  'packages/sim/src/**',
  'packages/world/src/**',
  'packages/time/src/**',
  'packages/seasons/src/**',
  'packages/merchant/src/**',
  'packages/rivals/src/**',
  'packages/production/src/**',
  'packages/pathfinding/src/**',
  'packages/logistics/src/**',
  'packages/population/src/**',
  'packages/resources/src/**',
  'mods/*/src/**',
];

/** Math functions whose results can differ between JS engines. + - * / and Math.sqrt are exact. */
const UNSAFE_MATH = [
  'random',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'exp',
  'expm1',
  'log',
  'log1p',
  'log2',
  'log10',
  'pow',
  'cbrt',
  'hypot',
];

export default tseslint.config(
  { ignores: ['**/.wrangler', '**/node_modules/**', '**/dist/**', '**/coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // three.js stays behind the renderer interface.
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['three', 'three/*'], message: 'Only @game/renderer may import three.js.' }] },
      ],
    },
  },
  {
    // Node entry points (the headless runner).
    files: ['packages/*/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['packages/renderer/src/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    // Determinism rules (see CLAUDE.md).
    files: SIM_CODE,
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...UNSAFE_MATH.map((property) => ({
          object: 'Math',
          property,
          message: 'Not deterministic across engines. Use integer maths, a lookup table, or ctx.rng.',
        })),
      ],
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: 'No wall-clock time in the simulation. Use ctx.tick.' },
        { name: 'performance', message: 'No wall-clock time in the simulation. Use ctx.tick.' },
        { name: 'setTimeout', message: 'The simulation only advances by tick. Use the Time scheduler.' },
        { name: 'setInterval', message: 'The simulation only advances by tick. Use the Time scheduler.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "BinaryExpression[operator='**']",
          message: '** is Math.pow: not deterministic for floats.',
        },
        {
          selector: "AssignmentExpression[operator='**=']",
          message: '** is Math.pow: not deterministic for floats.',
        },
        { selector: 'ForInStatement', message: 'Iterate sorted ids or arrays, never object keys.' },
      ],
    },
  },
);
