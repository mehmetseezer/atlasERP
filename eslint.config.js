// @ts-check
/**
 * Lint (PDF 10.2 adım 1). Mimari sınırlar dependency-cruiser'dadır
 * (arch:check); burada kod kalitesi ve PDF 7.6 ham SQL yasağının
 * modül tarafı denetlenir.
 */
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      'apps/server/public/**',
      'apps/server/.adonisjs/**',
      'tools/dependency-cruiser/fixtures/**',
      'packages/ui/**',
      // Tasarlanan sayfaların tarayıcı betikleri; yazımını builder denetler
      'addons/*/resources/pages/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-explicit-any': 'error',
      eqeqeq: ['error', 'always'],
      // Kapanışların atamadan önce okuduğu let'ler (örn. runtime referansı) const yapılamaz
      'prefer-const': ['error', { ignoreReadBeforeAssign: true }],
      // AdonisJS tip genişletme kalıbı: interface X extends Y {}
      '@typescript-eslint/no-empty-object-type': ['error', { allowInterfaces: 'with-single-extends' }],
      'no-console': 'off',
    },
  },
  {
    // Veri katmanı asenkron (ADR-0001 Lucid): beklenmeyen bir yazma transaction'dan
    // önce commit'e yol açar. Tip bilgili kurallar unutulan await'i yakalar.
    files: ['**/*.ts'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          // Lucid query builder'ları Promise tipini genişletir; zincir çağrıları (where, orderBy) sorgu çalıştırmaz.
          allowForKnownSafePromises: [
            {
              from: 'package',
              package: '@adonisjs/lucid',
              name: ['DatabaseQueryBuilderContract', 'ModelQueryBuilderContract', 'InsertQueryBuilderContract', 'RawQueryBuilderContract'],
            },
          ],
        },
      ],
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { arguments: false, attributes: false } }],
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  {
    // PDF 7.6: modüller veritabanına yalnızca SDK'nın kapsamlı tablo erişimiyle ulaşır; ham sürücü/sorgu yasak.
    files: ['addons/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['better-sqlite3', 'pg', 'knex', 'kysely', '@adonisjs/lucid', 'node:sqlite'].map((name) => ({
            name,
            message: 'Modüller ham veritabanı erişimi kullanamaz (PDF 7.6); ctx.data.model() veya ctx.data.table() kullanın.',
          })),
          patterns: [{ group: ['@adonisjs/lucid/*'], message: 'Modüller ham veritabanı erişimi kullanamaz (PDF 7.6).' }],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "TaggedTemplateExpression[tag.name=/^(sql|raw)$/]",
          message: 'Ham SQL yasak (PDF 7.6).',
        },
      ],
    },
  },
  {
    // PDF 3.4: saat ve kimlik ctx.now()/ctx.newId() ile gelir, ortam değişkenini yalnızca composition root (index.ts) okur.
    files: ['addons/*/domain/**/*.ts', 'addons/*/application/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'process', property: 'env', message: 'Ortam değişkeni modülün index.ts dosyasında okunur ve parametreyle geçirilir (PDF 3.4).' },
        { object: 'Date', property: 'now', message: 'Saat için ctx.now() kullanın (PDF 3.4).' },
        { object: 'Math', property: 'random', message: 'Kimlik için ctx.newId() kullanın (PDF 3.4).' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "TaggedTemplateExpression[tag.name=/^(sql|raw)$/]", message: 'Ham SQL yasak (PDF 7.6).' },
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'Saat için ctx.now() kullanın (PDF 3.4).' },
      ],
    },
  },
  {
    files: ['**/tests/**/*.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
)
