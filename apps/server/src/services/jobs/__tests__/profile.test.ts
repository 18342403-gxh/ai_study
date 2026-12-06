import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { closeTestDatabase, resetTestDatabase } from '../../../../tests/helpers/db.js'
import { buildProfile, invalidateProfileCache } from '../profile.js'
import type { JobProfileSource } from '../profile.js'

let dbReady = false

beforeAll(async () => {
  await import('../../../db/index.js')
  dbReady = true
})

beforeEach(async () => {
  invalidateProfileCache()
  if (dbReady) await resetTestDatabase()
})

afterAll(async () => {
  if (dbReady) await closeTestDatabase()
})

const source: JobProfileSource = {
  type: 'chunk',
  id: 'chunk-1',
  label: '简历片段 1',
  snippet: '5 年后端经验，主导过企业客户 POC 交付。',
}

describe('buildProfile', () => {
  it('知识库为空时返回未命中画像', async () => {
    const profile = await buildProfile({
      libraryId: 'empty-lib',
      forceRefresh: true,
      retrieve: async () => [],
    })
    expect(profile.grounded).toBe(false)
    expect(profile.sources).toEqual([])
    expect(profile.summary).toContain('暂无')
  })

  it('LLM 成功时输出技能与亮点', async () => {
    const profile = await buildProfile({
      libraryId: 'profile-lib',
      forceRefresh: true,
      retrieve: async () => [source],
      invoke: async () =>
        JSON.stringify({
          summary: '5 年后端转售前，擅长 POC 交付。',
          skills: ['TypeScript', 'TypeScript', 'POC'],
          highlights: ['主导企业客户 POC'],
        }),
    })
    expect(profile.grounded).toBe(true)
    expect(profile.sources).toHaveLength(1)
    expect(profile.skills).toEqual(['TypeScript', 'POC'])
    expect(profile.highlights).toEqual(['主导企业客户 POC'])
  })

  it('LLM 失败时回退原始片段', async () => {
    const profile = await buildProfile({
      libraryId: 'fallback-lib',
      forceRefresh: true,
      retrieve: async () => [source],
      invoke: async () => {
        throw new Error('llm down')
      },
    })
    expect(profile.grounded).toBe(true)
    expect(profile.summary).toContain('5 年后端经验')
    expect(profile.skills).toEqual([])
  })
})
