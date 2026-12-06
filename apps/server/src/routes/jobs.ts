/**
 * 岗位发现 API — 仅超管可用
 *
 * GET    /api/jobs/targets           — 目标列表
 * POST   /api/jobs/targets           — 新建 / 更新目标（body.id 存在时更新）
 * POST   /api/jobs/plan              — 生成检索词矩阵（LLM）
 * POST   /api/jobs/ingest            — 采集器回传岗位（去重 + 活跃度过滤）
 * POST   /api/jobs/match             — 对目标执行匹配打分（LLM）
 * GET    /api/jobs                   — 匹配结果列表（活跃度/状态/最低分筛选）
 * PATCH  /api/jobs/matches/:id       — 更新投递状态
 * POST   /api/jobs/runs              — 创建采集任务
 * PATCH  /api/jobs/runs/:id          — 更新采集任务状态
 * GET    /api/jobs/runs              — 采集任务列表
 */

import { Router } from 'express'
import { z } from 'zod'

import { asyncHandler, createError, requireUser, validate } from '../middleware/index.js'
import { requireAdmin } from '../middleware/auth.js'
import { logger } from '../services/logger.js'
import { ingestPostings } from '../services/jobs/ingest.js'
import { matchPostings } from '../services/jobs/match.js'
import { generateKeywords } from '../services/jobs/plan.js'
import { buildProfile } from '../services/jobs/profile.js'
import {
  createRun,
  createTarget,
  findActiveRun,
  getRun,
  getTarget,
  listMatches,
  listPostingsForMatch,
  listRuns,
  listTargets,
  pruneOldPostings,
  saveMatches,
  updateMatchStatus,
  updateRun,
  updateTarget,
} from '../services/jobs/store.js'

const router = Router()
router.use(requireAdmin)

const activeScopeEnum = z.enum(['today', '3d', 'week'])
const activeLevelEnum = z.enum(['now', 'today', 'three_days', 'week', 'month', 'stale', 'unknown'])
const matchStatusEnum = z.enum(['new', 'shortlisted', 'applied', 'ignored'])
const runStatusEnum = z.enum(['pending', 'running', 'done', 'failed'])

const targetBase = z.object({
  title: z.string().trim().min(1).max(128),
  aliases: z.array(z.string().trim().max(64)).max(12).optional(),
  cities: z.array(z.string().trim().max(32)).max(10).optional(),
  salaryMin: z.number().int().min(0).max(1000).nullable().optional(),
  salaryMax: z.number().int().min(0).max(1000).nullable().optional(),
  yearsMin: z.number().int().min(0).max(60).nullable().optional(),
  yearsMax: z.number().int().min(0).max(60).nullable().optional(),
  industries: z.array(z.string().trim().max(64)).max(10).optional(),
  excludes: z.array(z.string().trim().max(64)).max(20).optional(),
  activeScope: activeScopeEnum.optional(),
  maxPages: z.number().int().min(1).max(5).optional(),
})

const targetBody = targetBase.extend({ id: z.string().uuid().optional() })

const postingSchema = z.object({
  platform: z.literal('boss').optional(),
  externalId: z.string().trim().max(128).optional(),
  title: z.string().trim().min(1).max(256),
  company: z.string().trim().max(256).optional(),
  companySize: z.string().trim().max(64).optional(),
  industry: z.string().trim().max(128).optional(),
  salaryDesc: z.string().trim().max(64).optional(),
  city: z.string().trim().max(64).optional(),
  district: z.string().trim().max(64).optional(),
  experience: z.string().trim().max(64).optional(),
  education: z.string().trim().max(64).optional(),
  skills: z.array(z.string().trim().max(40)).max(20).optional(),
  jdText: z.string().max(20_000).optional(),
  activeLabel: z.string().trim().max(32).optional(),
  activeLevel: activeLevelEnum.optional(),
  publisher: z.string().trim().max(128).optional(),
  url: z.string().trim().max(2048).optional(),
  raw: z.record(z.string(), z.unknown()).optional(),
})

const ingestBody = z.object({
  targetId: z.string().uuid().optional(),
  runId: z.string().uuid().optional(),
  postings: z.array(postingSchema).min(1).max(500),
})

const planBody = z.object({ targetId: z.string().uuid() })
const matchBody = z.object({
  targetId: z.string().uuid(),
  limit: z.number().int().min(1).max(500).optional(),
})
const statusBody = z.object({ status: matchStatusEnum })
const idParams = z.object({ id: z.string().uuid() })

const listQuery = z.object({
  targetId: z.string().uuid().optional(),
  activeLevel: activeLevelEnum.optional(),
  minScore: z.coerce.number().min(0).max(100).optional(),
  status: matchStatusEnum.optional(),
  onlyNew: z.enum(['true', 'false']).optional(),
  since: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
})

const runBody = z.object({
  targetId: z.string().uuid(),
  pageTotal: z.number().int().min(1).max(5).optional(),
})

const runPatchBody = z.object({
  status: runStatusEnum.optional(),
  pageDone: z.number().int().min(0).optional(),
  collected: z.number().int().min(0).optional(),
  inserted: z.number().int().min(0).optional(),
  updated: z.number().int().min(0).optional(),
  error: z.string().max(2000).nullable().optional(),
})

const runListQuery = z.object({
  targetId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

/** 取目标并校验归属；不存在返回 404 */
const requireTarget = async (id: string, libraryId: string) => {
  const target = await getTarget(id, libraryId)
  if (!target) throw createError('求职目标不存在', 404, 'TARGET_NOT_FOUND')
  return target
}

/** GET /api/jobs/targets */
router.get(
  '/targets',
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    res.json({ targets: await listTargets(user.libraryId) })
  }),
)

/** POST /api/jobs/targets — 新建或更新 */
router.post(
  '/targets',
  validate({ body: targetBody }),
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    const body = targetBody.parse(req.body)
    if (body.id) {
      const updated = await updateTarget(body.id, user.libraryId, body)
      if (!updated) throw createError('求职目标不存在', 404, 'TARGET_NOT_FOUND')
      res.json(updated)
      return
    }
    const created = await createTarget({ userId: user.id, libraryId: user.libraryId, input: body })
    res.status(201).json(created)
  }),
)

/** POST /api/jobs/plan — 生成检索词矩阵 */
router.post(
  '/plan',
  validate({ body: planBody }),
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    const { targetId } = planBody.parse(req.body)
    const target = await requireTarget(targetId, user.libraryId)

    const profile = await buildProfile({ libraryId: user.libraryId })
    const plan = await generateKeywords({
      target: {
        title: target.title,
        aliases: target.aliases,
        cities: target.cities,
        excludes: target.excludes,
      },
      profile,
    })

    res.json({
      targetId: target.id,
      keywords: plan.keywords,
      source: plan.source,
      profile: {
        summary: profile.summary,
        skills: profile.skills,
        highlights: profile.highlights,
        grounded: profile.grounded,
      },
    })
  }),
)

/** POST /api/jobs/ingest — 采集器回传岗位 */
router.post(
  '/ingest',
  validate({ body: ingestBody }),
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    const body = ingestBody.parse(req.body)

    if (body.targetId) await requireTarget(body.targetId, user.libraryId)
    const run = body.runId ? await getRun(body.runId, user.libraryId) : null
    if (body.runId && !run) throw createError('采集任务不存在', 404, 'RUN_NOT_FOUND')

    const result = await ingestPostings(body.postings)

    let updatedRun = run
    if (run) {
      updatedRun = await updateRun(run.id, user.libraryId, {
        collected: run.collected + result.received,
        inserted: run.inserted + result.inserted,
        updated: run.updated + result.updated,
      })
    }

    // 保留期清理是旁路操作，失败不影响本次入库
    await pruneOldPostings().catch((err: unknown) => {
      logger.warn('jobs.route', '过期岗位清理失败', { error: (err as Error).message })
    })

    res.json({ ...result, run: updatedRun })
  }),
)

/** POST /api/jobs/match — 对尚未成功匹配的岗位执行打分 */
router.post(
  '/match',
  validate({ body: matchBody }),
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    const body = matchBody.parse(req.body)
    const target = await requireTarget(body.targetId, user.libraryId)

    const postings = await listPostingsForMatch(target.id, body.limit ?? 200)
    if (postings.length === 0) {
      res.json({
        targetId: target.id,
        scanned: 0,
        saved: 0,
        scored: 0,
        hardFailed: 0,
        matchFailed: 0,
      })
      return
    }

    const profile = await buildProfile({ libraryId: user.libraryId })
    const outcomes = await matchPostings({
      target: {
        id: target.id,
        title: target.title,
        aliases: target.aliases,
        cities: target.cities,
        salaryMin: target.salaryMin,
        salaryMax: target.salaryMax,
        yearsMin: target.yearsMin,
        yearsMax: target.yearsMax,
        industries: target.industries,
        excludes: target.excludes,
      },
      profile,
      postings,
    })
    const saved = await saveMatches({
      userId: user.id,
      libraryId: user.libraryId,
      targetId: target.id,
      outcomes,
    })

    logger.info('jobs.route', '岗位匹配完成', {
      targetId: target.id,
      scanned: postings.length,
      saved,
      grounded: profile.grounded,
    })

    res.json({
      targetId: target.id,
      scanned: postings.length,
      saved,
      scored: outcomes.filter((item) => !item.hardFailed && !item.matchFailed).length,
      hardFailed: outcomes.filter((item) => item.hardFailed).length,
      matchFailed: outcomes.filter((item) => item.matchFailed).length,
    })
  }),
)

/** GET /api/jobs — 匹配结果列表 */
router.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    const query = listQuery.parse(req.query)
    const matches = await listMatches({
      libraryId: user.libraryId,
      targetId: query.targetId,
      activeLevel: query.activeLevel,
      minScore: query.minScore,
      status: query.status,
      onlyNew: query.onlyNew === 'true',
      since: query.since,
      limit: query.limit,
      offset: query.offset,
    })
    res.json({ matches })
  }),
)

/** PATCH /api/jobs/matches/:id — 更新投递状态 */
router.patch(
  '/matches/:id',
  validate({ params: idParams, body: statusBody }),
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    const { id } = idParams.parse(req.params)
    const { status } = statusBody.parse(req.body)
    const match = await updateMatchStatus(id, user.libraryId, status)
    if (!match) throw createError('匹配记录不存在', 404, 'MATCH_NOT_FOUND')
    res.json(match)
  }),
)

/** POST /api/jobs/runs — 创建采集任务 */
router.post(
  '/runs',
  validate({ body: runBody }),
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    const body = runBody.parse(req.body)
    await requireTarget(body.targetId, user.libraryId)

    const active = await findActiveRun(body.targetId, user.libraryId)
    if (active) throw createError('该目标已有进行中的采集任务', 409, 'RUN_IN_PROGRESS')

    const run = await createRun({
      userId: user.id,
      libraryId: user.libraryId,
      targetId: body.targetId,
      pageTotal: body.pageTotal,
    })
    res.status(201).json(run)
  }),
)

/** PATCH /api/jobs/runs/:id — 更新采集任务状态 */
router.patch(
  '/runs/:id',
  validate({ params: idParams, body: runPatchBody }),
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    const { id } = idParams.parse(req.params)
    const patch = runPatchBody.parse(req.body)
    const run = await updateRun(id, user.libraryId, patch)
    if (!run) throw createError('采集任务不存在', 404, 'RUN_NOT_FOUND')
    res.json(run)
  }),
)

/** GET /api/jobs/runs — 采集任务列表 */
router.get(
  '/runs',
  validate({ query: runListQuery }),
  asyncHandler(async (req, res) => {
    const user = requireUser(req)
    const query = runListQuery.parse(req.query)
    res.json({ runs: await listRuns(user.libraryId, query.targetId, query.limit) })
  }),
)

export default router
