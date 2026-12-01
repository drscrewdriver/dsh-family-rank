/**
 * CI 辅助：把 weights.json 里所有参与者仓浅克隆到目标目录，供 `--check --root` 使用。
 *
 *   node scripts/clone-participants.mjs <target-dir> [--depth 1]
 *
 * 只克隆公开仓，不读任何指标，不联网取 star/下载量。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const weights = JSON.parse(readFileSync(fileURLToPath(new URL('../weights.json', import.meta.url)), 'utf8'))
const target = process.argv[2]
if (!target) {
  console.error('用法: node scripts/clone-participants.mjs <target-dir>')
  process.exit(2)
}
const root = resolve(target)
mkdirSync(root, { recursive: true })

let cloned = 0
let skipped = 0
for (const p of weights.participants) {
  const dir = join(root, p.dir ?? p.pkg)
  if (existsSync(dir)) { skipped++; console.log('skip  ' + p.pkg + '（已存在）'); continue }
  const url = `https://github.com/${p.repo}.git`
  try {
    execFileSync('git', ['clone', '--depth', '1', '--quiet', url, dir], { stdio: 'inherit' })
    cloned++
    console.log('clone ' + p.pkg + ' ← ' + url)
  } catch (err) {
    console.error('失败  ' + p.pkg + '：' + (err instanceof Error ? err.message : String(err)))
    process.exitCode = 1
  }
}
console.log(`\n完成：clone ${cloned}，skip ${skipped}，目标 ${root}`)
