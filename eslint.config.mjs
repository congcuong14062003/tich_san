import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/.next/**', '**/next-env.d.ts', '.local/**', 'apps/mobile/.expo/**', 'apps/mobile/android/**', 'apps/mobile/ios/**'] },
  { files: ['**/*.{ts,tsx}'], extends: [eslint.configs.recommended, ...tseslint.configs.recommended] },
);
