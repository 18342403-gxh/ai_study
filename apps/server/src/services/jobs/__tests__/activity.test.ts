import { describe, expect, it } from 'vitest'

import {
  isActiveLevel,
  isFreshActive,
  parseActiveLevel,
  pickStrongestActiveLevel,
} from '../activity.js'

describe('parseActiveLevel', () => {
  it('识别当前在线 / 刚刚活跃', () => {
    expect(parseActiveLevel('当前在线')).toBe('now')
    expect(parseActiveLevel('刚刚活跃')).toBe('now')
    expect(parseActiveLevel('刚刚在线')).toBe('now')
  })

  it('识别今日活跃', () => {
    expect(parseActiveLevel('今日活跃')).toBe('today')
    expect(parseActiveLevel('今天活跃')).toBe('today')
  })

  it('识别 3 日内活跃', () => {
    expect(parseActiveLevel('3日内活跃')).toBe('three_days')
    expect(parseActiveLevel('三日内活跃')).toBe('three_days')
  })

  it('识别本周活跃', () => {
    expect(parseActiveLevel('本周活跃')).toBe('week')
  })

  it('识别本月活跃', () => {
    expect(parseActiveLevel('本月活跃')).toBe('month')
  })

  it('识别半年前活跃 / 更早', () => {
    expect(parseActiveLevel('半年前活跃')).toBe('stale')
    expect(parseActiveLevel('一年前活跃')).toBe('stale')
    expect(parseActiveLevel('更早')).toBe('stale')
  })

  it('无法识别时为 unknown', () => {
    expect(parseActiveLevel('活跃')).toBe('unknown')
    expect(parseActiveLevel('')).toBe('unknown')
    expect(parseActiveLevel(null)).toBe('unknown')
    expect(parseActiveLevel(undefined)).toBe('unknown')
  })

  it('混合文案取最强等级，并兼容全角字符', () => {
    expect(parseActiveLevel('今日活跃 · 刚刚在线')).toBe('now')
    expect(parseActiveLevel('３日内活跃')).toBe('three_days')
    expect(parseActiveLevel(' 本 周 活 跃 ')).toBe('week')
  })

  it('只保留 now / today 为当天活跃', () => {
    expect(isFreshActive('now')).toBe(true)
    expect(isFreshActive('today')).toBe(true)
    expect(isFreshActive('three_days')).toBe(false)
    expect(isFreshActive('week')).toBe(false)
    expect(isFreshActive('unknown')).toBe(false)
  })

  it('pickStrongestActiveLevel 返回最强值', () => {
    expect(pickStrongestActiveLevel(['本周活跃', '今日活跃', null])).toBe('today')
    expect(pickStrongestActiveLevel(['半年前活跃', '本月活跃'])).toBe('month')
    expect(pickStrongestActiveLevel([])).toBe('unknown')
  })

  it('isActiveLevel 仅接受合法枚举', () => {
    expect(isActiveLevel('today')).toBe(true)
    expect(isActiveLevel('foo')).toBe(false)
    expect(isActiveLevel(null)).toBe(false)
  })
})
