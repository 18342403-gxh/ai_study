/* eslint-disable no-console */
/**
 * 岗位匹配评测 — 阶段 1 · M1 门禁
 *
 *   pnpm --filter @ai-study/server eval:jobs
 *
 * 使用 cases.json 中的示意 JD 与固定画像调用真实 LLM，输出排序与命中情况。
 * 门禁：强匹配进入前 10 的比例 ≥ 75%，前 10 中弱匹配 ≤ 1 条。
 * 注意：正式验收前请把 cases.json 替换为真实 JD 与本人画像。
 */

import 'dotenv/config'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { closeDatabase, initDatabase } from '../../../src/db/index.js'
import {
  matchPostings,
  type MatchablePosting,
  type MatchTarget,
} from '../../../src/services/jobs/match.js'

type Expectation = 'strong' | 'ok' | 'weak'

interface CaseDef {
  id: string
  expected: Expectation
  title: string
  company: string
  salaryDesc: string
  city: string
  experience: string
  education: string
  skills: string[]
  jdText: string
}

interface CaseFile {
  note: string
  target: MatchTarget
  profile: { summary: string; skills: string[]; highlights: string[] }
  cases: CaseDef[]
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const data = JSON.parse(readFileSync(path.join(__dirname, 'cases.json'), 'utf8')) as CaseFile

// 数据库可用时记录 job_match 用量；不可用不阻塞评测
await initDatabase().catch((err: Error) => {
  console.warn('数据库未初始化，跳过用量记录：%s', err.message)
})

const now = Date.now()
const postings: MatchablePosting[] = data.cases.map((item) => ({
  id: item.id,
  title: item.title,
  company: item.company,
  industry: null,
  salaryDesc: item.salaryDesc,
  city: item.city,
  experience: item.experience,
  education: item.education,
  skills: item.skills,
  jdText: item.jdText,
  activeLevel: 'today',
  firstSeenAt: now,
  lastSeenAt: now,
}))

const started = Date.now()
const outcomes = await matchPostings({
  target: data.target,
  profile: data.profile,
  postings,
})
const outcomeById = new Map(outcomes.map((item) => [item.postingId, item]))
const rows = data.cases
  .map((item) => ({ item, outcome: outcomeById.get(item.id) }))
  .sort((a, b) => (b.outcome?.score ?? 0) - (a.outcome?.score ?? 0))

console.log('\n岗位匹配评测（%s 条，耗时 %dms）', data.cases.length, Date.now() - started)
console.log('-'.repeat(96))
console.log('  #  期望     分数  状态       岗位')
for (const [index, row] of rows.entries()) {
  const outcome = row.outcome
  const state = outcome?.hardFailed ? '硬性失败' : outcome?.matchFailed ? '匹配失败' : '已打分'
  console.log(
    `${String(index + 1).padStart(3, ' ')}  ${row.item.expected.padEnd(6, ' ')}  ${String(
      outcome?.score ?? 0,
    ).padStart(
      3,
      ' ',
    )}  ${state.padEnd(6, ' ')}  ${row.item.id} ${row.item.title} / ${row.item.company}`,
  )
  if (outcome && !outcome.hardFailed && !outcome.matchFailed) {
    console.log(`        理由：${outcome.reason}`)
    if (outcome.gaps.length > 0) console.log(`        缺口：${outcome.gaps.join('；')}`)
  }
}

const top10 = rows.slice(0, 10)
const strongTotal = data.cases.filter((item) => item.expected === 'strong').length
const strongTop10 = top10.filter((row) => row.item.expected === 'strong').length
const weakTop10 = top10.filter((row) => row.item.expected === 'weak').length
const failed = outcomes.filter((item) => item.matchFailed).length

console.log('-'.repeat(96))
console.log(
  '强匹配进入前 10：%d/%d；前 10 弱匹配：%d；LLM 失败：%d',
  strongTop10,
  strongTotal,
  weakTop10,
  failed,
)

const passed = failed === 0 && strongTop10 >= Math.ceil(strongTotal * 0.75) && weakTop10 <= 1
console.log(
  passed ? 'M1 门禁：通过（仍需人工复核理由与缺口）' : 'M1 门禁：未通过，请调整提示词或权重',
)

// 等待 costTracker 异步写入用量日志
await new Promise((resolve) => setTimeout(resolve, 500))
await closeDatabase().catch(() => {})
process.exit(passed ? 0 : 1)
