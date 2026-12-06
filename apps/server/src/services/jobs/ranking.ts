/**
 * 匹配排序 — 匹配分 × 活跃度权重 × 新鲜度权重
 *
 * 硬性条件不满足的岗位（hardFailed）不进入默认排序；
 * 长期挂岗（首次看到超过 14 天仍在）只降权，不删除。
 */

import type { ActiveLevel } from './types.js'

const DAY_MS = 86_400_000
const LONG_STANDING_DAYS = 14

const ACTIVITY_WEIGHTS: Record<ActiveLevel, number> = {
  now: 1,
  today: 0.92,
  three_days: 0.8,
  week: 0.6,
  month: 0.4,
  stale: 0.2,
  unknown: 0,
}

export const activityWeight = (level: ActiveLevel): number => ACTIVITY_WEIGHTS[level] ?? 0

export interface FreshnessInput {
  firstSeenAt: number
  lastSeenAt: number
  now?: number
}

/** 新鲜度：按最后看到时间衰减；长期挂岗再乘 0.9 */
export const freshnessWeight = (input: FreshnessInput): number => {
  const now = input.now ?? Date.now()
  const ageDays = Math.max(0, (now - input.lastSeenAt) / DAY_MS)
  const bySeen =
    ageDays <= 1 ? 1 : ageDays <= 3 ? 0.95 : ageDays <= 7 ? 0.85 : ageDays <= 30 ? 0.7 : 0.5
  const standingDays = (now - input.firstSeenAt) / DAY_MS
  return bySeen * (standingDays > LONG_STANDING_DAYS ? 0.9 : 1)
}

export interface RankableMatch {
  score: number
  activeLevel: ActiveLevel
  firstSeenAt: number
  lastSeenAt: number
  hardFailed?: boolean
}

export type RankedMatch<T extends RankableMatch> = T & { finalScore: number }

const clampScore = (score: number): number => Math.min(100, Math.max(0, score))

export const finalScore = (item: RankableMatch, now = Date.now()): number => {
  if (item.hardFailed) return 0
  const score = clampScore(item.score) * activityWeight(item.activeLevel)
  const freshness = freshnessWeight({
    firstSeenAt: item.firstSeenAt,
    lastSeenAt: item.lastSeenAt,
    now,
  })
  return Math.round(score * freshness * 100) / 100
}

/** 过滤硬性失败，按最终分降序 */
export const rankMatches = <T extends RankableMatch>(
  items: T[],
  now = Date.now(),
): Array<RankedMatch<T>> =>
  items
    .filter((item) => !item.hardFailed)
    .map((item) => ({ ...item, finalScore: finalScore(item, now) }))
    .sort((a, b) => b.finalScore - a.finalScore)
