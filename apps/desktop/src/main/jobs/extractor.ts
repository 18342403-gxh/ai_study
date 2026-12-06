/**
 * 页面提取脚本
 *
 * 当前 BOSS 搜索页（实测结构）：
 *   - 卡片：li.job-card-box（外层 .job-card-wrap / .card-area / ul.rec-job-list）
 *   - 标题：a.job-name；薪资：.job-salary；标签：.tag-list li
 *   - 公司：.boss-name（该版本卡片里是公司名）；区域：.company-location（如「北京·通州区·马驹桥」）
 *   - 活跃文案不在列表卡片里：需点击卡片，在右侧详情面板读取
 *     .job-detail-box .boss-active-time（如「今日活跃」「3日内活跃」）
 *   - 同源搜索接口会触发风控（code 37 环境异常），因此只走 DOM + 点击详情
 *
 * 脚本通过 webContents.executeJavaScript 注入，函数体内不能引用任何模块变量。
 */

import type { ExtractResult, RawPagePosting } from '../../shared/jobs.js'

/** 判断当前页面是「可提取 / 需要登录 / 需要验证码 / 状态未知」 */
function detectPageStateInPage(): string {
  const doc = document

  const captchaSelectors = [
    '.geetest_panel',
    '.geetest_holder',
    '.geetest_box',
    '.verify-slider',
    '#captcha',
    '.captcha-box',
    '.zp-nocaptcha',
    'iframe[src*="captcha" i]',
  ]
  for (const selector of captchaSelectors) {
    if (doc.querySelector(selector)) return 'captcha'
  }

  const bodyText = doc.body ? doc.body.innerText : ''
  if (/安全验证|请完成验证|滑动验证|拖动滑块|环境异常|环境存在异常/.test(bodyText)) {
    return 'captcha'
  }

  // 未登录时 BOSS 仍允许搜索，但会把薪资隐藏成星形占位，必须要求先登录
  // 登录入口在 .user-nav 中，不能用 .nav（导航栏不含登录状态）
  const loggedOut = /登录\/注册|立即登录/.test(bodyText.slice(0, 600))

  const cards = doc.querySelectorAll(
    'li.job-card-box, li.job-card-wrapper, .job-list-box li, ul.job-list-box > li, .search-job-result li',
  )
  if (cards.length > 0) return loggedOut ? 'login' : 'ready'

  const path = location.pathname
  if (path.indexOf('/web/user/') >= 0 || path.indexOf('/login') >= 0) return 'login'
  if (
    doc.querySelector('.login-register, .sign-form, .login-form, .user-login, .boss-login-dialog')
  ) {
    return 'login'
  }
  return 'unknown'
}

/** 提取当前页岗位列表（不含活跃度，活跃度由点击详情补充） */
function extractPageJobs(): ExtractResult {
  const clean = (value?: string | null): string => (value || '').replace(/\s+/g, ' ').trim()

  const toAbsolute = (href: string): string => {
    try {
      return new URL(href, location.origin).toString()
    } catch {
      return href
    }
  }

  const pickText = (root: Element, selectors: string[]): string => {
    for (const selector of selectors) {
      const el = root.querySelector(selector)
      if (el) {
        const text = clean(el.textContent)
        if (text) return text
      }
    }
    return ''
  }

  const pickLink = (root: Element): string => {
    const selectors = ['a.job-name', 'a.job-card-left', '.job-name a', 'a']
    for (const selector of selectors) {
      const el = root.querySelector(selector) as HTMLAnchorElement | null
      const href = el && el.getAttribute('href')
      if (href) return toAbsolute(href)
    }
    return ''
  }

  const mapDomCard = (card: Element, index: number): RawPagePosting => {
    const title = pickText(card, ['.job-name', '.job-title .job-name', '.job-info .job-name'])
    const url = pickLink(card)
    let externalId = ''
    const matched = url.match(/job_detail\/([^/?#.]+)(?:\.html)?/)
    if (matched) externalId = matched[1]
    if (!externalId) {
      const jobId = card.getAttribute('data-jobid')
      if (jobId) externalId = jobId
    }

    const tags: string[] = []
    card.querySelectorAll('.tag-list li, .job-info .tag-list li').forEach((node) => {
      const text = clean(node.textContent)
      if (text && tags.indexOf(text) < 0) tags.push(text)
    })
    const experience = tags.find((tag) => /年|经验|应届|在校/.test(tag)) || ''
    const education = tags.find((tag) => /大专|本科|硕士|博士|中专|高中|学历/.test(tag)) || ''
    const skills = tags.filter((tag) => tag !== experience && tag !== education).slice(0, 8)

    const locationText = pickText(card, ['.company-location', '.job-area'])
    const locationParts = locationText
      .split('·')
      .map((part) => clean(part))
      .filter(Boolean)
    const city = locationParts.length > 0 ? locationParts[0] : ''
    const district = locationParts.slice(1).join('·')

    return {
      index,
      title,
      company: pickText(card, ['.company-name', '.company-info .company-name', '.boss-name']),
      salaryDesc: pickText(card, ['.job-salary', '.salary']),
      city,
      district,
      experience,
      education,
      skills,
      activeLabel: '',
      publisher: '',
      url,
      externalId,
    }
  }

  const cards = Array.from(
    document.querySelectorAll(
      'li.job-card-box, li.job-card-wrapper, .job-list-box li, ul.job-list-box > li, .search-job-result li',
    ),
  )
  const postings: RawPagePosting[] = []
  cards.forEach((card, index) => {
    const posting = mapDomCard(card, index)
    if (posting.title) postings.push(posting)
  })
  return { source: postings.length ? 'dom' : 'none', postings }
}

/**
 * 点击第 index 张卡片，读取右侧详情面板的活跃文案与 JD。
 * 通过公司名或活跃文案变化确认详情已切换到目标卡片。
 */
async function readCardDetailInPage(
  index: number,
): Promise<{ activeLabel: string; jdText: string; company: string }> {
  const cards = Array.from(
    document.querySelectorAll(
      'li.job-card-box, li.job-card-wrapper, .job-list-box li, ul.job-list-box > li, .search-job-result li',
    ),
  )
  const card = cards[index] as HTMLElement | undefined
  if (!card) return { activeLabel: '', jdText: '', company: '' }

  const clean = (value?: string | null): string => (value || '').replace(/\s+/g, ' ').trim()
  const company = clean(
    (card.querySelector('.company-name, .boss-name') as HTMLElement | null)?.textContent,
  )
  const previous = clean(document.querySelector('.job-detail-box .boss-active-time')?.textContent)

  card.click()

  const deadline = Date.now() + 4000
  let activeLabel = ''
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    const current = clean(document.querySelector('.job-detail-box .boss-active-time')?.textContent)
    if (!current) continue
    const detailText = clean(document.querySelector('.job-detail-box')?.textContent)
    if ((company && detailText.indexOf(company) >= 0) || current !== previous) {
      activeLabel = current
      break
    }
  }

  const jdText = clean(document.querySelector('.job-detail-box')?.textContent).slice(0, 8000)
  return { activeLabel, jdText, company }
}

/** 注入页面执行：返回 'ready' | 'login' | 'captcha' | 'unknown' */
export const DETECT_PAGE_STATE_SCRIPT = `(${detectPageStateInPage.toString()})()`

/** 注入页面执行：返回 ExtractResult */
export const EXTRACT_PAGE_SCRIPT = `(${extractPageJobs.toString()})()`

/** 注入页面执行：点击第 index 张卡片并读取详情 */
export const buildCardDetailScript = (index: number): string =>
  `(${readCardDetailInPage.toString()})(${index})`

/** 供主进程做类型标注的哨兵（不参与运行时逻辑） */
export type { ExtractResult, RawPagePosting }
