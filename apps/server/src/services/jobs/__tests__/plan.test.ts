import { describe, expect, it } from 'vitest'

import { MAX_KEYWORDS, generateKeywords, normalizeKeywords, parseKeywordOutput } from '../plan.js'

const target = {
  title: '售前工程师',
  aliases: ['解决方案工程师'],
  cities: ['上海'],
  excludes: ['外包'],
}

const profile = { summary: '5 年后端经验，做过客户方案', skills: ['TypeScript'], highlights: [] }

describe('normalizeKeywords', () => {
  it('去重、截断超限并修正优先级', () => {
    const items = Array.from({ length: 20 }, (_, index) => ({
      term: index < 2 ? '售前工程师' : `岗位${index}`,
      kind: 'synonym' as const,
      priority: -10,
    }))
    const result = normalizeKeywords(items)
    expect(result).toHaveLength(MAX_KEYWORDS)
    expect(result[0].term).toBe('售前工程师')
    expect(result[0].priority).toBe(0)
    expect(new Set(result.map((item) => item.term)).size).toBe(result.length)
  })
})

describe('parseKeywordOutput', () => {
  it('接受合法 JSON，拒绝结构非法输出', () => {
    const valid = parseKeywordOutput(
      '```json\n{"keywords":[{"term":"技术售前","kind":"synonym","priority":90}]}\n```',
    )
    expect(valid).toEqual([{ term: '技术售前', kind: 'synonym', priority: 90 }])

    expect(parseKeywordOutput('not json')).toBeNull()
    expect(parseKeywordOutput('{"keywords":[]}')).toBeNull()
    expect(parseKeywordOutput('{"keywords":[{"term":"x","kind":"bad","priority":1}]}')).toBeNull()
  })
})

describe('generateKeywords', () => {
  it('LLM 成功时保证主词在首位', async () => {
    const plan = await generateKeywords({
      target,
      profile,
      invoke: async () =>
        JSON.stringify({
          keywords: [
            { term: '技术售前', kind: 'synonym', priority: 90 },
            { term: '实施顾问', kind: 'adjacent', priority: 60 },
          ],
        }),
    })
    expect(plan.source).toBe('llm')
    expect(plan.keywords[0]).toEqual({ term: '售前工程师', kind: 'synonym', priority: 100 })
    expect(plan.keywords.map((item) => item.term)).toContain('实施顾问')
  })

  it('LLM 失败时回退主词与 aliases', async () => {
    const plan = await generateKeywords({
      target,
      profile,
      invoke: async () => {
        throw new Error('llm down')
      },
    })
    expect(plan.source).toBe('fallback')
    expect(plan.keywords.map((item) => item.term)).toEqual(['售前工程师', '解决方案工程师'])
  })

  it('LLM 输出非法时回退', async () => {
    const plan = await generateKeywords({
      target,
      profile,
      invoke: async () => '{"keywords": "oops"}',
    })
    expect(plan.source).toBe('fallback')
  })
})
