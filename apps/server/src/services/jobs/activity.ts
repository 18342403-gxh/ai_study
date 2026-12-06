/**
 * 招聘者活跃度解析 — 采集到的原始文案 → 等级
 *
 * 规则（与方案一致）：默认只保留 now（当前在线/刚刚活跃）与 today（今日活跃）。
 * three_days/week/month/stale 仅用于统计与后续扩展，不进默认列表。
 */

import type { ActiveLevel } from './types.js'

/** 等级强度：用于同一岗位出现多条文案时取最强值 */
const LEVEL_RANK: Record<ActiveLevel, number> = {
  now: 6,
  today: 5,
  three_days: 4,
  week: 3,
  month: 2,
  stale: 1,
  unknown: 0,
}

/** 匹配顺序从强到弱，避免「半年前活跃」被「月活跃」误命中 */
const PATTERNS: Array<{ level: ActiveLevel; re: RegExp }> = [
  { level: 'now', re: /当前在线|刚刚在线|刚刚活跃|在线/ },
  { level: 'stale', re: /半年前|一年前|更早|很久前|年前活跃/ },
  { level: 'month', re: /本月活跃|近一个月|一个月内活跃|月内活跃/ },
  { level: 'week', re: /本周活跃|一周内活跃|近一周活跃|周内活跃/ },
  { level: 'three_days', re: /3日内活跃|三日内活跃|近3日活跃|近三天活跃|三日活跃/ },
  { level: 'today', re: /今日活跃|今天活跃|当天活跃|当日活跃/ },
]

/** 统一全角字符与空白，避免「３日内活跃」等文案漏判 */
const normalizeLabel = (label: string): string =>
  label
    .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')

/** 解析单条活跃文案；空值或无法识别返回 unknown */
export const parseActiveLevel = (label?: string | null): ActiveLevel => {
  if (!label) return 'unknown'
  const text = normalizeLabel(label)
  if (!text) return 'unknown'
  for (const { level, re } of PATTERNS) {
    if (re.test(text)) return level
  }
  return 'unknown'
}

/** 默认列表只保留当天活跃 */
export const FRESH_ACTIVE_LEVELS: readonly ActiveLevel[] = ['now', 'today']

export const isFreshActive = (level: ActiveLevel): boolean => level === 'now' || level === 'today'

/** 多条文案取最强等级 */
export const pickStrongestActiveLevel = (labels: Array<string | null | undefined>): ActiveLevel =>
  labels.reduce<ActiveLevel>((best, label) => {
    const level = parseActiveLevel(label)
    return LEVEL_RANK[level] > LEVEL_RANK[best] ? level : best
  }, 'unknown')

/** 是否为合法等级（外部输入校验用） */
export const isActiveLevel = (value: unknown): value is ActiveLevel =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(LEVEL_RANK, value)
