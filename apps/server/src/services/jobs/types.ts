/**
 * 岗位发现服务端类型 — 与 packages/shared/src/types/job.ts 保持一致
 *
 * 说明：server 的 tsconfig 以本目录为 rootDir，不能直接引用 shared 源码；
 * shared 版本供前端使用，字段变更时两边同步。
 */

export type ActiveLevel = 'now' | 'today' | 'three_days' | 'week' | 'month' | 'stale' | 'unknown'

export type ActiveScope = 'today' | '3d' | 'week'

export type JobKeywordKind = 'synonym' | 'adjacent' | 'transferable'

export interface JobKeyword {
  term: string
  kind: JobKeywordKind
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

export interface JobPostingInput {
  platform?: string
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
  activeLabel?: string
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
  matchFailed: boolean
  status: MatchStatus
  createdAt: number
  updatedAt: number
  finalScore?: number
  posting?: JobPosting
}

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
