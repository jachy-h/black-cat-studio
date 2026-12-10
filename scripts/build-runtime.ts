import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, normalizePath } from 'vite'
import { validate } from '../src/files.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const packageDir = join(root, 'packages/black-cat-runtime')
const moduleId = '\0virtual:black-cat-project'

export async function buildRuntime(outDir = join(root, 'runtime-dist'), projectFile?: string) {
  const snapshot = projectFile ? validate(JSON.parse(readFileSync(resolve(projectFile), 'utf8'))) : undefined
  if (snapshot) delete snapshot.reference

  const types = mkdtempSync(join(tmpdir(), 'black-cat-runtime-types-'))
  try {
    await build({
      configFile: false,
      root,
      publicDir: false,
      plugins: [{
        name: 'black-cat-project',
        resolveId(id) { if (id === 'virtual:black-cat-project') return moduleId },
        load(id) {
          if (id !== moduleId) return
          return snapshot
            ? `export const project = ${JSON.stringify(snapshot)};`
            : `export { defaultProject as project } from ${JSON.stringify(normalizePath(join(root, 'src/project.ts')))};`
        },
      }],
      build: {
        outDir,
        emptyOutDir: true,
        copyPublicDir: false,
        target: 'es2022',
        lib: { entry: join(packageDir, 'index.ts'), formats: ['es'], fileName: () => 'index.js' },
      },
    })

    execFileSync(process.execPath, [
      join(root, 'node_modules/typescript/bin/tsc'), '-p', join(packageDir, 'tsconfig.json'), '--outDir', types,
    ], { stdio: 'inherit' })
    copyFileSync(join(types, 'black-cat-runtime/index.d.ts'), join(outDir, 'index.d.ts'))
  } finally {
    rmSync(types, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildRuntime()
}
