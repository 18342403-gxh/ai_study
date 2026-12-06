/**
 * 检索词矩阵 — 目标岗位 → 同义 / 相邻 / 可迁移岗位词
 *
 * 全部由 LLM 生成；LLM 失败时退化为用户填写的主词与 aliases，
 * 保证本轮采集仍可执行。
 */

import { z } from 'zod'

import type { JobKeyword } from './types.js'
import {
  invokeChatWithTools,
  type ChatMessage,
  type FunctionToolDefinition,
} from '../chain/model.js'
import { parseLooseJson } from '../extract/extractor.js'
import { logger } from '../logger.js'
import type { JobProfile } from './profile.js'

export interface PlanTarget {
  title: string
  aliases: string[]
  cities: string[]
  excludes: string[]
}

export interface GenerateKeywordsOptions {
  target: PlanTarget
  profile: Pick<JobProfile, 'summary' | 'skills' | 'highlights'>
  /** 测试注入 */
  invoke?: (messages: ChatMessage[], tool: FunctionToolDefinition) => Promise<string>
}

export interface KeywordPlan {
  keywords: JobKeyword[]
  /** llm=模型生成；fallback=仅使用用户输入 */
  source: 'llm' | 'fallback'
}

export const MAX_KEYWORDS = 12

const KEYWORD_TOOL: FunctionToolDefinition = {
  type: 'function',
  function: {
    name: 'plan_job_keywords',
    description: '生成用于岗位搜索的同义、相邻与可迁移岗位关键词矩阵',
    parameters: {
      type: 'object',
      properties: {
        keywords: {
          type: 'array',
          maxItems: MAX_KEYWORDS,
          items: {
            type: 'object',
            properties: {
              term: { type: 'string', description: '岗位搜索词，建议 2–12 个字' },
              kind: { type: 'string', enum: ['synonym', 'adjacent', 'transferable'] },
              priority: { type: 'number', description: '0–100，越大越优先' },
            },
            required: ['term', 'kind', 'priority'],
          },
        },
      },
      required: ['keywords'],
    },
  },
}

const keywordSchema = z.object({
  term: z.string().trim().min(1).max(32),
  kind: z.enum(['synonym', 'adjacent', 'transferable']),
  priority: z.number().min(0).max(100).default(50),
})

const outputSchema = z.object({
  keywords: z
    .array(keywordSchema)
    .min(1)
    .max(MAX_KEYWORDS * 2),
})

const defaultInvoke = async (
  messages: ChatMessage[],
  tool: FunctionToolDefinition,
): Promise<string> =>
  invokeChatWithTools({ temperature: 0.4, feature: 'job_match' }, messages, [tool], {
    type: 'function',
    function: { name: tool.function.name },
  })

const buildMessages = (options: GenerateKeywordsOptions): ChatMessage[] => [
  {
    role: 'system',
    content: `你是求职搜索策略助手。根据目标岗位与求职者画像，生成 BOSS 直聘的搜索词矩阵。
规则：
1. 6–12 个词，覆盖三类：
   - synonym：目标岗位的同义叫法
   - adjacent：职责相近、门槛接近的相邻岗位
   - transferable：求职者现有背景可迁移过去的岗位
2. 每类至少 1 个；词要能直接用于搜索，不要句子、不要城市、不要薪资。
3. priority 0–100：同义词最高，相邻次之，可迁移最低。
4. 不要生成目标岗位明确排除的方向。
5. 只输出 JSON：{"keywords":[{"term":"...","kind":"synonym","priority":90}]}。`,
  },
  {
    role: 'user',
    content: JSON.stringify({
      target: options.target,
      profile: options.profile,
    }),
  },
]

/** 去重（忽略大小写与首尾空格）、截断超限、修正优先级 */
export const normalizeKeywords = (items: JobKeyword[]): JobKeyword[] => {
  const seen = new Set<string>()
  const result: JobKeyword[] = []
  for (const item of items) {
    const term = item.term.trim().slice(0, 32)
    const key = term.toLowerCase()
    if (!term || seen.has(key)) continue
    seen.add(key)
    result.push({
      term,
      kind: item.kind,
      priority: Math.round(Math.min(100, Math.max(0, item.priority))),
    })
    if (result.length >= MAX_KEYWORDS) break
  }
  return result
}

/** 解析 LLM 输出；结构非法返回 null */
export const parseKeywordOutput = (raw: string): JobKeyword[] | null => {
  const parsed = outputSchema.safeParse(parseLooseJson(raw))
  if (!parsed.success) return null
  const keywords = normalizeKeywords(parsed.data.keywords)
  return keywords.length > 0 ? keywords : null
}

const fallbackKeywords = (target: PlanTarget): JobKeyword[] =>
  normalizeKeywords(
    [target.title, ...target.aliases].map((term, index) => ({
      term,
      kind: 'synonym' as const,
      priority: Math.max(60, 100 - index * 5),
    })),
  )

export const generateKeywords = async (options: GenerateKeywordsOptions): Promise<KeywordPlan> => {
  const fallback = fallbackKeywords(options.target)

  try {
    const invoke = options.invoke ?? defaultInvoke
    const raw = await invoke(buildMessages(options), KEYWORD_TOOL)
    const keywords = parseKeywordOutput(raw)
    if (!keywords) {
      logger.warn('jobs.plan', '检索词输出非法，回退用户输入', { title: options.target.title })
      return { keywords: fallback, source: 'fallback' }
    }
    // 保证主词一定在矩阵里，避免模型遗漏
    return {
      keywords: normalizeKeywords([
        { term: options.target.title, kind: 'synonym', priority: 100 },
        ...keywords,
      ]),
      source: 'llm',
    }
  } catch (err) {
    logger.warn('jobs.plan', '检索词生成失败，回退用户输入', {
      error: (err as Error).message,
      title: options.target.title,
    })
    return { keywords: fallback, source: 'fallback' }
  }
}
