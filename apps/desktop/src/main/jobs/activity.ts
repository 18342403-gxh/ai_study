/**
 * 招聘者活跃度解析（采集端）
 *
 * 与服务端 services/jobs/activity.ts 保持同一套规则：
 * 采集端负责把页面文案转成等级，仅 now / today 视为「当天活跃」。
 * 服务端入库时会再次解析，这里的结果用于本地统计与提前过滤。
 */

export type ActiveLevel = 'now' | 'today' | 'three_days' | 'week' | 'month' | 'stale' | 'unknown'

const LEVEL_RANK: Record<ActiveLevel, number> = {
  now: 6,
  today: 5,
  three_days: 4,
  week: 3,
  month: 2,
  stale: 1,
  unknown: 0,
}

/** 从强到弱匹配，避免「半年前活跃」被「在线」误命中 */
const PATTERNS: Array<{ level: ActiveLevel; re: RegExp }> = [
  { level: 'now', re: /当前在线|刚刚在线|刚刚活跃|在线/ },
  { level: 'stale', re: /半年前|一年前|更早|很久前|年前活跃/ },
  { level: 'month', re: /本月活跃|近一个月|一个月内活跃|月内活跃/ },
  { level: 'week', re: /本周活跃|一周内活跃|近一周活跃|周内活跃/ },
  { level: 'three_days', re: /3日内活跃|三日内活跃|近3日活跃|近三天活跃|三日活跃/ },
  { level: 'today', re: /今日活跃|今天活跃|当天活跃|当日活跃/ },
]

/** 统一全角字符与空白 */
const normalizeLabel = (label: string): string =>
  label
    .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '')

export const parseActiveLevel = (label?: string | null): ActiveLevel => {
  if (!label) return 'unknown'
  const text = normalizeLabel(label)
  if (!text) return 'unknown'
  for (const { level, re } of PATTERNS) {
    if (re.test(text)) return level
  }
  return 'unknown'
}

/** 默认只保留当天活跃 */
export const isFreshActive = (level: ActiveLevel): boolean => level === 'now' || level === 'today'

/** 多条文案取最强等级 */
export const pickStrongestActiveLevel = (labels: Array<string | null | undefined>): ActiveLevel =>
  labels.reduce<ActiveLevel>((best, label) => {
    const level = parseActiveLevel(label)
    return LEVEL_RANK[level] > LEVEL_RANK[best] ? level : best
  }, 'unknown')
