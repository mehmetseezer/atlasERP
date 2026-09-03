import { indexEntities } from '@adonisjs/core'
import { defineConfig } from '@adonisjs/core/app'
import { ListLoader } from '@adonisjs/core/ace'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Dynamically discover Ace CLI commands from all addon directories.
 * Each addon with a `commands/` directory gets its commands registered via ListLoader.
 */
function discoverAddonCommands(): (() => Promise<any>)[] {
  const addonsRoot = path.join(process.cwd(), 'addons')
  const loaders: (() => Promise<any>)[] = []

  try {
    const entries = fs.readdirSync(addonsRoot, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const cmdDir = path.join(addonsRoot, entry.name, 'commands')
      if (fs.existsSync(cmdDir)) {
        const cmdFiles = fs.readdirSync(cmdDir).filter((f) => f.endsWith('.ts'))
        if (cmdFiles.length > 0) {
          loaders.push(async () => {
            const commandClasses = await Promise.all(
              cmdFiles.map(async (file) => {
                const mod = await import(pathToFileURL(path.join(cmdDir, file)).href)
                return mod.default || mod
              })
            )
            return new ListLoader(commandClasses.filter(Boolean))
          })
        }
      }
    }
  } catch {
    // addons directory might not exist yet
  }

  return loaders
}


export default defineConfig({
  /*
  |--------------------------------------------------------------------------
  | Experimental flags
  |--------------------------------------------------------------------------
  |
  | The following features will be enabled by default in the next major release
  | of AdonisJS. You can opt into them today to avoid any breaking changes
  | during upgrade.
  |
  */
  experimental: {},

  /*
  |--------------------------------------------------------------------------
  | Commands
  |--------------------------------------------------------------------------
  |
  | List of ace commands to register from packages. The application commands
  | will be scanned automatically from the "./commands" directory.
  |
  */
  commands: [
    () => import('@adonisjs/core/commands'),
    () => import('@adonisjs/lucid/commands'),
    () => import('@adonisjs/session/commands'),
    ...discoverAddonCommands(),
  ],


  /*
  |--------------------------------------------------------------------------
  | Service providers
  |--------------------------------------------------------------------------
  |
  | List of service providers to import and register when booting the
  | application
  |
  */
  providers: [
    () => import('@adonisjs/core/providers/app_provider'),
    () => import('@adonisjs/core/providers/hash_provider'),
    () => import('./app/providers/addon_provider.ts'),
    {
      file: () => import('@adonisjs/core/providers/repl_provider'),
      environment: ['repl', 'test'],
    },
    () => import('@adonisjs/core/providers/vinejs_provider'),
    () => import('@adonisjs/core/providers/edge_provider'),
    () => import('@adonisjs/session/session_provider'),
    () => import('@adonisjs/vite/vite_provider'),
    () => import('@adonisjs/shield/shield_provider'),
    () => import('@adonisjs/static/static_provider'),
    () => import('@adonisjs/lucid/database_provider'),
    () => import('@adonisjs/auth/auth_provider'),
  ],

  /*
  |--------------------------------------------------------------------------
  | Preloads
  |--------------------------------------------------------------------------
  |
  | List of modules to import before starting the application.
  |
  */
  preloads: [
    () => import('#start/routes'),
    () => import('#start/kernel'),
    () => import('#start/validator'),
  ],

  /*
  |--------------------------------------------------------------------------
  | Tests
  |--------------------------------------------------------------------------
  |
  | List of test suites to organize tests by their type. Feel free to remove
  | and add additional suites.
  |
  */
  tests: {
    suites: [
      {
        files: ['tests/unit/**/*.spec.ts'],
        name: 'unit',
        timeout: 2000,
      },
      {
        files: ['tests/functional/**/*.spec.ts'],
        name: 'functional',
        timeout: 30000,
      },
      {
        files: ['tests/browser/**/*.spec.ts'],
        name: 'browser',
        timeout: 300000,
      },
    ],
    forceExit: false,
  },

  /*
  |--------------------------------------------------------------------------
  | Meta files
  |--------------------------------------------------------------------------
  |
  | A collection of files you want to copy to the build folder when creating
  | a production build.
  |
  */
  metaFiles: [
    {
      pattern: 'resources/views/**/*.edge',
      reloadServer: false,
    },
    {
      pattern: 'addons/**/views/**/*.edge',
      reloadServer: false,
    },
    {
      pattern: 'addons/**/manifest.json',
      reloadServer: false,
    },
    {
      pattern: 'public/**',
      reloadServer: false,
    },
  ],

  /*
  |--------------------------------------------------------------------------
  | Hooks
  |--------------------------------------------------------------------------
  |
  | Assembler hooks are executed by the Assembler dev tool during various
  | stages. Assembler is responsible for running the dev-server, tests, and
  | creating production builds. These hooks run in a separate process than
  | the main AdonisJS app.
  |
  */
  hooks: {
    init: [indexEntities()],
    buildStarting: [() => import('@adonisjs/vite/build_hook')],
  },
})
