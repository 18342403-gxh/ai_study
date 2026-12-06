/**
 * 岗位归一化与入库 — 采集器回传的原始岗位 → job_postings
 *
 * 规则：
 *   - 只入库当天活跃（now / today）的岗位，其余直接丢弃
 *   - external_id 缺失时用「标题+公司+城市+薪资」生成稳定哈希
 *   - 同一批内按 platform + externalId 去重，避免 ON CONFLICT 二次命中
 *   - 重复入库只刷新 last_seen_at 并累加 seen_count，不覆盖 first_seen_at
 */

import { createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'

import type { ActiveLevel, JobPostingInput } from './types.js'
import { getDb, tables } from '../../db/index.js'
import { logger } from '../logger.js'
import { isActiveLevel, isFreshActive, parseActiveLevel } from './activity.js'

export interface NormalizedPosting {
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
  raw: Record<string, unknown> | null
}

export interface IngestResult {
  /** 采集器回传条数 */
  received: number
  /** 归一化后有效条数 */
  normalized: number
  inserted: number
  updated: number
  /** 缺标题等无效数据 */
  droppedInvalid: number
  /** 非当天活跃 */
  droppedInactive: number
  /** 同一批内重复 */
  duplicates: number
}

export interface IngestDeps {
  upsert?: (rows: NormalizedPosting[]) => Promise<{ inserted: number; updated: number }>
}

const text = (value: unknown, maxLength: number): string => {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLength)
}

const nullableText = (value: unknown, maxLength: number): string | null => {
  const result = text(value, maxLength)
  return result || null
}

const normalizeUrl = (value: unknown): string | null => {
  const raw = text(value, 2048)
  if (!raw) return null
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

const normalizeSkills = (value: unknown): string[] => {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const skills: string[] = []
  for (const item of value) {
    const skill = text(item, 40)
    if (!skill || seen.has(skill)) continue
    seen.add(skill)
    skills.push(skill)
    if (skills.length >= 20) break
  }
  return skills
}

/** external_id 哈希兜底：同名岗位在不同城市/薪资下仍能区分 */
export const hashExternalId = (posting: {
  title: string
  company: string
  city: string
  salaryDesc: string
}): string =>
  `h_${createHash('sha1')
    .update(
      [posting.title, posting.company, posting.city, posting.salaryDesc]
        .map((item) => item.trim().toLowerCase())
        .join('|'),
    )
    .digest('hex')
    .slice(0, 32)}`

/** 归一化单条采集结果；缺标题返回 null */
export const normalizePosting = (input: JobPostingInput): NormalizedPosting | null => {
  const title = text(input.title, 256)
  if (!title) return null

  const company = text(input.company, 256)
  const city = text(input.city, 64)
  const salaryDesc = text(input.salaryDesc, 64)
  const externalId =
    text(input.externalId, 128) || hashExternalId({ title, company, city, salaryDesc })

  const activeLabel = nullableText(input.activeLabel, 32)
  const activeLevel =
    input.activeLevel && isActiveLevel(input.activeLevel)
      ? input.activeLevel
      : parseActiveLevel(activeLabel)

  return {
    platform: text(input.platform, 16) || 'boss',
    externalId,
    title,
    company,
    companySize: nullableText(input.companySize, 64),
    industry: nullableText(input.industry, 128),
    salaryDesc: nullableText(input.salaryDesc, 64),
    city: nullableText(input.city, 64),
    district: nullableText(input.district, 64),
    experience: nullableText(input.experience, 64),
    education: nullableText(input.education, 64),
    skills: normalizeSkills(input.skills),
    jdText: text(input.jdText, 20_000),
    activeLabel,
    activeLevel,
    publisher: nullableText(input.publisher, 128),
    url: normalizeUrl(input.url),
    raw: input.raw && typeof input.raw === 'object' ? input.raw : null,
  }
}

const postingKey = (posting: NormalizedPosting): string =>
  `${posting.platform}:${posting.externalId}`

const BATCH_SIZE = 200

/** 批量 upsert；返回新增/更新条数 */
export const upsertPostings = async (
  rows: NormalizedPosting[],
): Promise<{ inserted: number; updated: number }> => {
  if (rows.length === 0) return { inserted: 0, updated: 0 }

  const db = getDb()
  const now = new Date()
  let inserted = 0
  let updated = 0

  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    const batch = rows.slice(start, start + BATCH_SIZE)
    const result = await db
      .insert(tables.jobPostings)
      .values(
        batch.map((row) => ({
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
          skills: row.skills,
          jdText: row.jdText,
          activeLabel: row.activeLabel,
          activeLevel: row.activeLevel,
          publisher: row.publisher,
          url: row.url,
          raw: row.raw,
          seenCount: 1,
          firstSeenAt: now,
          lastSeenAt: now,
        })),
      )
      .onConflictDoUpdate({
        target: [tables.jobPostings.platform, tables.jobPostings.externalId],
        set: {
          title: sql`excluded.title`,
          company: sql`excluded.company`,
          companySize: sql`excluded.company_size`,
          industry: sql`excluded.industry`,
          salaryDesc: sql`excluded.salary_desc`,
          city: sql`excluded.city`,
          district: sql`excluded.district`,
          experience: sql`excluded.experience`,
          education: sql`excluded.education`,
          skills: sql`excluded.skills`,
          jdText: sql`excluded.jd_text`,
          activeLabel: sql`excluded.active_label`,
          activeLevel: sql`excluded.active_level`,
          publisher: sql`excluded.publisher`,
          url: sql`excluded.url`,
          raw: sql`excluded.raw`,
          lastSeenAt: sql`excluded.last_seen_at`,
          seenCount: sql`${tables.jobPostings.seenCount} + 1`,
        },
      })
      .returning({ seenCount: tables.jobPostings.seenCount })

    for (const row of result) {
      if (row.seenCount === 1) inserted += 1
      else updated += 1
    }
  }

  return { inserted, updated }
}

/** 归一化 → 活跃度过滤 → 批内去重 → 入库 */
export const ingestPostings = async (
  inputs: JobPostingInput[],
  deps: IngestDeps = {},
): Promise<IngestResult> => {
  const result: IngestResult = {
    received: inputs.length,
    normalized: 0,
    inserted: 0,
    updated: 0,
    droppedInvalid: 0,
    droppedInactive: 0,
    duplicates: 0,
  }

  const byKey = new Map<string, NormalizedPosting>()
  for (const input of inputs) {
    const posting = normalizePosting(input)
    if (!posting) {
      result.droppedInvalid += 1
      continue
    }
    result.normalized += 1
    if (!isFreshActive(posting.activeLevel)) {
      result.droppedInactive += 1
      continue
    }
    const key = postingKey(posting)
    if (byKey.has(key)) result.duplicates += 1
    byKey.set(key, posting)
  }

  const rows = Array.from(byKey.values())
  const upsert = deps.upsert ?? upsertPostings
  const counts = await upsert(rows)
  result.inserted = counts.inserted
  result.updated = counts.updated

  logger.info('jobs.ingest', '岗位入库完成', {
    received: result.received,
    inserted: result.inserted,
    updated: result.updated,
    droppedInvalid: result.droppedInvalid,
    droppedInactive: result.droppedInactive,
    duplicates: result.duplicates,
  })

  return result
}
