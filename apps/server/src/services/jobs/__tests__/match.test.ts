import { describe, expect, it } from 'vitest'

import {
  hardFilter,
  matchPostings,
  parseExperienceRange,
  parseMatchOutput,
  parseSalaryRange,
  type MatchablePosting,
  type MatchTarget,
} from '../match.js'

const target: MatchTarget = {
  id: 'target-1',
  title: '售前工程师',
  aliases: ['解决方案工程师'],
  cities: ['上海'],
  salaryMin: 20,
  salaryMax: 40,
  yearsMin: 3,
  yearsMax: 8,
  industries: [],
  excludes: ['外包', '驻场'],
}

const posting = (patch: Partial<MatchablePosting> = {}): MatchablePosting => ({
  id: 'posting-1',
  title: '售前工程师',
  company: '某科技公司',
  industry: '企业服务',
  salaryDesc: '20-35K',
  city: '上海',
  experience: '3-5年',
  education: '本科',
  skills: ['方案设计'],
  jdText: '负责客户方案与 POC',
  activeLevel: 'today',
  firstSeenAt: Date.now(),
  lastSeenAt: Date.now(),
  ...patch,
})

const profile = { summary: '5 年后端与售前经验', skills: ['方案设计'], highlights: [] }

describe('parseSalaryRange', () => {
  it('解析 K / 万 / 以上 / 面议', () => {
    expect(parseSalaryRange('15-25K·13薪')).toEqual({ min: 15, max: 25 })
    expect(parseSalaryRange('1.5-2万')).toEqual({ min: 15, max: 20 })
    expect(parseSalaryRange('20K以上')).toEqual({ min: 20, max: null })
    expect(parseSalaryRange('面议')).toBeNull()
    expect(parseSalaryRange('100-150元/天')).toBeNull()
  })
})

describe('parseExperienceRange', () => {
  it('解析区间 / 以上 / 应届 / 不限', () => {
    expect(parseExperienceRange('3-5年')).toEqual({ min: 3, max: 5 })
    expect(parseExperienceRange('5年以上')).toEqual({ min: 5, max: null })
    expect(parseExperienceRange('应届生')).toEqual({ min: 0, max: 1 })
    expect(parseExperienceRange('经验不限')).toBeNull()
  })
})

describe('hardFilter', () => {
  it('全部满足时通过', () => {
    const result = hardFilter(target, posting())
    expect(result.passed).toBe(true)
    expect(result.reasons).toEqual([])
  })

  it('城市、薪资、年限、排除项不满足时失败', () => {
    expect(hardFilter(target, posting({ city: '北京' })).hardMatch.city).toBe(false)
    expect(hardFilter(target, posting({ salaryDesc: '10-15K' })).hardMatch.salary).toBe(false)
    expect(hardFilter(target, posting({ experience: '10年以上' })).hardMatch.years).toBe(false)
    expect(hardFilter(target, posting({ company: '某外包公司' })).hardMatch.excludes).toBe(false)
  })

  it('岗位缺失字段时不硬性排除', () => {
    const result = hardFilter(
      { ...target, cities: [], salaryMin: null, yearsMax: null },
      posting({ city: null, salaryDesc: null, experience: null }),
    )
    expect(result.passed).toBe(true)
  })
})

describe('parseMatchOutput', () => {
  it('只保留本批 postingId，并限制 gaps / transferable 数量', () => {
    const parsed = parseMatchOutput(
      JSON.stringify({
        matches: [
          {
            postingId: 'a',
            score: 120,
            transferable: ['1', '2', '3', '4', '5', '6'],
            gaps: ['1', '2', '3', '4'],
            reason: '  值得投  ',
          },
          { postingId: 'unknown', score: 90, transferable: [], gaps: [], reason: '' },
        ],
      }),
      ['a'],
    )
    expect(parsed?.size).toBe(1)
    expect(parsed?.get('a')?.score).toBe(100)
    expect(parsed?.get('a')?.transferable).toHaveLength(5)
    expect(parsed?.get('a')?.gaps).toHaveLength(3)
    expect(parsed?.get('a')?.reason).toBe('值得投')
  })

  it('非法输出返回 null', () => {
    expect(parseMatchOutput('nope', ['a'])).toBeNull()
    expect(parseMatchOutput('{"matches":"x"}', ['a'])).toBeNull()
  })
})

describe('matchPostings', () => {
  it('硬性失败单独返回，其余交给 LLM 打分', async () => {
    const calls: number[] = []
    const outcomes = await matchPostings({
      target,
      profile,
      postings: [posting({ id: 'a' }), posting({ id: 'hard', city: '北京' })],
      invoke: async (messages) => {
        calls.push(messages.length)
        const payload = JSON.parse(messages[1].content) as {
          postings: Array<{ postingId: string }>
        }
        return JSON.stringify({
          matches: payload.postings.map((item) => ({
            postingId: item.postingId,
            score: 88,
            transferable: ['后端经验 → 技术方案'],
            gaps: ['缺少投标经验'],
            reason: '经历匹配',
          })),
        })
      },
    })

    expect(calls).toHaveLength(1)
    const hard = outcomes.find((item) => item.postingId === 'hard')
    const ok = outcomes.find((item) => item.postingId === 'a')
    expect(hard?.hardFailed).toBe(true)
    expect(hard?.score).toBe(0)
    expect(ok?.score).toBe(88)
    expect(ok?.hardFailed).toBe(false)
    expect(ok?.hardMatch.city).toBe(true)
    expect(ok?.transferable).toEqual(['后端经验 → 技术方案'])
  })

  it('LLM 缺失某条时只把该条标记为匹配失败', async () => {
    const outcomes = await matchPostings({
      target,
      profile,
      postings: [posting({ id: 'a' }), posting({ id: 'b' })],
      invoke: async () =>
        JSON.stringify({
          matches: [{ postingId: 'a', score: 70, transferable: [], gaps: [], reason: 'ok' }],
        }),
    })
    expect(outcomes.find((item) => item.postingId === 'a')?.matchFailed).toBe(false)
    expect(outcomes.find((item) => item.postingId === 'b')?.matchFailed).toBe(true)
  })

  it('首次失败后重试一次', async () => {
    let calls = 0
    const outcomes = await matchPostings({
      target,
      profile,
      postings: [posting({ id: 'a' })],
      invoke: async () => {
        calls += 1
        if (calls === 1) throw new Error('timeout')
        return JSON.stringify({
          matches: [{ postingId: 'a', score: 75, transferable: [], gaps: [], reason: 'retry ok' }],
        })
      },
    })
    expect(calls).toBe(2)
    expect(outcomes[0].score).toBe(75)
    expect(outcomes[0].matchFailed).toBe(false)
  })
})
