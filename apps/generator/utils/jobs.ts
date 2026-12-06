/**
 * 岗位发现 — 前端类型与桌面端桥接
 *
 * 接口字段与 apps/server/src/services/jobs 保持一致；
 * 采集能力只在 Electron 中注入到 window.desktop.jobs。
 */

export type JobActiveLevel = 'now' | 'today' | 'three_days' | 'week' | 'month' | 'stale' | 'unknown'

export type MatchStatus = 'new' | 'shortlisted' | 'applied' | 'ignored'

/** 匹配结果筛选项 */
export interface JobFilterValue {
  minScore: number
  status: MatchStatus | ''
  onlyNew: boolean
}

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
  activeScope: 'today' | '3d' | 'week'
  maxPages: number
  createdAt: number
  updatedAt: number
}

/** 新建/更新目标时提交的字段 */
export interface JobTargetInput {
  id?: string
  title: string
  aliases: string[]
  cities: string[]
  salaryMin: number | null
  salaryMax: number | null
  yearsMin: number | null
  yearsMax: number | null
  industries: string[]
  excludes: string[]
  activeScope: 'today' | '3d' | 'week'
  maxPages: number
}

/** 一次采集任务，结果按 startedAt 隔离 */
export interface JobRun {
  id: string
  userId: string
  libraryId: string
  targetId: string
  status: 'pending' | 'running' | 'done' | 'failed'
  pageTotal: number
  pageDone: number
  collected: number
  inserted: number
  updated: number
  error: string | null
  startedAt: number
  finishedAt: number | null
  createdAt: number
  updatedAt: number
}

export interface JobPosting {
  id: string
  platform: string
  externalId: string | null
  title: string
  company: string | null
  companySize: string | null
  industry: string | null
  salaryDesc: string | null
  city: string | null
  district: string | null
  experience: string | null
  education: string | null
  skills: string[]
  jdText: string | null
  activeLabel: string | null
  activeLevel: JobActiveLevel
  publisher: string | null
  url: string | null
  firstSeenAt?: number
  lastSeenAt?: number
  seenCount?: number
}

export interface JobMatch {
  id: string
  targetId: string
  postingId: string
  score: number
  finalScore?: number
  hardMatch?: Record<string, boolean>
  transferable: string[]
  gaps: string[]
  reason: string
  matchFailed: boolean
  status: MatchStatus
  createdAt: number
  updatedAt: number
  posting: JobPosting
}

export interface JobPlanResponse {
  targetId: string
  keywords: JobKeyword[]
  source: string
  profile: {
    summary: string
    skills: string[]
    highlights: string[]
    grounded: boolean
  }
}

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

/** 与 apps/desktop/src/shared/jobs.ts 的 JobCollectorState 对齐 */
export interface JobCollectorState {
  phase: JobCollectorPhase
  targetId: string | null
  runId: string | null
  keyword: string | null
  keywordIndex: number
  keywordTotal: number
  page: number
  pageTotal: number
  collected: number
  inserted: number
  updated: number
  dropped: number
  message: string
  error: string | null
  updatedAt: number
}

export interface DesktopJobsBridge {
  startSearch(options: {
    targetId: string
    keywords: Array<string | { term: string; priority?: number }>
    maxPages?: number
    cityCode?: string
  }): Promise<{ ok: boolean; runId?: string; error?: string }>
  stopSearch(): Promise<{ ok: boolean; error?: string }>
  openLogin(): Promise<{ ok: boolean; error?: string }>
  resume(): Promise<{ ok: boolean; error?: string }>
  getState(): Promise<JobCollectorState>
  onStatus(listener: (state: JobCollectorState) => void): () => void
}

/** 仅在 Electron 中存在；浏览器访问返回 null */
export const getDesktopJobs = (): DesktopJobsBridge | null => {
  if (typeof window === 'undefined') return null
  const desktop = (window as unknown as { desktop?: { jobs?: DesktopJobsBridge } }).desktop
  return desktop?.jobs ?? null
}

export const ACTIVE_LEVEL_LABEL: Record<JobActiveLevel, string> = {
  now: '当前在线',
  today: '今日活跃',
  three_days: '3日内活跃',
  week: '本周活跃',
  month: '本月活跃',
  stale: '长期未活跃',
  unknown: '活跃度未知',
}

export const MATCH_STATUS_LABEL: Record<MatchStatus, string> = {
  new: '待处理',
  shortlisted: '已收藏',
  applied: '已投递',
  ignored: '已忽略',
}

export const isFreshLevel = (level: JobActiveLevel): boolean => level === 'now' || level === 'today'

/** 采集器是否处于进行中 */
export const isCollectorRunning = (phase?: JobCollectorPhase): boolean =>
  phase === 'navigating' ||
  phase === 'extracting' ||
  phase === 'page-done' ||
  phase === 'login' ||
  phase === 'captcha'

/** BOSS 城市编码（常用城市） */
const CITY_CODE_MAP: Record<string, string> = {
  全国: '100010000',
  北京: '101010100',
  上海: '101020100',
  天津: '101030100',
  重庆: '101040100',
  广州: '101280100',
  深圳: '101280600',
  杭州: '101210100',
  南京: '101190100',
  苏州: '101190400',
  成都: '101270100',
  武汉: '101200100',
  西安: '101110100',
  长沙: '101250100',
  郑州: '101180100',
  青岛: '101120200',
  合肥: '101220100',
  厦门: '101230200',
  福州: '101230100',
  济南: '101120100',
  大连: '101070200',
  沈阳: '101070100',
  宁波: '101210400',
  东莞: '101281600',
  佛山: '101280800',
  无锡: '101190200',
  昆明: '101290100',
  南昌: '101240100',
  贵阳: '101260100',
  石家庄: '101090100',
  太原: '101100100',
  哈尔滨: '101050100',
  长春: '101060100',
  南宁: '101300100',
  海口: '101310100',
  兰州: '101160100',
  乌鲁木齐: '101130100',
  呼和浩特: '101080100',
  银川: '101170100',
  西宁: '101150100',
  拉萨: '101140100',
  珠海: '101280700',
  中山: '101281700',
  惠州: '101280300',
  温州: '101210700',
  嘉兴: '101210300',
  绍兴: '101210500',
  金华: '101210900',
  台州: '101210600',
  泉州: '101230500',
  常州: '101191100',
  南通: '101190500',
}

/** 取目标城市中的第一个，映射为 BOSS 城市编码；未识别返回 undefined */
export const resolveCityCode = (cities: string[]): string | undefined => {
  const first = (cities[0] ?? '').trim().replace(/市$/, '')
  if (!first) return undefined
  return CITY_CODE_MAP[first]
}
