/**
 * 岗位路由权限与入参校验测试
 *
 * 只覆盖路由层：401 / 403 / 400 / 409，不触发数据库与 LLM。
 */

import express, { type Request, type Response, type NextFunction } from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const storeMock = vi.hoisted(() => ({
  createRun: vi.fn(),
  createTarget: vi.fn(),
  findActiveRun: vi.fn(),
  getRun: vi.fn(),
  getTarget: vi.fn(),
  listMatches: vi.fn(),
  listPostingsForMatch: vi.fn(),
  listRuns: vi.fn(),
  listTargets: vi.fn(),
  pruneOldPostings: vi.fn(async () => 0),
  saveMatches: vi.fn(),
  updateMatchStatus: vi.fn(),
  updateRun: vi.fn(),
  updateTarget: vi.fn(),
}))

vi.mock('../../services/jobs/store.js', () => storeMock)

vi.mock('../../services/jobs/ingest.js', () => ({ ingestPostings: vi.fn() }))
vi.mock('../../services/jobs/match.js', () => ({ matchPostings: vi.fn() }))
vi.mock('../../services/jobs/plan.js', () => ({ generateKeywords: vi.fn() }))
vi.mock('../../services/jobs/profile.js', () => ({ buildProfile: vi.fn() }))

import jobsRouter from '../jobs.js'
import { errorHandler } from '../../middleware/errorHandler.js'
import type { AuthUser } from '../../services/auth/types.js'

const admin: AuthUser = {
  id: 'admin-1',
  username: 'admin',
  role: 'admin',
  libraryId: 'lib-1',
  expiresAt: null,
}

const temp: AuthUser = {
  id: 'temp-1',
  username: 'temp',
  role: 'temp',
  libraryId: 'temp-1',
  expiresAt: Date.now() + 60_000,
}

const buildApp = (user?: AuthUser) => {
  const app = express()
  app.use(express.json())
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (user) (req as Request & { authUser?: AuthUser }).authUser = user
    next()
  })
  app.use('/api/jobs', jobsRouter)
  app.use(errorHandler)
  return app
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('岗位路由权限', () => {
  it('未登录返回 401', async () => {
    const res = await request(buildApp()).get('/api/jobs/targets')
    expect(res.status).toBe(401)
  })

  it('临时账号返回 403', async () => {
    const res = await request(buildApp(temp)).get('/api/jobs/targets')
    expect(res.status).toBe(403)
  })
})

describe('岗位路由入参校验', () => {
  it('空 ingest 返回 400', async () => {
    const res = await request(buildApp(admin)).post('/api/jobs/ingest').send({ postings: [] })
    expect(res.status).toBe(400)
  })

  it('目标缺少标题返回 400', async () => {
    const res = await request(buildApp(admin)).post('/api/jobs/targets').send({ title: '   ' })
    expect(res.status).toBe(400)
  })

  it('同一目标存在进行中任务时返回 409', async () => {
    storeMock.getTarget.mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111' })
    storeMock.findActiveRun.mockResolvedValue({ id: 'run-1', status: 'running' })

    const res = await request(buildApp(admin))
      .post('/api/jobs/runs')
      .send({ targetId: '11111111-1111-4111-8111-111111111111' })

    expect(res.status).toBe(409)
    expect(storeMock.createRun).not.toHaveBeenCalled()
  })
})
