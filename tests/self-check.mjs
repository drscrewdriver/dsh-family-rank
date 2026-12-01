/**
 * 自检：weights.json 的结构不变量 + CLI 的回退路径。
 *
 * 刻意**不**在这里对账各插件仓——CI 上没有兄弟仓目录。跨仓对账由使用方在本地跑
 * `node rank.mjs --check --root <plugins-root>`（见 README「消费方」）。
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const weights = JSON.parse(readFileSync(new URL('../weights.json', import.meta.url), 'utf8'))

const fail = (m) => { console.error('FAIL ' + m); process.exitCode = 1 }
const ok = (m) => console.log('ok   ' + m)

/* ── 结构不变量 ── */
assert.equal(weights.schemaVersion, 1, 'schemaVersion 必须为 1')
ok('schemaVersion = 1')

assert.ok(Number.isInteger(weights.baseMs) && weights.baseMs >= 0, 'baseMs 必须是非负整数')
assert.ok(Number.isInteger(weights.stepMs) && weights.stepMs > 0, 'stepMs 必须是正整数')
ok(`延迟公式 ${weights.baseMs} + rank × ${weights.stepMs}`)

const slot = weights.slot ?? {}
assert.equal(slot.name, 'settings.section')
assert.equal(slot.id, 'dsh-family')
ok('槽位 name/id 正确')

const ps = weights.participants
assert.ok(Array.isArray(ps) && ps.length >= 2, 'participants 至少两家')

const ranks = ps.map((p) => p.rank)
assert.deepEqual([...ranks].sort((a, b) => a - b), ps.map((_, i) => i), 'rank 必须唯一且连续覆盖 0..N-1')
ok(`rank 唯一且连续覆盖 0..${ps.length - 1}`)

for (const p of ps) {
  assert.ok(p.pkg && p.repo && p.since, `${p.pkg}: pkg/repo/since 必填`)
  assert.match(p.repo, /^[\w.-]+\/[\w.-]+$/, `${p.pkg}: repo 必须是 owner/name`)
  assert.match(p.since, /^\d{4}-\d{2}-\d{2}$/, `${p.pkg}: since 必须是 YYYY-MM-DD`)
  assert.ok([0, 10, 50].includes(p.priority), `${p.pkg}: priority 必须落在 0/10/50 桶`)
}
ok('每个参与者字段完整、priority 落在合法桶')

assert.equal(new Set(ps.map((p) => p.pkg)).size, ps.length, 'pkg 不得重复')
ok('pkg 无重复')

const owners = ps.filter((p) => p.priority === 0)
assert.equal(owners.length, 1, 'priority 0（正牌 owner 档）只应有 TL 一家')
ok('owner 档唯一')

/* ── CLI 回退路径：目录缺失必须 exit 3 且 ok:false ── */
const empty = mkdtempSync(join(tmpdir(), 'family-rank-'))
try {
  const r = spawnSync(process.execPath, [join(ROOT, 'rank.mjs'), '--check', '--root', empty, '--json'], { encoding: 'utf8' })
  assert.equal(r.status, 3, '空 root 必须 exit 3')
  const parsed = JSON.parse(r.stdout)
  assert.equal(parsed.ok, false, '空 root 必须 ok:false')
  assert.ok(parsed.bad.length === ps.length, '每家都应报仓目录缺失')
  ok('目录缺失时 exit 3 且逐家报错')
} finally {
  rmSync(empty, { recursive: true, force: true })
}

const table = spawnSync(process.execPath, [join(ROOT, 'rank.mjs')], { encoding: 'utf8' })
assert.equal(table.status, 0)
assert.match(table.stdout, /家族节容器接管权重表/)
ok('默认视图打印权重表')

if (process.exitCode === 1) console.error('\n自检未通过')
else console.log('\n自检通过')
