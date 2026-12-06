/**
 * 岗位发现类型 — 服务端采集、匹配与前端展示共用
 * 约定：出入参 camelCase，时间为毫秒时间戳
 */

/** 招聘者活跃度分级：默认列表只保留 now / today */
export type ActiveLevel = 'now' | 'today' | 'three_days' | 'week' | 'month' | 'stale' | 'unknown'

/** 求职目标活跃范围；当前仅 today 生效 */
export type ActiveScope = 'today' | '3d' | 'week'

/** 检索词类型：同义 / 相邻 / 可迁移 */
export type JobKeywordKind = 'synonym' | 'adjacent' | 'transferable'

export interface JobKeyword {
  term: string
  kind: JobKeywordKind
  /** 优先级 0–100，数值越大越优先 */
  priority: number
}

export interface JobTarget {
  id: string
  userId: string
  libraryId: string
  title: string
  aliases: string[]
  cities: string[]
  salaryMin: number | null
  salaryMax: number | null
  yearsMin: number | null
  yearsMax: number | null
  industries: string[]
  excludes: string[]
  activeScope: ActiveScope
  maxPages: number
  createdAt: number
  updatedAt: number
}

export interface JobTargetInput {
  title: string
  aliases?: string[]
  cities?: string[]
  salaryMin?: number | null
  salaryMax?: number | null
  yearsMin?: number | null
  yearsMax?: number | null
  industries?: string[]
  excludes?: string[]
  activeScope?: ActiveScope
  maxPages?: number
}

/** 采集器回传的单条岗位 */
export interface JobPostingInput {
  platform?: 'boss'
  /** 平台岗位 ID；缺失时由服务端按标题+公司+城市+薪资生成哈希 */
  externalId?: string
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
  jdText?: string
  /** 原始活跃文案，如「今日活跃」 */
  activeLabel?: string
  /** 已知活跃等级时可直接传入，优先于文案解析 */
  activeLevel?: ActiveLevel
  publisher?: string
  url?: string
  raw?: Record<string, unknown>
}

export interface JobPosting {
  id: string
  platform: string
  externalId: string
  title: string
  company: string
  companySize: string | null
  industry: string | null
  salaryDesc: string | null
  city: string | null
  district: string | null
  experience: string | null
  education: string | null
  skills: string[]
  jdText: string
  activeLabel: string | null
  activeLevel: ActiveLevel
  publisher: string | null
  url: string | null
  seenCount: number
  firstSeenAt: number
  lastSeenAt: number
}

/** 投递状态 */
export type MatchStatus = 'new' | 'shortlisted' | 'applied' | 'ignored'

export interface JobMatch {
  id: string
  targetId: string
  postingId: string
  score: number
  hardMatch: Record<string, boolean>
  transferable: string[]
  gaps: string[]
  reason: string
  /** LLM 打分失败，等待重新匹配 */
  matchFailed: boolean
  status: MatchStatus
  createdAt: number
  updatedAt: number
  /** 列表接口按 匹配分 × 活跃度 × 新鲜度 计算后的排序分 */
  finalScore?: number
  /** 列表接口可直接携带岗位详情 */
  posting?: JobPosting
}

/** 采集任务状态 */
export type RunStatus = 'pending' | 'running' | 'done' | 'failed'

export interface JobSearchRun {
  id: string
  userId: string
  libraryId: string
  targetId: string
  status: RunStatus
  pageTotal: number
  pageDone: number
  collected: number
  inserted: number
  updated: number
  error: string | null
  startedAt: number | null
  finishedAt: number | null
  createdAt: number
  updatedAt: number
}

/** 列表查询条件 */
export interface JobListQuery {
  targetId?: string
  activeLevel?: ActiveLevel
  minScore?: number
  status?: MatchStatus
  onlyNew?: boolean
  limit?: number
  offset?: number
}
