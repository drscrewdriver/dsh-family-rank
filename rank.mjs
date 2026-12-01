#!/usr/bin/env node
/**
 * dsh-family-rank —— 家族节（`settings.section` id=`dsh-family`）容器所有权的唯一权重源。
 *
 * 本文件是**只读消费者**：数据在 `weights.json`，代码只负责对账。改值流程见 README。
 * 作为库导入时不会执行 CLI。
 *
 * 用法：
 *   node rank.mjs                      # 打印冻结表
 *   node rank.mjs --check --root <dir> # 对账指定插件根目录（离线，不联网）
 *   node rank.mjs --check --root <dir> --strict  # 把 priority 漂移也升级为失败
 *   node rank.mjs --check --json       # 机器可读结果（CI）
 *   node rank.mjs --audit              # 公开指标参考视图，**不据此改表**
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const HERE = dirname(fileURLToPath(import.meta.url))
export const WEIGHTS_PATH = join(HERE, 'weights.json')
export const weights = JSON.parse(readFileSync(WEIGHTS_PATH, 'utf8'))

/** rank → 该参加者应有的接管延迟（毫秒）。 */
export const delayOf = (rank) => weights.baseMs + rank * weights.stepMs
/** 包名 → 冻结 rank。 */
export const RANK_OF = Object.fromEntries(weights.participants.map((p) => [p.pkg, p.rank]))

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'test-dist', 'coverage', 'lib-old'])
const SOURCE_EXT = /\.(ts|tsx|js|mjs|cjs|jsx)$/
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 递归收集某仓 src/ 与 lib/ 下所有可能含 rank/priority 声明的文件。 */
function collectFiles(repoDir) {
  const out = []
  const walk = (d, depth) => {
    if (depth > 5) return
    let entries
    try { entries = readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(join(d, e.name), depth + 1)
        continue
      }
      if (SOURCE_EXT.test(e.name)) out.push(join(d, e.name))
    }
  }
  for (const sub of ['src', 'lib']) walk(join(repoDir, sub), 0)
  return out
}

/** 常量字符串解析：`id: SOME_CONST` → 该文件里 SOME_CONST 的字面值。 */
function resolveConst(ident, text) {
  const m = new RegExp('(?:const|let|var)\\s+' + escapeRe(ident) + "\\s*=\\s*['\"]([^'\"]+)['\"]").exec(text)
  return m ? m[1] : undefined
}

/** 从一份文本里找出该仓对家族节的注册面：id 解析结果 + priority + children 声明。 */
function scanRegistration(text) {
  const hits = []
  const re = /name:\s*['"]settings\.section['"]/g
  let m
  while ((m = re.exec(text)) !== null) {
    let seg = text.slice(m.index, m.index + 2000)
    // 边界：下一个 name: 出现处即为本次注册对象的终点
    const next = /\n\s*name:\s*['"]/.exec(seg.slice(10))
    if (next) seg = seg.slice(0, 10 + next.index)
    const idm = /id:\s*([^,\n]+)/.exec(seg)
    if (!idm) continue
    const token = idm[1].trim().replace(/,$/, '')
    const id = /^['"]/.test(token) ? token.slice(1, -1) : (resolveConst(token, text) ?? token)
    if (id !== weights.slot.id) continue
    const pm = /priority:\s*([^,\n}]+)/.exec(seg)
    let priority
    if (pm) {
      const v = pm[1].trim()
      if (/^\d+$/.test(v)) priority = Number(v)
      else {
        const c = new RegExp('(?:const|let|var)\\s+' + escapeRe(v) + '\\s*=\\s*(\\d+)').exec(text)
        priority = c ? Number(c[1]) : undefined
      }
    } else {
      priority = 0 // 宿主缺省
    }
    hits.push({ id, priority, hasChildren: /\bchildren:\s*\{/.test(seg) })
  }
  return hits
}

/** 该文件是否被 git 跟踪（受版本控制 ⇒ 手工维护产物，而非陈旧构建残留）。 */
function isGitTracked(repoDir, relPath) {
  try {
    execFileSync('git', ['-C', repoDir, 'ls-files', '--error-unmatch', '--', relPath.replaceAll('\\', '/')], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** 该仓声明的 rank 与延迟反推 rank（多声明处需自洽）。 */
function scanRankDecls(repoDir) {
  const decls = []
  for (const file of collectFiles(repoDir)) {
    let text
    try { text = readFileSync(file, 'utf8') } catch { continue }
    const rel = file.slice(repoDir.length + 1)
    const rank = /FAMILY_CLAIM_RANK\s*=\s*(\d+)/.exec(text)
    if (rank) decls.push({ file: rel, kind: 'rank', value: Number(rank[1]) })
    const delay = new RegExp(
      '(?:CLAIM_DELAY_MS|FAMILY_YIELD_MS|FAMILY_HOST_GRACE_MS|FAMILY_CLAIM_DELAY_MS)\\s*=\\s*'
      + weights.baseMs + '\\s*\\+\\s*(\\d+)\\s*\\*\\s*' + weights.stepMs).exec(text)
    if (delay) decls.push({ file: rel, kind: 'delay-derived-rank', value: Number(delay[1]) })
  }
  return decls
}

/**
 * 对账：把 weights.json 与各仓实际声明逐项比对。
 * @param root 插件根目录（各仓的父目录）
 * @returns 行结果、硬错误、rank 重复、连续性、提示项与总结论
 */
export function check(root) {
  const rows = []
  const warnings = []
  for (const p of weights.participants) {
    const dirName = p.dir ?? p.pkg
    const dir = resolve(root, dirName)
    const base = { pkg: p.pkg, repo: p.repo, expectedRank: p.rank, expectedDelay: delayOf(p.rank), expectedPriority: p.priority }
    if (!existsSync(dir)) { rows.push({ ...base, error: `仓目录缺失: ${dirName}` }); continue }

    const decls = scanRankDecls(dir)
    if (!decls.length) { rows.push({ ...base, error: '未声明 FAMILY_CLAIM_RANK（不会参与接管）' }); continue }
    const values = [...new Set(decls.map((d) => d.value))]
    if (values.length > 1) { rows.push({ ...base, error: `同仓 rank 不一致: ${JSON.stringify(decls)}` }); continue }
    if (values[0] !== p.rank) {
      rows.push({ ...base, actualRank: values[0], error: `仓内 rank=${values[0]} 但权重表要求 rank=${p.rank}（表是唯一真源，改仓内值）` })
      continue
    }

    let registration
    for (const file of collectFiles(dir)) {
      let text
      try { text = readFileSync(file, 'utf8') } catch { continue }
      const hits = scanRegistration(text)
      if (hits.length) { registration = hits[0]; break }
    }

    const artifactOnly = decls.every((d) => d.file.startsWith('lib' + sep))
    const row = { ...base, actualRank: values[0], actualPriority: registration?.priority, sites: decls.map((d) => `${d.file}:${d.kind}`) }

    if (registration === undefined) {
      warnings.push(`${p.pkg}: 未在 src/lib 中找到 id=${weights.slot.id} 的注册面（可能已退出接管）`)
    } else {
      if (p.priority !== undefined && registration.priority !== p.priority) {
        warnings.push(`${p.pkg}: priority 仓内=${registration.priority} 表面=${p.priority}（${p.role ?? ''}${p.note ? '；' + p.note : ''}）`)
        row.priorityDrift = { expected: p.priority, actual: registration.priority }
      }
      if (!registration.hasChildren) {
        warnings.push(`${p.pkg}: 注册未声明 children —— 残废容器风险（declare-or-withdraw 要求要么声明、要么让位）`)
      }
    }
    if (artifactOnly) {
      // 产物里有声明、src 里没有，有两种截然不同的情况，不能一律当成缺陷：
      //  - 该文件受版本控制 ⇒ 它是被直接维护的手工产物（如 preset-doctor 的 lib/client.js）；
      //  - 未受版本控制 ⇒ 是陈旧构建残留，源码已退出但产物仍在接管（真孤儿）。
      const tracked = decls.some((d) => isGitTracked(dir, d.file))
      if (tracked) row.artifactMaintained = true
      else warnings.push(`${p.pkg}: rank 仅在未纳入版本控制的产物中声明 —— 源码已退出、陈旧产物仍会接管`)
    }
    rows.push(row)
  }

  const bad = rows.filter((r) => r.error)
  const ranks = rows.filter((r) => !r.error).map((r) => r.actualRank).sort((a, b) => a - b)
  const dup = [...new Set(ranks.filter((v, i) => i && ranks[i - 1] === v))]
  const contiguous = ranks.length === weights.participants.length
    && ranks[0] === 0 && ranks[ranks.length - 1] === ranks.length - 1
  return { rows, bad, dup, contiguous, warnings, ok: bad.length === 0 && dup.length === 0 && contiguous }
}

/** 表格视图。 */
export function renderTable() {
  const lines = []
  lines.push('家族节容器接管权重表（唯一真源 · 冻结于 ' + weights.frozenAt + '）')
  lines.push(`  槽位：name=${weights.slot.name}  id=${weights.slot.id}  order=${weights.slot.order}  child=${weights.slot.childKey}`)
  lines.push(`  延迟 = ${weights.baseMs} + rank × ${weights.stepMs} ms`)
  lines.push('  ' + 'rank'.padStart(4) + '  ' + 'package'.padEnd(24) + 'delay'.padStart(7) + '  ' + 'pri'.padStart(4) + '  ' + 'role'.padEnd(9) + '首提交     备注')
  for (const p of weights.participants) {
    lines.push('  ' + String(p.rank).padStart(4) + '  ' + p.pkg.padEnd(24)
      + String(delayOf(p.rank) + 'ms').padStart(7) + '  ' + String(p.priority ?? '-').padStart(4)
      + '  ' + String(p.role ?? '').padEnd(9) + p.since + (p.note ? '  ' + p.note : ''))
  }
  if (weights.excluded?.length) {
    lines.push('  不入表：' + weights.excluded.map((e) => `${e.pkg}（${e.reason}）`).join('；'))
  }
  lines.push('  改值顺序：先改 weights.json → 再改各仓常量 → `--check` 必须绿。运行时不联网。')
  return lines.join('\n')
}

/** CLI 主入口。仅在直接运行时调用，库导入不会触发。 */
export function cli(argv = process.argv.slice(2)) {
  const has = (f) => argv.includes(f)
  const valueOf = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined }

  if (has('--check')) {
    const root = resolve(valueOf('--root') ?? process.env.FAMILY_RANK_ROOT ?? process.cwd())
    const result = check(root)
    const strictFail = has('--strict') && result.warnings.length > 0
    const passed = result.ok && !strictFail
    if (has('--json')) {
      console.log(JSON.stringify({ root, ...result, ok: passed }, null, 2))
      return passed ? 0 : 3
    }
    console.log('家族接管权重对账（离线 · weights.json 为唯一真源）')
    console.log('  root = ' + root)
    for (const r of result.rows) {
      const head = r.error ? '★ ' : (r.priorityDrift ? '⚠ ' : 'OK ')
      const body = r.error
        ? r.error
        : `rank=${r.actualRank}  延迟=${r.expectedDelay}ms  priority=${r.actualPriority ?? '?'}${r.priorityDrift ? ` (应为 ${r.priorityDrift.expected})` : ''}`
      console.log('  ' + head + r.pkg.padEnd(24) + body)
      if (!r.error && r.sites) console.log('     ' + ' '.repeat(24) + '声明处=' + r.sites.join(', '))
    }
    if (result.dup.length) console.log('  ★重复 rank: ' + JSON.stringify(result.dup) + ' —— 两家会在同一时刻抢位')
    if (!result.contiguous) {
      const seen = result.rows.filter((r) => !r.error).map((r) => r.actualRank).sort((a, b) => a - b)
      console.log(`  ★rank 未覆盖 0..${weights.participants.length - 1}（现有 ${JSON.stringify(seen)}）`)
    }
    if (result.warnings.length) {
      console.log('  ── 提示（--strict 时升级为失败）──')
      for (const w of result.warnings) console.log('  ⚠ ' + w)
    }
    console.log(passed
      ? '  结论：仓内常量与权重表一致。'
      : '  结论：不一致 —— 先确认 weights.json 要不要微调，再同步仓内常量；不得两边各自漂。')
    return passed ? 0 : 3
  }

  if (has('--audit')) {
    console.log(renderTable())
    return audit()
  }

  console.log(renderTable())
  return 0
}

/** 公开指标参考视图：只作人工参考，结果不写回表。 */
async function audit() {
  const getJson = async (url, headers) => {
    const res = await fetch(url, { headers: { 'user-agent': 'dsh-family-rank-audit', ...headers }, cache: 'no-store' })
    if (!res.ok) return { err: 'HTTP ' + res.status }
    try { return { value: await res.json() } } catch { return { err: 'bad JSON' } }
  }
  console.log('\n[audit] 公开指标参考视图（**不据此改表**；同量级之间该指标无信号）')
  for (const p of weights.participants) {
    const stars = await getJson(`https://api.github.com/repos/${p.repo}`, { accept: 'application/vnd.github+json' })
    const dl = await getJson('https://api.npmjs.org/downloads/point/last-week/' + encodeURIComponent(p.pkg))
    const s = typeof stars.value?.stargazers_count === 'number' ? stars.value.stargazers_count : null
    const d = typeof dl.value?.downloads === 'number' ? dl.value.downloads : null
    const score = s !== null && d !== null ? (0.4 * Math.log10(s + 1) + 0.6 * Math.log10(d + 1)).toFixed(4) : '-'
    console.log('  rank ' + String(p.rank).padStart(2) + '  ' + p.pkg.padEnd(24)
      + 'star=' + String(s ?? (stars.err ?? '?')).padStart(6) + '  dl/week=' + String(d ?? (dl.err ?? '?')).padStart(7)
      + '  score(仅参考)=' + score)
  }
  return 0
}

const invokedDirectly = (() => {
  try { return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href } catch { return false }
})()
if (invokedDirectly) {
  // 用 exitCode 而非 process.exit()：避免 stdout 尚未 flush 就被截断（--json 时尤其明显）。
  Promise.resolve(cli()).then((code) => { process.exitCode = code })
}
