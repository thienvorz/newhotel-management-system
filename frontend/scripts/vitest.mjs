// Runs Vitest. On Windows a terminal can be in "d:\" (VS Code does this) while Node resolves files
// to "D:\"; Vitest then loads itself twice and fails with "failed to find the current suite".
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

process.chdir(realpathSync.native(process.cwd()))
await import(pathToFileURL(resolve('node_modules/vitest/vitest.mjs')).href)
