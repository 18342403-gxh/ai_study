import { describe, expect, it } from 'vitest'

import { activityWeight, finalScore, freshnessWeight, rankMatches } from '../ranking.js'

const NOW = 1_800_000_000_000
const DAY = 86_400_000

describe('activityWeight', () => {
  it('当天活跃权重最高，过期等级为 0', () => {
    expect(activityWeight('now')).toBe(1)
    expect(activityWeight('today')).toBe(0.92)
    expect(activityWeight('unknown')).toBe(0)
    expect(activityWeight('now')).toBeGreaterThan(activityWeight('today'))
  })
})

describe('freshnessWeight', () => {
  it('越久未出现权重越低', () => {
    const fresh = freshnessWeight({ firstSeenAt: NOW - DAY, lastSeenAt: NOW - DAY, now: NOW })
    const old = freshnessWeight({ firstSeenAt: NOW - DAY, lastSeenAt: NOW - 20 * DAY, now: NOW })
    expect(fresh).toBeGreaterThan(old)
  })

  it('长期挂岗额外降权', () => {
    const brief = freshnessWeight({
      firstSeenAt: NOW - 5 * DAY,
      lastSeenAt: NOW,
      now: NOW,
    })
    const standing = freshnessWeight({
      firstSeenAt: NOW - 20 * DAY,
      lastSeenAt: NOW,
      now: NOW,
    })
    expect(standing).toBeCloseTo(brief * 0.9, 5)
  })
})

describe('finalScore / rankMatches', () => {
  it('按匹配分与活跃度加权排序', () => {
    const items = [
      {
        id: 'today',
        score: 80,
        activeLevel: 'today' as const,
        firstSeenAt: NOW - DAY,
        lastSeenAt: NOW - DAY,
      },
      {
        id: 'now',
        score: 80,
        activeLevel: 'now' as const,
        firstSeenAt: NOW - DAY,
        lastSeenAt: NOW - DAY,
      },
    ]
    const ranked = rankMatches(items, NOW)
    expect(ranked.map((item) => item.id)).toEqual(['now', 'today'])
    expect(ranked[0].finalScore).toBeCloseTo(80, 5)
  })

  it('硬性失败被排除', () => {
    const ranked = rankMatches(
      [
        {
          id: 'fail',
          score: 100,
          activeLevel: 'now' as const,
          firstSeenAt: NOW,
          lastSeenAt: NOW,
          hardFailed: true,
        },
        {
          id: 'ok',
          score: 60,
          activeLevel: 'now' as const,
          firstSeenAt: NOW,
          lastSeenAt: NOW,
        },
      ],
      NOW,
    )
    expect(ranked.map((item) => item.id)).toEqual(['ok'])
    expect(
      finalScore(
        { score: 100, activeLevel: 'now', firstSeenAt: NOW, lastSeenAt: NOW, hardFailed: true },
        NOW,
      ),
    ).toBe(0)
  })
})
