/**
 * 岗位采集器（主进程）
 *
 * 职责：
 *   1. 创建独立采集窗口（partition: persist:boss，独立登录态，不读/不传 Cookie）
 *   2. 按「检索词 × 页码」计划导航、等待页面就绪、提取、每页回传入库
 *   3. 登录态 / 验证码检测，暂停等待用户处理，用户点「继续」后恢复
 *   4. 其余任何失败（网络、接口、结构变化）直接标记 failed，结束本轮；用户重新发起即可
 *
 * 约束：单窗口、串行、单次最多 5 页、页间随机 3–8 秒。
 */

import { BrowserWindow, session, shell } from 'electron'

import type {
  JobActionResult,
  JobCollectorState,
  JobSearchOptions,
  JobSearchStartResult,
  RawPagePosting,
  ExtractResult,
} from '../../shared/jobs.js'
import type { ApiResult, CollectorEvent, IngestResponse, PagePlanItem } from './types.js'
import { createInitialState, transition } from './state.js'
import { parseActiveLevel } from './activity.js'
import {
  DETECT_PAGE_STATE_SCRIPT,
  EXTRACT_PAGE_SCRIPT,
  buildCardDetailScript,
} from './extractor.js'

const BOSS_ORIGIN = 'https://www.zhipin.com'
/** 当前 BOSS 搜索页路径是复数 jobs；用单数会先跳一次安全校验 */
const SEARCH_PATH = '/web/geek/jobs'
const LOGIN_URL = 'https://www.zhipin.com/web/user/?ka=header-login'
/** BOSS 城市编码，默认北京；页面侧后续可让用户选择 */
const DEFAULT_CITY_CODE = '101010100'
const MAX_PAGES = 5
/** 等待用户处理登录/验证码的上限，超时按失败处理 */
const USER_WAIT_TIMEOUT_MS = 10 * 60 * 1000
/** 页面就绪检测超时 */
const PAGE_READY_TIMEOUT_MS = 30_000

/** 仅允许 BOSS 系域名在当前窗口内导航，其余交给系统浏览器 */
const ALLOWED_HOSTS = ['zhipin.com', 'bosszhipin.com']

const isAllowedHost = (rawUrl: string): boolean => {
  try {
    const url = new URL(rawUrl)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
    return ALLOWED_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  } catch {
    return false
  }
}

export interface JobCollectorDeps {
  /** 本地 BFF 地址（运行时变化，用函数取值） */
  serverUrl: () => string
  /** 状态推送（主进程 → 渲染进程） */
  onStatus: (state: JobCollectorState) => void
}

interface NormalizedOptions {
  targetId: string
  keywords: Array<{ term: string; priority: number }>
  maxPages: number
  cityCode: string
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** 页间随机等待 3–8 秒，降低被风控概率 */
const randomDelay = (): number => 3000 + Math.round(Math.random() * 5000)

/** 外部入参校验与归一化（IPC 来自渲染进程，不可信任） */
const normalizeOptions = (options: JobSearchOptions): NormalizedOptions | { error: string } => {
  const targetId = options && typeof options.targetId === 'string' ? options.targetId.trim() : ''
  if (!targetId) return { error: '缺少求职目标' }

  const list = options && Array.isArray(options.keywords) ? options.keywords : []
  const merged = new Map<string, number>()
  for (const item of list) {
    const term =
      typeof item === 'string' ? item : item && typeof item.term === 'string' ? item.term : ''
    const trimmed = term.trim()
    if (!trimmed) continue
    const rawPriority =
      typeof item === 'object' &&
      item &&
      typeof item.priority === 'number' &&
      Number.isFinite(item.priority)
        ? item.priority
        : 50
    merged.set(trimmed, Math.max(merged.get(trimmed) ?? 0, rawPriority))
  }
  const keywords = [...merged.entries()]
    .map(([term, priority]) => ({ term, priority }))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 8)
  if (keywords.length === 0) return { error: '缺少检索词，请先生成检索词矩阵' }

  const rawPages = Number(options.maxPages)
  const maxPages = Number.isFinite(rawPages)
    ? Math.min(MAX_PAGES, Math.max(1, Math.round(rawPages)))
    : MAX_PAGES
  const cityCode =
    typeof options.cityCode === 'string' && options.cityCode.trim()
      ? options.cityCode.trim()
      : DEFAULT_CITY_CODE

  return { targetId, keywords, maxPages, cityCode }
}

/** 轮转生成页面计划：先取每个词的第 1 页，再取第 2 页…直到达到页数上限 */
const buildPagePlan = (
  keywords: Array<{ term: string; priority: number }>,
  maxPages: number,
): PagePlanItem[] => {
  const plan: PagePlanItem[] = []
  const keywordTotal = keywords.length
  let page = 1
  while (plan.length < maxPages) {
    for (let index = 0; index < keywordTotal && plan.length < maxPages; index += 1) {
      plan.push({ keyword: keywords[index].term, keywordIndex: index, keywordTotal, page })
    }
    page += 1
  }
  return plan
}

/** 原始提取结果 → 服务端 ingest 入参 */
const toPostingInput = (raw: RawPagePosting, detail?: { activeLabel: string; jdText: string }) => {
  const activeLabel = (detail?.activeLabel || raw.activeLabel || '').trim().slice(0, 32)
  return {
    platform: 'boss' as const,
    externalId: raw.externalId ? raw.externalId.slice(0, 128) : undefined,
    title: raw.title.trim().slice(0, 256),
    company: raw.company ? raw.company.slice(0, 256) : undefined,
    companySize: raw.companySize ? raw.companySize.slice(0, 64) : undefined,
    industry: raw.industry ? raw.industry.slice(0, 128) : undefined,
    salaryDesc: raw.salaryDesc ? raw.salaryDesc.slice(0, 64) : undefined,
    city: raw.city ? raw.city.slice(0, 64) : undefined,
    district: raw.district ? raw.district.slice(0, 64) : undefined,
    experience: raw.experience ? raw.experience.slice(0, 64) : undefined,
    education: raw.education ? raw.education.slice(0, 64) : undefined,
    skills: Array.isArray(raw.skills)
      ? raw.skills
          .map((skill) => skill.slice(0, 40))
          .filter(Boolean)
          .slice(0, 20)
      : undefined,
    jdText: detail?.jdText ? detail.jdText.slice(0, 20_000) : undefined,
    activeLabel: activeLabel || undefined,
    activeLevel: activeLabel ? parseActiveLevel(activeLabel) : undefined,
    publisher: raw.publisher ? raw.publisher.slice(0, 128) : undefined,
    url: raw.url ? raw.url.slice(0, 2048) : undefined,
  }
}

const extractErrorMessage = (data: unknown): string | undefined => {
  if (!data || typeof data !== 'object') return undefined
  const error = (data as { error?: { message?: unknown } }).error
  return error && typeof error.message === 'string' ? error.message : undefined
}

export class JobCollector {
  private state: JobCollectorState = createInitialState()
  private win: BrowserWindow | null = null
  private running = false
  private stopRequested = false
  private resumeResolver: (() => void) | null = null

  constructor(private readonly deps: JobCollectorDeps) {}

  getState(): JobCollectorState {
    return this.state
  }

  /** 开始采集：创建任务 → 异步跑采集流程，立即返回 runId */
  async start(options: JobSearchOptions): Promise<JobSearchStartResult> {
    if (this.running) return { ok: false, error: '采集任务正在进行中' }

    const normalized = normalizeOptions(options)
    if ('error' in normalized) return { ok: false, error: normalized.error }

    this.running = true
    this.stopRequested = false

    const created = await this.request<{ id: string }>('/api/jobs/runs', {
      method: 'POST',
      body: { targetId: normalized.targetId, pageTotal: normalized.maxPages },
    })

    if (created.status === 409) {
      this.running = false
      return { ok: false, error: '该目标已有进行中的采集任务' }
    }
    if (created.status === 401) {
      this.running = false
      return { ok: false, error: '登录已失效，请重新登录后再试' }
    }
    if (created.status !== 201 || !created.data || !created.data.id) {
      this.running = false
      return {
        ok: false,
        error: created.error || `创建采集任务失败（HTTP ${created.status}）`,
      }
    }

    const runId = created.data.id
    this.apply({
      type: 'START',
      targetId: normalized.targetId,
      runId,
      pageTotal: normalized.maxPages,
    })
    void this.run(normalized, runId)
    return { ok: true, runId }
  }

  /** 停止当前任务；已入库数据保留，去重靠服务端唯一键 */
  async stop(): Promise<JobActionResult> {
    if (!this.running) return { ok: false, error: '当前没有进行中的采集任务' }
    this.stopRequested = true
    this.resolveResume()
    return { ok: true }
  }

  /** 打开登录窗口（独立分区，登录态持久化） */
  async openLogin(): Promise<JobActionResult> {
    try {
      const win = this.ensureWindow()
      await win.loadURL(LOGIN_URL).catch(() => null)
      win.show()
      win.focus()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  /** 用户在采集窗口处理完登录/验证码后继续 */
  async resume(): Promise<JobActionResult> {
    if (!this.resumeResolver) return { ok: false, error: '当前没有等待处理的登录或验证' }
    this.resolveResume()
    return { ok: true }
  }

  /** 应用退出时调用：停止流程并销毁采集窗口 */
  dispose(): void {
    this.stopRequested = true
    this.running = false
    this.resolveResume()
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }

  // ── 采集主流程 ──────────────────────────────────────

  private async run(input: NormalizedOptions, runId: string): Promise<void> {
    let pageDone = 0
    let collected = 0
    let inserted = 0
    let updated = 0
    let dropped = 0

    try {
      await this.updateRun(runId, { status: 'running' })
      this.ensureWindow()

      const plan = buildPagePlan(input.keywords, input.maxPages)
      for (let index = 0; index < plan.length; index += 1) {
        if (this.stopRequested) break
        const item = plan[index]

        this.apply({
          type: 'NAVIGATE',
          keyword: item.keyword,
          keywordIndex: item.keywordIndex,
          keywordTotal: item.keywordTotal,
          page: item.page,
        })
        await this.loadSearchPage(item, input.cityCode)
        await this.ensureAccessible()
        if (this.stopRequested) break

        this.apply({ type: 'EXTRACT', keyword: item.keyword, page: item.page })
        const extracted = await this.extractCurrentPage()

        if (extracted.postings.length === 0) {
          if (pageDone === 0) {
            throw new Error('未提取到岗位，可能需要登录、完成验证或页面结构已变化')
          }
          break
        }

        // 逐卡点击详情，补全活跃文案与 JD
        const postings = []
        for (let cardIndex = 0; cardIndex < extracted.postings.length; cardIndex += 1) {
          if (this.stopRequested) break
          const raw = extracted.postings[cardIndex]
          let detail = await this.readCardDetail(raw.index ?? cardIndex)
          if (!detail.activeLabel) {
            // 可能被安全验证/登录打断，暂停等待用户处理后再重试一次
            await this.ensureAccessible()
            if (this.stopRequested) break
            detail = await this.readCardDetail(raw.index ?? cardIndex)
          }
          postings.push(toPostingInput(raw, detail))
          if (cardIndex < extracted.postings.length - 1) {
            await sleep(500 + Math.round(Math.random() * 600))
          }
        }
        if (this.stopRequested) break

        const ingest = await this.request<IngestResponse>('/api/jobs/ingest', {
          method: 'POST',
          body: {
            targetId: input.targetId,
            runId,
            postings,
          },
        })
        if (ingest.status !== 200 || !ingest.data) {
          throw new Error(ingest.error || `岗位回传失败（HTTP ${ingest.status}）`)
        }

        pageDone += 1
        collected += extracted.postings.length
        inserted += ingest.data.inserted
        updated += ingest.data.updated
        dropped += ingest.data.droppedInactive

        await this.updateRun(runId, { pageDone })
        this.apply({
          type: 'PAGE_DONE',
          page: item.page,
          collected,
          inserted,
          updated,
          dropped,
        })

        if (index < plan.length - 1 && !this.stopRequested) {
          await sleep(randomDelay())
        }
      }

      if (this.stopRequested) {
        await this.updateRun(runId, { status: 'failed', error: '用户已停止采集' }).catch(() => null)
        this.apply({ type: 'STOP' })
      } else {
        await this.updateRun(runId, { status: 'done' })
        this.apply({ type: 'FINISH' })
      }
    } catch (err) {
      const message = (err as Error).message || '未知错误'
      if (this.stopRequested) {
        await this.updateRun(runId, { status: 'failed', error: '用户已停止采集' }).catch(() => null)
        this.apply({ type: 'STOP' })
      } else {
        await this.updateRun(runId, { status: 'failed', error: message }).catch(() => null)
        this.apply({ type: 'FAIL', error: message })
      }
    } finally {
      this.running = false
      this.resumeResolver = null
    }
  }

  private async loadSearchPage(item: PagePlanItem, cityCode: string): Promise<void> {
    const win = this.ensureWindow()
    const url = new URL(`${BOSS_ORIGIN}${SEARCH_PATH}`)
    url.searchParams.set('query', item.keyword)
    url.searchParams.set('city', cityCode)
    url.searchParams.set('page', String(item.page))
    // 加载失败不直接终止，交给 ensureAccessible 统一判断（登录/验证/超时）
    await win.loadURL(url.toString()).catch(() => null)
  }

  /** 等待页面进入可提取状态；登录与验证码会暂停并等待用户点「继续」 */
  private async ensureAccessible(): Promise<void> {
    let deadline = Date.now() + PAGE_READY_TIMEOUT_MS
    while (!this.stopRequested) {
      const status = await this.detectPageState()
      if (status === 'ready') return

      if (status === 'login' || status === 'captcha') {
        this.apply({
          type: status === 'login' ? 'LOGIN' : 'CAPTCHA',
          message:
            status === 'login'
              ? '请在采集窗口完成 BOSS 登录，完成后点击「继续」'
              : '检测到安全验证，请在采集窗口完成后点击「继续」',
        })
        const outcome = await this.waitForResume()
        if (outcome === 'cancelled') return
        if (outcome === 'timeout') throw new Error('等待登录或安全验证超时')
        deadline = Date.now() + PAGE_READY_TIMEOUT_MS
        continue
      }

      if (Date.now() > deadline) {
        throw new Error('页面加载超时，未识别到岗位列表')
      }
      await sleep(600)
    }
  }

  private async detectPageState(): Promise<'ready' | 'login' | 'captcha' | 'unknown'> {
    try {
      const result = await this.executeScript<string>(DETECT_PAGE_STATE_SCRIPT, 5000)
      if (result === 'ready' || result === 'login' || result === 'captcha') return result
      return 'unknown'
    } catch {
      return 'unknown'
    }
  }

  private async extractCurrentPage(): Promise<ExtractResult> {
    const result = await this.executeScript<ExtractResult | null>(EXTRACT_PAGE_SCRIPT, 10_000)
    if (!result || !Array.isArray(result.postings)) return { source: 'none', postings: [] }
    return {
      source: result.source || 'none',
      postings: result.postings.filter(
        (item) => item && typeof item.title === 'string' && item.title.trim().length > 0,
      ),
    }
  }

  /** 点击卡片读取活跃文案与 JD；失败时留空，交给服务端按活跃度过滤 */
  private async readCardDetail(index: number): Promise<{ activeLabel: string; jdText: string }> {
    try {
      const result = await this.executeScript<{
        activeLabel?: unknown
        jdText?: unknown
      } | null>(buildCardDetailScript(index), 8000)
      return {
        activeLabel: result && typeof result.activeLabel === 'string' ? result.activeLabel : '',
        jdText: result && typeof result.jdText === 'string' ? result.jdText : '',
      }
    } catch {
      return { activeLabel: '', jdText: '' }
    }
  }

  /**
   * 执行页面脚本并加超时保护。
   * 页面跳转（例如跳安全验证页）时 executeJavaScript 可能永不落定，必须兜住。
   */
  private executeScript<T>(script: string, timeoutMs: number): Promise<T> {
    const win = this.win
    if (!win || win.isDestroyed()) return Promise.reject(new Error('采集窗口已关闭'))
    return new Promise<T>((resolve, reject) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        reject(new Error('页面脚本执行超时'))
      }, timeoutMs)
      win.webContents
        .executeJavaScript(script, true)
        .then((value: unknown) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          resolve(value as T)
        })
        .catch((err: unknown) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          reject(err)
        })
    })
  }

  /** 等待用户处理登录/验证；stop 或窗口关闭也会立即结束等待 */
  private waitForResume(
    timeoutMs = USER_WAIT_TIMEOUT_MS,
  ): Promise<'resumed' | 'cancelled' | 'timeout'> {
    return new Promise((resolve) => {
      let settled = false
      const finish = (outcome: 'resumed' | 'cancelled' | 'timeout') => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.resumeResolver = null
        resolve(outcome)
      }
      const timer = setTimeout(() => finish('timeout'), timeoutMs)
      this.resumeResolver = () => finish(this.stopRequested ? 'cancelled' : 'resumed')
    })
  }

  private resolveResume(): void {
    const resolver = this.resumeResolver
    this.resumeResolver = null
    if (resolver) resolver()
  }

  // ── 采集窗口 ────────────────────────────────────────

  private ensureWindow(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win

    const win = new BrowserWindow({
      width: 1180,
      height: 860,
      show: true,
      title: 'BOSS 直聘 · 岗位采集',
      backgroundColor: '#ffffff',
      webPreferences: {
        // 独立分区：登录态持久化，且与主应用 Cookie 完全隔离
        partition: 'persist:boss',
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    })
    win.setMenuBarVisibility(false)

    // 新窗口请求：BOSS 站内改当前窗口打开，站外交给系统浏览器
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedHost(url)) {
        void win.loadURL(url).catch(() => null)
      } else if (/^https?:/i.test(url)) {
        void shell.openExternal(url)
      }
      return { action: 'deny' }
    })

    // 主框架导航白名单
    win.webContents.on('will-navigate', (event, url) => {
      if (isAllowedHost(url)) return
      event.preventDefault()
      if (/^https?:/i.test(url)) void shell.openExternal(url)
    })

    win.on('closed', () => {
      this.win = null
      if (this.running) {
        this.stopRequested = true
        this.resolveResume()
      }
    })

    this.win = win
    return win
  }

  // ── 状态与 HTTP ─────────────────────────────────────

  private apply(event: CollectorEvent): void {
    this.state = transition(this.state, event)
    this.deps.onStatus(this.state)
  }

  private async updateRun(
    runId: string,
    patch: { status?: string; pageDone?: number; error?: string | null },
  ): Promise<void> {
    const result = await this.request(`/api/jobs/runs/${runId}`, { method: 'PATCH', body: patch })
    if (result.status !== 200) {
      throw new Error(result.error || `更新采集任务失败（HTTP ${result.status}）`)
    }
  }

  /** 用主应用默认会话请求本地 BFF（自动携带登录 Cookie，不接触 BOSS 分区） */
  private async request<T>(
    path: string,
    init?: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown },
  ): Promise<ApiResult<T>> {
    try {
      const response = await session.defaultSession.fetch(`${this.deps.serverUrl()}${path}`, {
        method: init?.method ?? 'GET',
        credentials: 'include',
        headers: init?.body === undefined ? undefined : { 'content-type': 'application/json' },
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      })
      const text = await response.text()
      let data: T | null = null
      try {
        data = text ? (JSON.parse(text) as T) : null
      } catch {
        data = null
      }
      return { status: response.status, data, error: extractErrorMessage(data) }
    } catch (err) {
      return { status: 0, data: null, error: `无法连接本地服务：${(err as Error).message}` }
    }
  }
}
