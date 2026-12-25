import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['node_modules/**', 'dist/**', 'build/**', 'coverage/**', '.agents/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-check': false,
          'ts-expect-error': 'allow-with-description',
        },
      ],
      'no-empty': 'error',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // Headless-Engine & Daten: kein PixiJS, kein React, kein Math.random()
    files: ['src/engine/**/*.{ts,tsx}', 'src/data/**/*.{ts,tsx}', 'src/contracts/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'pixi.js', message: 'Engine/Data/Contracts müssen headless bleiben (kein PixiJS).' },
            { name: 'react', message: 'Engine/Data/Contracts müssen headless bleiben (kein React).' },
            { name: 'react-dom', message: 'Engine/Data/Contracts müssen headless bleiben (kein ReactDOM).' },
          ],
          patterns: [
            {
              group: ['../minigames/*', '../../minigames/*', '*/minigames/*'],
              message: 'Engine/Data/Contracts dürfen nicht in Minispiel-Module importieren.',
            },
            {
              group: ['../ui/*', '../../ui/*', '*/ui/*'],
              message: 'Engine/Data/Contracts dürfen nicht in UI-Module importieren.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Kein Math.random() in Engine/Data/Contracts — nutze createRng(seed) aus src/engine/rng.ts.',
        },
      ],
    },
  },
  {
    // UI darf nicht direkt in Minispiel-Interna greifen (nur über Engine/Contracts)
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../minigames/*/*', '../../minigames/*/*', '*/minigames/*/*'],
              message: 'UI darf nicht auf Minispiel-Interna zugreifen; nutze MinigameModule-Vertrag.',
            },
          ],
        },
      ],
    },
  },
);
