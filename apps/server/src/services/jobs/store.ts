/**
 * 岗位发现数据访问层
 *
 * 约定：
 *   - 所有查询必须带 library_id（岗位池除外，岗位本身是平台公共数据）
 *   - 出入参 camelCase，时间为毫秒时间戳
 *   - 列表默认只展示当天活跃岗位
 */

import { randomUUID } from 'node:crypto'
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm'

import type {
  ActiveLevel,
  JobMatch,
  JobPosting,
  JobSearchRun,
  JobTarget,
  JobTargetInput,
  MatchStatus,
  RunStatus,
} from './types.js'
import { getDb, tables } from '../../db/index.js'
import { FRESH_ACTIVE_LEVELS } from './activity.js'
import { jobConfig } from './config.js'
import type { MatchOutcome } from './match.js'
import { rankMatches } from './ranking.js'

type TargetRow = typeof tables.jobTargets.$inferSelect
type PostingRow = typeof tables.jobPostings.$inferSelect
type MatchRow = typeof tables.jobMatches.$inferSelect
type RunRow = typeof tables.jobSearchRuns.$inferSelect

const toMs = (date: Date | null): number | null => (date ? date.getTime() : null)
const requiredMs = (date: Date | null): number => (date ? date.getTime() : 0)

const stringArray = (value: string[] | undefined, limit: number, maxLength = 64): string[] => {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const text = item.trim().slice(0, maxLength)
    if (!text || seen.has(text)) continue
    seen.add(text)
    result.push(text)
    if (result.length >= limit) break
  }
  return result
}

const nullableInt = (value: number | null | undefined, min = 0, max = 1000): number | null => {
  if (value === null || value === undefined) return null
  if (!Number.isFinite(value)) return null
  return Math.round(Math.min(max, Math.max(min, value)))
}

// ── 行映射 ────────────────────────────────────────────

export const rowToTarget = (row: TargetRow): JobTarget => ({
  id: row.id,
  userId: row.userId,
  libraryId: row.libraryId,
  title: row.title,
  aliases: row.aliases ?? [],
  cities: row.cities ?? [],
  salaryMin: row.salaryMin,
  salaryMax: row.salaryMax,
  yearsMin: row.yearsMin,
  yearsMax: row.yearsMax,
  industries: row.industries ?? [],
  excludes: row.excludes ?? [],
  activeScope: row.activeScope as JobTarget['activeScope'],
  maxPages: row.maxPages,
  createdAt: requiredMs(row.createdAt),
  updatedAt: requiredMs(row.updatedAt),
})

export const rowToPosting = (row: PostingRow): JobPosting => ({
  id: row.id,
  platform: row.platform,
  externalId: row.externalId,
  title: row.title,
  company: row.company,
  companySize: row.companySize,
  industry: row.industry,
  salaryDesc: row.salaryDesc,
  city: row.city,
  district: row.district,
  experience: row.experience,
  education: row.education,
  skills: row.skills ?? [],
  jdText: row.jdText,
  activeLabel: row.activeLabel,
  activeLevel: row.activeLevel as ActiveLevel,
  publisher: row.publisher,
  url: row.url,
  seenCount: row.seenCount,
  firstSeenAt: requiredMs(row.firstSeenAt),
  lastSeenAt: requiredMs(row.lastSeenAt),
})

export const rowToMatch = (row: MatchRow): JobMatch => ({
  id: row.id,
  targetId: row.targetId,
  postingId: row.postingId,
  score: row.score,
  hardMatch: row.hardMatch ?? {},
  transferable: row.transferable ?? [],
  gaps: row.gaps ?? [],
  reason: row.reason,
  matchFailed: row.matchFailed,
  status: row.status as MatchStatus,
  createdAt: requiredMs(row.createdAt),
  updatedAt: requiredMs(row.updatedAt),
})

export const rowToRun = (row: RunRow): JobSearchRun => ({
  id: row.id,
  userId: row.userId,
  libraryId: row.libraryId,
  targetId: row.targetId,
  status: row.status as RunStatus,
  pageTotal: row.pageTotal,
  pageDone: row.pageDone,
  collected: row.collected,
  inserted: row.inserted,
  updated: row.updated,
  error: row.error,
  startedAt: toMs(row.startedAt),
  finishedAt: toMs(row.finishedAt),
  createdAt: requiredMs(row.createdAt),
  updatedAt: requiredMs(row.updatedAt),
})

// ── 求职目标 ──────────────────────────────────────────

const normalizeTargetValues = (
  input: JobTargetInput,
): Omit<typeof tables.jobTargets.$inferInsert, 'id' | 'userId' | 'libraryId'> => ({
  title: input.title.trim().slice(0, 128),
  aliases: stringArray(input.aliases, 12, 64),
  cities: stringArray(input.cities, 10, 32),
  salaryMin: nullableInt(input.salaryMin, 0, 1000),
  salaryMax: nullableInt(input.salaryMax, 0, 1000),
  yearsMin: nullableInt(input.yearsMin, 0, 60),
  yearsMax: nullableInt(input.yearsMax, 0, 60),
  industries: stringArray(input.industries, 10, 64),
  excludes: stringArray(input.excludes, 20, 64),
  activeScope: input.activeScope ?? jobConfig.activeScope,
  maxPages: Math.min(
    jobConfig.maxPages,
    Math.max(1, Math.round(input.maxPages ?? jobConfig.maxPages)),
  ),
})

export const createTarget = async (options: {
  userId: string
  libraryId: string
  input: JobTargetInput
}): Promise<JobTarget> => {
  const db = getDb()
  const now = new Date()
  const id = randomUUID()
  await db.insert(tables.jobTargets).values({
    id,
    userId: options.userId,
    libraryId: options.libraryId,
    ...normalizeTargetValues(options.input),
    createdAt: now,
    updatedAt: now,
  })
  return (await getTarget(id, options.libraryId)) as JobTarget
}

export const updateTarget = async (
  id: string,
  libraryId: string,
  input: JobTargetInput,
): Promise<JobTarget | null> => {
  const existing = await getTarget(id, libraryId)
  if (!existing) return null
  await getDb()
    .update(tables.jobTargets)
    .set({ ...normalizeTargetValues(input), updatedAt: new Date() })
    .where(and(eq(tables.jobTargets.id, id), eq(tables.jobTargets.libraryId, libraryId)))
  return getTarget(id, libraryId)
}

export const getTarget = async (id: string, libraryId: string): Promise<JobTarget | null> => {
  const rows = await getDb()
    .select()
    .from(tables.jobTargets)
    .where(and(eq(tables.jobTargets.id, id), eq(tables.jobTargets.libraryId, libraryId)))
    .limit(1)
  return rows[0] ? rowToTarget(rows[0]) : null
}

export const listTargets = async (libraryId: string, limit = 50): Promise<JobTarget[]> => {
  const rows = await getDb()
    .select()
    .from(tables.jobTargets)
    .where(eq(tables.jobTargets.libraryId, libraryId))
    .orderBy(desc(tables.jobTargets.updatedAt))
    .limit(Math.min(200, Math.max(1, limit)))
  return rows.map(rowToTarget)
}

// ── 岗位池 ────────────────────────────────────────────

/** 待匹配岗位：当天活跃，且该目标尚未成功匹配过 */
export const listPostingsForMatch = async (
  targetId: string,
  limit = 200,
): Promise<JobPosting[]> => {
  const rows = await getDb()
    .select()
    .from(tables.jobPostings)
    .where(
      and(
        inArray(tables.jobPostings.activeLevel, [...FRESH_ACTIVE_LEVELS]),
        sql`NOT EXISTS (
          SELECT 1 FROM app.job_matches m
          WHERE m.target_id = ${targetId}
            AND m.posting_id = ${tables.jobPostings.id}
            AND m.match_failed = FALSE
        )`,
      ),
    )
    .orderBy(desc(tables.jobPostings.lastSeenAt))
    .limit(Math.min(500, Math.max(1, limit)))
  return rows.map(rowToPosting)
}

/** 清理超过保留期的岗位；已收藏/已投递的匹配会保留 */
export const pruneOldPostings = async (days = jobConfig.retentionDays): Promise<number> => {
  const cutoff = new Date(Date.now() - days * 86_400_000)
  const rows = await getDb()
    .delete(tables.jobPostings)
    .where(
      and(
        sql`${tables.jobPostings.lastSeenAt} < ${cutoff}`,
        sql`NOT EXISTS (
          SELECT 1 FROM app.job_matches m
          WHERE m.posting_id = ${tables.jobPostings.id}
            AND m.status IN ('shortlisted','applied')
        )`,
      ),
    )
    .returning({ id: tables.jobPostings.id })
  return rows.length
}

// ── 匹配结果 ──────────────────────────────────────────

export const saveMatches = async (options: {
  userId: string
  libraryId: string
  targetId: string
  outcomes: MatchOutcome[]
}): Promise<number> => {
  if (options.outcomes.length === 0) return 0
  const db = getDb()
  const now = new Date()

  await db
    .insert(tables.jobMatches)
    .values(
      options.outcomes.map((outcome) => ({
        id: randomUUID(),
        userId: options.userId,
        libraryId: options.libraryId,
        targetId: options.targetId,
        postingId: outcome.postingId,
        score: outcome.score,
        hardMatch: outcome.hardMatch,
        transferable: outcome.transferable,
        gaps: outcome.gaps,
        reason: outcome.reason,
        matchFailed: outcome.matchFailed,
        status: 'new' as MatchStatus,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: [tables.jobMatches.targetId, tables.jobMatches.postingId],
      set: {
        score: sql`excluded.score`,
        hardMatch: sql`excluded.hard_match`,
        transferable: sql`excluded.transferable`,
        gaps: sql`excluded.gaps`,
        reason: sql`excluded.reason`,
        matchFailed: sql`excluded.match_failed`,
        updatedAt: sql`excluded.updated_at`,
      },
    })

  return options.outcomes.length
}

export interface ListMatchOptions {
  libraryId: string
  targetId?: string
  activeLevel?: ActiveLevel
  minScore?: number
  status?: MatchStatus
  onlyNew?: boolean
  /** 只返回该时间点之后再次出现的岗位，用于按采集批次隔离结果 */
  since?: number
  limit?: number
  offset?: number
}

export const listMatches = async (options: ListMatchOptions): Promise<JobMatch[]> => {
  const conditions = [eq(tables.jobMatches.libraryId, options.libraryId)]
  if (options.targetId) conditions.push(eq(tables.jobMatches.targetId, options.targetId))
  if (options.status) conditions.push(eq(tables.jobMatches.status, options.status))

  const minScore = options.minScore ?? jobConfig.minScore
  conditions.push(gte(tables.jobMatches.score, minScore))
  // 兜底：硬性失败分数为 0，最低分默认已排除；显式放宽时再展示
  conditions.push(
    inArray(
      tables.jobPostings.activeLevel,
      options.activeLevel ? [options.activeLevel] : [...FRESH_ACTIVE_LEVELS],
    ),
  )
  if (options.onlyNew) {
    conditions.push(gte(tables.jobPostings.firstSeenAt, new Date(Date.now() - 86_400_000)))
  }
  if (options.since) {
    conditions.push(gte(tables.jobPostings.lastSeenAt, new Date(options.since)))
  }

  const limit = Math.min(200, Math.max(1, options.limit ?? 50))
  const offset = Math.max(0, options.offset ?? 0)

  const rows = await getDb()
    .select({ match: tables.jobMatches, posting: tables.jobPostings })
    .from(tables.jobMatches)
    .innerJoin(tables.jobPostings, eq(tables.jobMatches.postingId, tables.jobPostings.id))
    .where(and(...conditions))
    .orderBy(desc(tables.jobMatches.score), desc(tables.jobPostings.lastSeenAt))
    // 多取一些候选，排序权重（新鲜度/长期挂岗）在应用层计算
    .limit(Math.min(500, offset + limit * 3))

  const ranked = rankMatches(
    rows.map((row) => {
      const match = rowToMatch(row.match)
      const posting = rowToPosting(row.posting)
      return {
        match,
        posting,
        score: match.score,
        activeLevel: posting.activeLevel,
        firstSeenAt: posting.firstSeenAt,
        lastSeenAt: posting.lastSeenAt,
        hardFailed: Object.values(match.hardMatch).some((value) => value === false),
      }
    }),
  )

  return ranked
    .slice(offset, offset + limit)
    .map((item) => ({ ...item.match, posting: item.posting, finalScore: item.finalScore }))
}

export const getMatch = async (id: string, libraryId: string): Promise<JobMatch | null> => {
  const rows = await getDb()
    .select({ match: tables.jobMatches, posting: tables.jobPostings })
    .from(tables.jobMatches)
    .innerJoin(tables.jobPostings, eq(tables.jobMatches.postingId, tables.jobPostings.id))
    .where(and(eq(tables.jobMatches.id, id), eq(tables.jobMatches.libraryId, libraryId)))
    .limit(1)
  const row = rows[0]
  return row ? { ...rowToMatch(row.match), posting: rowToPosting(row.posting) } : null
}

export const updateMatchStatus = async (
  id: string,
  libraryId: string,
  status: MatchStatus,
): Promise<JobMatch | null> => {
  const existing = await getMatch(id, libraryId)
  if (!existing) return null
  await getDb()
    .update(tables.jobMatches)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(tables.jobMatches.id, id), eq(tables.jobMatches.libraryId, libraryId)))
  return getMatch(id, libraryId)
}

// ── 采集任务 ──────────────────────────────────────────

export const createRun = async (options: {
  userId: string
  libraryId: string
  targetId: string
  pageTotal?: number
}): Promise<JobSearchRun> => {
  const db = getDb()
  const now = new Date()
  const id = randomUUID()
  await db.insert(tables.jobSearchRuns).values({
    id,
    userId: options.userId,
    libraryId: options.libraryId,
    targetId: options.targetId,
    status: 'pending',
    pageTotal: Math.min(jobConfig.maxPages, Math.max(0, options.pageTotal ?? jobConfig.maxPages)),
    createdAt: now,
    updatedAt: now,
  })
  return (await getRun(id, options.libraryId)) as JobSearchRun
}

/** 同一目标已有进行中的任务时返回该任务，用于路由层返回 409 */
export const findActiveRun = async (
  targetId: string,
  libraryId: string,
): Promise<JobSearchRun | null> => {
  const rows = await getDb()
    .select()
    .from(tables.jobSearchRuns)
    .where(
      and(
        eq(tables.jobSearchRuns.targetId, targetId),
        eq(tables.jobSearchRuns.libraryId, libraryId),
        inArray(tables.jobSearchRuns.status, ['pending', 'running']),
      ),
    )
    .limit(1)
  return rows[0] ? rowToRun(rows[0]) : null
}

export interface UpdateRunPatch {
  status?: RunStatus
  pageDone?: number
  collected?: number
  inserted?: number
  updated?: number
  error?: string | null
}

export const updateRun = async (
  id: string,
  libraryId: string,
  patch: UpdateRunPatch,
): Promise<JobSearchRun | null> => {
  const existing = await getRun(id, libraryId)
  if (!existing) return null

  const now = new Date()
  const values: Partial<typeof tables.jobSearchRuns.$inferInsert> = { updatedAt: now }
  if (patch.status) {
    values.status = patch.status
    if (patch.status === 'running' && !existing.startedAt) values.startedAt = now
    if (patch.status === 'done' || patch.status === 'failed') values.finishedAt = now
  }
  if (patch.pageDone !== undefined) values.pageDone = Math.max(0, Math.round(patch.pageDone))
  if (patch.collected !== undefined) values.collected = Math.max(0, Math.round(patch.collected))
  if (patch.inserted !== undefined) values.inserted = Math.max(0, Math.round(patch.inserted))
  if (patch.updated !== undefined) values.updated = Math.max(0, Math.round(patch.updated))
  if (patch.error !== undefined) values.error = patch.error

  await getDb()
    .update(tables.jobSearchRuns)
    .set(values)
    .where(and(eq(tables.jobSearchRuns.id, id), eq(tables.jobSearchRuns.libraryId, libraryId)))
  return getRun(id, libraryId)
}

export const getRun = async (id: string, libraryId: string): Promise<JobSearchRun | null> => {
  const rows = await getDb()
    .select()
    .from(tables.jobSearchRuns)
    .where(and(eq(tables.jobSearchRuns.id, id), eq(tables.jobSearchRuns.libraryId, libraryId)))
    .limit(1)
  return rows[0] ? rowToRun(rows[0]) : null
}

export const listRuns = async (
  libraryId: string,
  targetId?: string,
  limit = 20,
): Promise<JobSearchRun[]> => {
  const conditions = [eq(tables.jobSearchRuns.libraryId, libraryId)]
  if (targetId) conditions.push(eq(tables.jobSearchRuns.targetId, targetId))
  const rows = await getDb()
    .select()
    .from(tables.jobSearchRuns)
    .where(and(...conditions))
    .orderBy(desc(tables.jobSearchRuns.createdAt))
    .limit(Math.min(100, Math.max(1, limit)))
  return rows.map(rowToRun)
}
