// @ts-check
import eslint from '@eslint/js';
import angular from 'angular-eslint';
import prettier from 'eslint-config-prettier';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    '**/dist/',
    '**/coverage/',
    '**/.angular/',
    '**/.wrangler/',
    'apps/api/worker-configuration.d.ts',
    'private/',
  ]),
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['apps/web/**/*.ts'],
    extends: [angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      // Un componente sin lógica, como el raíz, es una clase vacía con decorador.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'oht', style: 'camelCase' },
      ],
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'oht', style: 'kebab-case' },
      ],
    },
  },
  {
    // Los leads inventados y el modo demo nunca entran en lo que se publica. Solo los importan
    // el demo (src/main.demo.ts y src/app/demo) y los scripts de la API.
    files: ['apps/**/*.ts', 'packages/**/*.ts'],
    ignores: [
      'apps/web/src/main.demo.ts',
      'apps/web/src/app/demo/**',
      'apps/web/scripts/**',
      'apps/api/scripts/**',
      'packages/shared/src/fake-leads.ts',
    ],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/demo/**', '**/demo', '@oht/shared/fake-leads', '**/fake-leads*'],
              message: 'Solo el modo demo y los scripts usan datos inventados.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
  },
  prettier,
);
