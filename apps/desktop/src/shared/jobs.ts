/**
 * 岗位采集 — 主进程 / preload / 渲染进程共用的类型
 *
 * 只放纯类型，不引入 electron 或 node 依赖，保证 preload 与页面都能安全引用。
 */

/** 采集阶段 */
export type JobCollectorPhase =
  | 'idle'
  | 'navigating'
  | 'extracting'
  | 'page-done'
  | 'login'
  | 'captcha'
  | 'done'
  | 'error'
  | 'stopped'

/** 采集进度快照，主进程通过 JOBS.STATUS 事件推送 */
export interface JobCollectorState {
  phase: JobCollectorPhase
  targetId: string | null
  runId: string | null
  /** 当前检索词 */
  keyword: string | null
  /** 当前是第几个检索词（从 0 开始） */
  keywordIndex: number
  keywordTotal: number
  /** 当前页（从 1 开始） */
  page: number
  /** 本次任务总页数上限 */
  pageTotal: number
  /** 已提取条数（含服务端判定的非当天活跃） */
  collected: number
  /** 新入库条数 */
  inserted: number
  /** 更新已有条数 */
  updated: number
  /** 因非当天活跃被丢弃条数 */
  dropped: number
  /** 面向用户的中文提示 */
  message: string
  /** 失败原因，仅 phase=error 时有值 */
  error: string | null
  updatedAt: number
}

/** 开始采集的入参 */
export interface JobSearchOptions {
  targetId: string
  /** 检索词：字符串或 { term, priority }，按 priority 降序执行 */
  keywords: Array<string | { term: string; priority?: number }>
  /** 页数上限，1–5，默认 5 */
  maxPages?: number
  /** BOSS 城市编码，默认 101010100（北京） */
  cityCode?: string
}

export interface JobSearchStartResult {
  ok: boolean
  runId?: string
  error?: string
}

export interface JobActionResult {
  ok: boolean
  error?: string
}

/** 采集窗口提取出的单条原始岗位（尚未做活跃度分级） */
export interface RawPagePosting {
  /** 在当页卡片列表中的下标，用于点击详情 */
  index?: number
  title: string
  company?: string
  companySize?: string
  industry?: string
  salaryDesc?: string
  city?: string
  district?: string
  experience?: string
  education?: string
  skills?: string[]
  /** 原始活跃文案，如「今日活跃」 */
  activeLabel?: string
  publisher?: string
  url?: string
  externalId?: string
}

/** 一页的提取结果 */
export interface ExtractResult {
  source: 'api' | 'dom' | 'none'
  postings: RawPagePosting[]
}
