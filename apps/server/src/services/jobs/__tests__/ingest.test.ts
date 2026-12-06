import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { closeTestDatabase, resetTestDatabase } from '../../../../tests/helpers/db.js'
import { hashExternalId, ingestPostings, normalizePosting, upsertPostings } from '../ingest.js'

let db: typeof import('../../../db/index.js')

beforeAll(async () => {
  db = await import('../../../db/index.js')
})

beforeEach(resetTestDatabase)
afterAll(closeTestDatabase)

describe('normalizePosting', () => {
  it('缺标题返回 null，正常岗位保留核心字段', () => {
    expect(normalizePosting({ title: '   ' })).toBeNull()

    const posting = normalizePosting({
      title: '  售前工程师 ',
      company: ' 某科技公司 ',
      city: '上海',
      salaryDesc: '20-35K',
      skills: ['方案设计', '方案设计', ' 客户沟通 '],
      activeLabel: '今日活跃',
      url: 'javascript:alert(1)',
    })

    expect(posting?.title).toBe('售前工程师')
    expect(posting?.company).toBe('某科技公司')
    expect(posting?.skills).toEqual(['方案设计', '客户沟通'])
    expect(posting?.activeLevel).toBe('today')
    expect(posting?.url).toBeNull()
  })

  it('externalId 缺失时生成稳定哈希，城市不同则不同', () => {
    const base = { title: '售前工程师', company: 'A 公司', salaryDesc: '20-35K' }
    const shanghai = normalizePosting({ ...base, city: '上海' })
    const beijing = normalizePosting({ ...base, city: '北京' })

    expect(shanghai?.externalId).toBe(hashExternalId({ ...base, city: '上海' }))
    expect(shanghai?.externalId).not.toBe(beijing?.externalId)
    expect(normalizePosting({ ...base, city: '上海' })?.externalId).toBe(shanghai?.externalId)
  })

  it('已知 activeLevel 优先于文案解析', () => {
    const posting = normalizePosting({
      title: '解决方案工程师',
      activeLabel: '本周活跃',
      activeLevel: 'now',
    })
    expect(posting?.activeLevel).toBe('now')
  })
})

describe('ingestPostings', () => {
  it('过滤无效与非当天活跃，并在批内去重', async () => {
    const captured: Array<{ externalId: string }> = []
    const result = await ingestPostings(
      [
        { title: '售前工程师', externalId: 'a', activeLabel: '今日活跃' },
        { title: '售前工程师', externalId: 'a', activeLabel: '刚刚活跃' },
        { title: '售前工程师', externalId: 'b', activeLabel: '本周活跃' },
        { title: '售前工程师', externalId: 'c', activeLabel: '半年前活跃' },
        { title: '   ', externalId: 'd', activeLabel: '今日活跃' },
      ],
      {
        upsert: async (rows) => {
          captured.push(...rows.map((row) => ({ externalId: row.externalId })))
          return { inserted: rows.length, updated: 0 }
        },
      },
    )

    expect(captured.map((item) => item.externalId)).toEqual(['a'])
    expect(result).toMatchObject({
      received: 5,
      normalized: 4,
      inserted: 1,
      droppedInvalid: 1,
      droppedInactive: 2,
      duplicates: 1,
    })
  })

  it('重复入库只刷新 last_seen_at 并累加 seen_count', async () => {
    const first = normalizePosting({
      title: '技术售前',
      externalId: 'dup-1',
      activeLabel: '今日活跃',
      jdText: '旧 JD',
    })
    expect(first).not.toBeNull()

    await upsertPostings([first!])
    await new Promise((resolve) => setTimeout(resolve, 20))
    await upsertPostings([{ ...first!, title: '技术售前（更新）', jdText: '新 JD' }])

    const rows = await db.getDb().select().from(db.tables.jobPostings)
    expect(rows).toHaveLength(1)
    expect(rows[0].seenCount).toBe(2)
    expect(rows[0].title).toBe('技术售前（更新）')
    expect(rows[0].jdText).toBe('新 JD')
    expect(rows[0].lastSeenAt.getTime()).toBeGreaterThan(rows[0].firstSeenAt.getTime())
  })
})
