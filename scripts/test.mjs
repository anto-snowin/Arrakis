// Vitest loads itself twice, and fails, when the working directory has a
// lower-case drive letter (VS Code terminals on Windows). Start it from the real path.
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'

const cwd = realpathSync.native('.')
const run = args => spawnSync(process.execPath, args, { cwd, stdio: 'inherit' }).status ?? 1
process.exit(
  run(['node_modules/hardhat/dist/src/cli.js', 'build', '--quiet']) ||
  run(['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)]),
)
