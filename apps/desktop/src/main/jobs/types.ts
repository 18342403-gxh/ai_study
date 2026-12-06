/**
 * 岗位采集 — 主进程内部类型与状态事件
 *
 * 对渲染进程可见的类型统一放在 src/shared/jobs.ts，这里只放主进程私有结构。
 */

import type { JobCollectorPhase, JobCollectorState } from '../../shared/jobs.js'

export type { JobCollectorState, JobCollectorPhase }

/** 状态机事件 */
export type CollectorEvent =
  | { type: 'START'; targetId: string; runId: string; pageTotal: number }
  | {
      type: 'NAVIGATE'
      keyword: string
      keywordIndex: number
      keywordTotal: number
      page: number
    }
  | { type: 'EXTRACT'; keyword: string; page: number }
  | {
      type: 'PAGE_DONE'
      page: number
      collected: number
      inserted: number
      updated: number
      dropped: number
    }
  | { type: 'LOGIN'; message: string }
  | { type: 'CAPTCHA'; message: string }
  | { type: 'RESUME' }
  | { type: 'FINISH' }
  | { type: 'FAIL'; error: string }
  | { type: 'STOP' }

/** 搜索页计划项：第几个检索词的第几页 */
export interface PagePlanItem {
  keyword: string
  keywordIndex: number
  keywordTotal: number
  page: number
}

/** 服务端 ingest 返回的统计 */
export interface IngestResponse {
  received: number
  normalized: number
  inserted: number
  updated: number
  droppedInvalid: number
  droppedInactive: number
  duplicates: number
}

/** 单次 fetch 的统一返回 */
export interface ApiResult<T> {
  status: number
  data: T | null
  error?: string
}
