/**
 * 岗位发现配置 — 环境变量读取与默认值
 *
 * 默认值对应已确认参数：只保留当天活跃、单次最多 5 页、最低分 60、保留 90 天。
 */

import type { ActiveScope } from './types.js'

const readInt = (name: string, fallback: number, min: number, max: number): number => {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

const readActiveScope = (): ActiveScope => {
  const value = process.env.JOB_ACTIVE_SCOPE
  return value === '3d' || value === 'week' ? value : 'today'
}

export const jobConfig = {
  get activeScope(): ActiveScope {
    return readActiveScope()
  },
  /** 单次采集页数上限：默认 5，最大 5 */
  get maxPages(): number {
    return readInt('JOB_SEARCH_MAX_PAGES', 5, 1, 5)
  },
  /** 默认列表最低匹配分 */
  get minScore(): number {
    return readInt('JOB_MATCH_MIN_SCORE', 60, 0, 100)
  },
  /** 单次 LLM 打分的岗位数量 */
  get matchBatchSize(): number {
    return readInt('JOB_MATCH_BATCH_SIZE', 8, 1, 20)
  },
  /** 岗位数据保留天数 */
  get retentionDays(): number {
    return readInt('JOB_RETENTION_DAYS', 90, 1, 3650)
  },
  /** 个人画像缓存时长 */
  get profileCacheTtlMs(): number {
    return readInt('JOB_PROFILE_CACHE_TTL_MS', 10 * 60 * 1000, 0, 24 * 60 * 60 * 1000)
  },
}
