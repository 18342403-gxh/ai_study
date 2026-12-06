/**
 * 岗位匹配 — 硬性过滤 → 知识库画像 + LLM 语义打分
 *
 * 输出必须可解释：score / transferable / gaps / reason。
 * LLM 失败重试 1 次；仍失败只标记该批岗位匹配失败，不阻塞其他岗位。
 */

import { z } from 'zod'

import type { ActiveLevel } from './types.js'
import {
  invokeChatWithTools,
  type ChatMessage,
  type FunctionToolDefinition,
} from '../chain/model.js'
import { parseLooseJson } from '../extract/extractor.js'
import { logger } from '../logger.js'
import { jobConfig } from './config.js'
import type { JobProfile } from './profile.js'

export interface MatchTarget {
  id: string
  title: string
  aliases: string[]
  cities: string[]
  salaryMin: number | null
  salaryMax: number | null
  yearsMin: number | null
  yearsMax: number | null
  industries: string[]
  excludes: string[]
}

export interface MatchablePosting {
  id: string
  title: string
  company: string
  industry: string | null
  salaryDesc: string | null
  city: string | null
  experience: string | null
  education: string | null
  skills: string[]
  jdText: string
  activeLevel: ActiveLevel
  firstSeenAt: number
  lastSeenAt: number
}

export interface HardFilterResult {
  passed: boolean
  hardMatch: Record<string, boolean>
  reasons: string[]
}

export interface MatchOutcome {
  postingId: string
  score: number
  hardMatch: Record<string, boolean>
  transferable: string[]
  gaps: string[]
  reason: string
  matchFailed: boolean
  hardFailed: boolean
}

export type MatchInvoke = (messages: ChatMessage[], tool: FunctionToolDefinition) => Promise<string>

export interface MatchOptions {
  target: MatchTarget
  profile: Pick<JobProfile, 'summary' | 'skills' | 'highlights'>
  postings: MatchablePosting[]
  /** 测试注入 */
  invoke?: MatchInvoke
}

const MAX_TRANSFERABLE = 5
const MAX_GAPS = 3

// ── 硬性条件解析 ──────────────────────────────────────

const normalizeText = (value: string): string =>
  value
    .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')

/** 薪资描述 → 月薪范围（K）；面议或无法识别返回 null */
export const parseSalaryRange = (
  desc?: string | null,
): { min: number; max: number | null } | null => {
  if (!desc) return null
  const text = normalizeText(desc)
  if (!text || /面议|元\/天|元\/小时/.test(text)) return null

  const toK = (value: number, unit?: string): number => {
    if (unit === '万' || unit === 'w' || unit === 'W') return value * 10
    if (unit === '千' || unit === 'k' || unit === 'K') return value
    return value <= 100 ? value : value / 1000
  }

  const single = /(\d+(?:\.\d+)?)(万|千|w|W|k|K)?以上/.exec(text)
  if (single) return { min: toK(Number(single[1]), single[2]), max: null }

  const range = /(\d+(?:\.\d+)?)[-~至](\d+(?:\.\d+)?)(万|千|w|W|k|K)?/.exec(text)
  if (range) {
    const min = toK(Number(range[1]), range[3])
    const max = toK(Number(range[2]), range[3])
    return { min, max: Math.max(min, max) }
  }
  return null
}

/** 经验描述 → 年限范围；不限/无法识别返回 null */
export const parseExperienceRange = (
  desc?: string | null,
): { min: number; max: number | null } | null => {
  if (!desc) return null
  const text = normalizeText(desc)
  if (!text || /不限|无经验/.test(text)) return null
  if (/应届|在校/.test(text)) return { min: 0, max: 1 }

  const range = /(\d+)[-~至](\d+)年/.exec(text)
  if (range) return { min: Number(range[1]), max: Number(range[2]) }

  const above = /(\d+)年以上/.exec(text)
  if (above) return { min: Number(above[1]), max: null }

  const below = /(\d+)年以内/.exec(text)
  if (below) return { min: 0, max: Number(below[1]) }

  if (/一年以下|1年以下/.test(text)) return { min: 0, max: 1 }
  return null
}

const containsAny = (haystack: string, needles: string[]): boolean =>
  needles.some((needle) => needle && haystack.includes(needle))

/** 年限 / 学历 / 城市 / 薪资 / 排除项过滤 */
export const hardFilter = (target: MatchTarget, posting: MatchablePosting): HardFilterResult => {
  const hardMatch: Record<string, boolean> = {}
  const reasons: string[] = []

  // 城市：目标城市为空表示不限；岗位城市为空时不硬性排除
  if (target.cities.length === 0 || !posting.city) {
    hardMatch.city = true
  } else {
    hardMatch.city = target.cities.some(
      (city) => posting.city!.includes(city) || city.includes(posting.city!),
    )
    if (!hardMatch.city) reasons.push(`城市不符：${posting.city}`)
  }

  // 薪资：岗位上限低于期望下限才判定不满足
  const salary = parseSalaryRange(posting.salaryDesc)
  if (target.salaryMin === null || !salary || salary.max === null) {
    hardMatch.salary = true
  } else {
    hardMatch.salary = salary.max >= target.salaryMin
    if (!hardMatch.salary) reasons.push(`薪资低于期望：${posting.salaryDesc ?? ''}`)
  }

  // 年限：岗位最低年限高于候选人上限才判定不满足
  const experience = parseExperienceRange(posting.experience)
  if (target.yearsMax === null || !experience) {
    hardMatch.years = true
  } else {
    hardMatch.years = experience.min <= target.yearsMax
    if (!hardMatch.years) reasons.push(`年限要求过高：${posting.experience ?? ''}`)
  }

  // 行业：目标指定行业时，岗位行业需命中
  if (target.industries.length === 0 || !posting.industry) {
    hardMatch.industry = true
  } else {
    hardMatch.industry = target.industries.some((industry) => posting.industry!.includes(industry))
    if (!hardMatch.industry) reasons.push(`行业不符：${posting.industry}`)
  }

  // 排除项：公司 / 标题 / 行业任一命中即排除（外包、驻场等）
  const haystack = `${posting.company} ${posting.title} ${posting.industry ?? ''}`
  hardMatch.excludes = !containsAny(haystack, target.excludes)
  if (!hardMatch.excludes) reasons.push('命中排除项')

  return {
    passed: Object.values(hardMatch).every(Boolean),
    hardMatch,
    reasons,
  }
}

// ── LLM 打分 ──────────────────────────────────────────

const MATCH_TOOL: FunctionToolDefinition = {
  type: 'function',
  function: {
    name: 'score_job_matches',
    description: '根据求职者画像逐条评估岗位匹配度',
    parameters: {
      type: 'object',
      properties: {
        matches: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              postingId: { type: 'string' },
              score: { type: 'number', description: '0–100 匹配分' },
              transferable: {
                type: 'array',
                items: { type: 'string' },
                description: '可迁移经历，最多 5 条',
              },
              gaps: {
                type: 'array',
                items: { type: 'string' },
                description: '明确缺口，最多 3 条',
              },
              reason: { type: 'string', description: '一句话推荐理由' },
            },
            required: ['postingId', 'score', 'transferable', 'gaps', 'reason'],
          },
        },
      },
      required: ['matches'],
    },
  },
}

const matchItemSchema = z.object({
  postingId: z.string().min(1),
  // 允许模型给出越界分数，解析后统一截断到 0–100
  score: z.number().min(0),
  transferable: z
    .array(z.string().max(200))
    .max(MAX_TRANSFERABLE * 2)
    .default([]),
  gaps: z
    .array(z.string().max(200))
    .max(MAX_GAPS * 2)
    .default([]),
  reason: z.string().max(500).default(''),
})

const matchOutputSchema = z.object({
  matches: z.array(matchItemSchema),
})

export interface ParsedMatch {
  score: number
  transferable: string[]
  gaps: string[]
  reason: string
}

const cleanList = (items: string[], limit: number): string[] => {
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of items) {
    const value = item.replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
    if (result.length >= limit) break
  }
  return result
}

/** 解析 LLM 输出，只保留本批传入的 postingId */
export const parseMatchOutput = (
  raw: string,
  postingIds: string[],
): Map<string, ParsedMatch> | null => {
  const parsed = matchOutputSchema.safeParse(parseLooseJson(raw))
  if (!parsed.success) return null
  const allowed = new Set(postingIds)
  const result = new Map<string, ParsedMatch>()
  for (const item of parsed.data.matches) {
    if (!allowed.has(item.postingId) || result.has(item.postingId)) continue
    result.set(item.postingId, {
      score: Math.round(Math.min(100, Math.max(0, item.score))),
      transferable: cleanList(item.transferable, MAX_TRANSFERABLE),
      gaps: cleanList(item.gaps, MAX_GAPS),
      reason: item.reason.replace(/\s+/g, ' ').trim().slice(0, 500),
    })
  }
  return result
}

const buildMatchMessages = (options: MatchOptions, postings: MatchablePosting[]): ChatMessage[] => [
  {
    role: 'system',
    content: `你是资深求职顾问兼招聘官。请根据求职者画像评估每条岗位的匹配度。
规则：
1. 只使用输入材料判断，禁止编造经历或岗位要求。
2. score 0–100：硬性条件已通过，按技能重合、职责相似、行业经验、成长空间综合打分。
3. transferable 写求职者可迁移过去的具体经历，最多 5 条。
4. gaps 写明确、可行动的缺口，最多 3 条；没有缺口给空数组。
5. reason 一句话说明为什么值得投，不超过 60 字。
6. 只输出 JSON：{"matches":[{"postingId":"...","score":80,"transferable":["..."],"gaps":["..."],"reason":"..."}]}。`,
  },
  {
    role: 'user',
    content: JSON.stringify({
      target: {
        title: options.target.title,
        aliases: options.target.aliases,
        cities: options.target.cities,
      },
      profile: options.profile,
      postings: postings.map((posting) => ({
        postingId: posting.id,
        title: posting.title,
        company: posting.company,
        industry: posting.industry,
        salary: posting.salaryDesc,
        city: posting.city,
        experience: posting.experience,
        education: posting.education,
        skills: posting.skills,
        jdText: posting.jdText.slice(0, 1200),
      })),
    }),
  },
]

const defaultInvoke: MatchInvoke = async (messages, tool) =>
  invokeChatWithTools({ temperature: 0.2, feature: 'job_match', tier: 'large' }, messages, [tool], {
    type: 'function',
    function: { name: tool.function.name },
  })

/** 调一次 LLM 并解析；失败时重试一次 */
const scoreBatch = async (
  options: MatchOptions,
  postings: MatchablePosting[],
  invoke: MatchInvoke,
): Promise<Map<string, ParsedMatch> | null> => {
  const ids = postings.map((posting) => posting.id)
  const messages = buildMatchMessages(options, postings)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await invoke(messages, MATCH_TOOL)
      const parsed = parseMatchOutput(raw, ids)
      if (parsed && parsed.size > 0) return parsed
      logger.warn('jobs.match', 'LLM 输出非法', { attempt, count: ids.length })
    } catch (err) {
      logger.warn('jobs.match', 'LLM 打分失败', {
        attempt,
        error: (err as Error).message,
        count: ids.length,
      })
    }
  }
  return null
}

/** 硬性过滤 + 分批 LLM 打分；返回每个岗位的结果（含硬性失败与匹配失败） */
export const matchPostings = async (options: MatchOptions): Promise<MatchOutcome[]> => {
  const outcomes: MatchOutcome[] = []
  const passed: MatchablePosting[] = []
  const hardMatchById = new Map<string, Record<string, boolean>>()

  for (const posting of options.postings) {
    const filter = hardFilter(options.target, posting)
    if (filter.passed) {
      passed.push(posting)
      hardMatchById.set(posting.id, filter.hardMatch)
      continue
    }
    outcomes.push({
      postingId: posting.id,
      score: 0,
      hardMatch: filter.hardMatch,
      transferable: [],
      gaps: [],
      reason: filter.reasons.join('；') || '硬性条件不满足',
      matchFailed: false,
      hardFailed: true,
    })
  }

  const invoke = options.invoke ?? defaultInvoke
  const batchSize = jobConfig.matchBatchSize

  for (let start = 0; start < passed.length; start += batchSize) {
    const batch = passed.slice(start, start + batchSize)
    const parsed = await scoreBatch(options, batch, invoke)

    for (const posting of batch) {
      const item = parsed?.get(posting.id)
      if (!item) {
        outcomes.push({
          postingId: posting.id,
          score: 0,
          hardMatch: {},
          transferable: [],
          gaps: [],
          reason: '匹配失败，请重新匹配',
          matchFailed: true,
          hardFailed: false,
        })
        continue
      }
      outcomes.push({
        postingId: posting.id,
        score: item.score,
        hardMatch: hardMatchById.get(posting.id) ?? {},
        transferable: item.transferable,
        gaps: item.gaps,
        reason: item.reason,
        matchFailed: false,
        hardFailed: false,
      })
    }
  }

  logger.info('jobs.match', '匹配完成', {
    total: options.postings.length,
    hardFailed: outcomes.filter((item) => item.hardFailed).length,
    matchFailed: outcomes.filter((item) => item.matchFailed).length,
    scored: outcomes.filter((item) => !item.hardFailed && !item.matchFailed).length,
  })

  return outcomes
}
