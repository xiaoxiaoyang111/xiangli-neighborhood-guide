import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const consumerCode = process.env.XIANGLI_DEMO_CONSUMER_CODE || '246810'
const merchantCode = process.env.XIANGLI_DEMO_MERCHANT_CODE || '681024'
const platformCode = process.env.XIANGLI_DEMO_PLATFORM_CODE || '904682'

async function signIn(page: Page, account: string, code: string, next = '/#me') {
  await page.goto('/login?next=' + encodeURIComponent(next))
  await page.getByLabel('账号', { exact: true }).selectOption(account)
  await page.getByLabel('演示口令').fill(code)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

const originalUrl = pathToFileURL(resolve('..', '界面预览.html')).href
async function compareLayout(app: Page, original: Page, selectors: string[]) {
  for (const selector of selectors) {
    const css = (element: Element) => {
      const styles = getComputedStyle(element)
      const columns = element.matches('.shop-row') ? styles.gridTemplateColumns.split(' ')[0] : styles.gridTemplateColumns
      return [styles.display, columns, styles.paddingTop, styles.backgroundColor]
    }
    await expect(app.locator(selector).first()).toBeAttached()
    expect(await app.locator(selector).first().evaluate(css), selector).toEqual(
      await original.locator(selector).first().evaluate(css),
    )
  }
}

for (const width of [360, 390, 430, 1280]) {
  test(`发现页按原稿布局和搜索返回 · ${width}px`, async ({ page, browser }, info) => {
    const viewport = { width, height: 880 }
    await page.setViewportSize(viewport)
    const original = await browser.newPage({ viewport })
    try {
      await original.goto(originalUrl)
      await page.goto('/')
      await compareLayout(page, original, ['.top-inner', '.finder', '.results', '.mobile-nav', '.shop-row'])
      const categoryHeight = (screen: Page) => screen.locator('.types').evaluate(element => element.getBoundingClientRect().height)
      expect(await categoryHeight(page)).toBe(await categoryHeight(original))
      if (width === 390 || width === 1280) {
        await info.attach('原稿', { body: await original.screenshot(), contentType: 'image/png' })
        await info.attach('接口版', { body: await page.screenshot(), contentType: 'image/png' })
      }
      await page.getByLabel('搜索店铺').fill('橘灯')
      await page.getByRole('button', { name: '搜索', exact: true }).click()
      await expect(page.getByRole('heading', { name: '橘灯面包房' })).toBeVisible()
      await expect(page.getByRole('heading', { name: '桥西日咖' })).toHaveCount(0)
      await page.getByRole('heading', { name: '橘灯面包房' }).getByRole('link').click()
      await expect(page.getByRole('heading', { name: '到店优惠' })).toBeVisible()
      await expect(page.getByRole('heading', { name: '门店评价' })).toBeVisible()
      await page.getByRole('link', { name: '返回发现' }).click()
      await expect(page.getByLabel('搜索店铺')).toHaveValue('橘灯')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
    } finally { await original.close() }
  })
}

for (const width of [390, 1280]) {
  test(`门店、券、手记及工作台逐页对照原稿 · ${width}px`, async ({ page, browser }) => {
    const viewport = { width, height: 880 }
    await page.setViewportSize(viewport)
    const original = await browser.newPage({ viewport })
    try {
      for (const [reference, current, selectors] of [
        ['shop/qiaoxi', '/shops/1', ['.top-inner', '.shop-detail', '.detail-intro', '.reviews']],
        ['offer/pour', '/#offer/2/1', ['.top-inner', '.ticket-page', '.about']],
        ['notes', '/notes', ['.top-inner', '.page', 'article.panel']],
        ['note/river', '/notes/1', ['.top-inner', '.page', 'article.panel']],
        ['me', '/me', ['.top-inner', '.page', '.profile-row']],
        ['wallet', '/wallet', ['.top-inner', '.page', '.panel']],
      ] as const) {
        await signIn(page, 'visitor-c', consumerCode, current)
        await original.goto(originalUrl + '#' + reference)
        await compareLayout(page, original, [...selectors])
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
      }
      await signIn(page, 'merchant-a', merchantCode, '/#merchant/redeem')
      for (const [tab, heading, selector] of [
        ['redeem', '到店核销', '.work-grid'], ['offers', '券活动', '.table-scroll'],
        ['orders', '券订单', '.page'], ['profile', '门店资料', 'form[data-form="shop"]'],
      ] as const) {
        await original.goto(originalUrl + '#merchant/' + tab)
        await page.goto('/#merchant/' + tab)
        await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
        await compareLayout(page, original, ['.work-top', '.work-tabs', selector])
      }
      await signIn(page, 'platform-a', platformCode, '/#platform')
      await original.goto(originalUrl + '#platform')
      await compareLayout(page, original, ['.work-top', 'main', '.panel'])
    } finally { await original.close() }
  })
}

test('桌面地图、列表双向联动且支持收藏', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 880 })
  await page.goto('/')
  const pin = page.getByRole('link', { name: '地图 · 桥西日咖' })
  await page.locator('.shop-row').filter({ has: page.getByRole('heading', { name: '桥西日咖' }) }).hover()
  await expect(pin).toHaveClass(/focused/)
  await pin.focus()
  await expect(page.locator('.shop-row.focused')).toContainText('桥西日咖')
  await page.getByRole('button', { name: '放大地图' }).click()
  await expect(page.locator('.map-art')).toHaveAttribute('style', /scale\(1\.3\)/)
  await page.getByRole('button', { name: '收藏桥西日咖', exact: true }).click()
  await page.goto('/#saved')
  await expect(page.getByRole('heading', { name: '桥西日咖' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '桥西日咖' })).toBeVisible()
  await page.getByRole('button', { name: '取消收藏桥西日咖' }).click()
  await expect(page.getByText('还没有收藏门店')).toBeVisible()
})

test('手机地图切换和定位到所选门店', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.district-map')).toBeHidden()
  await page.getByRole('button', { name: '在地图上查看桥西日咖' }).click()
  await expect(page.locator('.district-map')).toBeVisible()
  await expect(page.getByRole('link', { name: '地图 · 桥西日咖' })).toHaveClass(/focused/)
  await page.getByRole('button', { name: '列表', exact: true }).click()
  await expect(page.getByRole('heading', { name: '桥西日咖' })).toBeVisible()
})

test('顾客领券，授权商户核销，顾客刷新券状态', async ({ browser, page }) => {
  await signIn(page, 'visitor-b', consumerCode)
  await page.goto('/shops/2')
  await page.getByRole('link', { name: '查看优惠' }).click()
  await page.getByRole('button', { name: '免费领券' }).or(page.getByRole('link', { name: '查看我的券' })).click()
  await expect(page.getByRole('heading', { name: '海盐面包到店券' })).toBeVisible()
  const pin = page.locator('.code')
  const redeemed = page.locator('.badge').filter({ hasText: /^已核销$/ })
  await expect(pin.or(redeemed)).toBeVisible()
  const merchant = await browser.newPage()
  try {
    await signIn(merchant, 'merchant-b', merchantCode, '/#merchant/redeem')
    if (await pin.isVisible()) {
      await expect(pin).toHaveText(/^\d{12}$/)
      await merchant.getByLabel('券码', { exact: true }).fill((await pin.textContent())!)
      await merchant.getByRole('button', { name: '校验券码' }).click()
      await expect(merchant.getByText('可核销', { exact: true })).toBeVisible()
      await merchant.getByRole('button', { name: '确认核销' }).click()
      await expect(merchant.getByRole('status')).toContainText('核销成功')
      await page.getByRole('button', { name: '刷新券状态' }).click()
      await expect(redeemed).toBeVisible()
    }
    await expect(merchant.getByRole('heading', { name: '核销记录' })).toBeVisible()
    await expect(merchant.getByRole('row').filter({ hasText: '海盐面包到店券' })).toBeVisible()
  } finally { await merchant.close() }
})

test('抢购受理后可刷新并模拟付款', async ({ page }) => {
  await signIn(page, 'visitor-b', consumerCode)
  await page.goto('/shops/1')
  await page.locator('.offer-card').filter({ hasText: '手冲咖啡体验券' }).getByRole('link').click()
  await page.getByRole('button', { name: '抢购体验券' }).or(page.getByRole('link', { name: '查看我的券' })).click()
  await expect(page).toHaveURL(/#(?:order|voucher)\//)
  await page.reload()
  const pay = page.getByRole('button', { name: '确认模拟付款' })
  const held = page.getByRole('link', { name: '查看已发放的券' })
  await expect(pay.or(held).or(page.locator('.code'))).toBeVisible({ timeout: 12000 })
  if (await pay.isVisible()) await pay.click()
  if (await held.isVisible()) await held.click()
  await expect(page.locator('.code')).toHaveText(/^\d{12}$/)
})

test('图文手记、评论和举报由真实接口处理', async ({ page, browser }) => {
  const title = '联调手记 ' + Date.now()
  await signIn(page, 'visitor-a', consumerCode)
  await page.goto('/notes')
  await page.getByRole('button', { name: '发手记' }).click()
  await page.getByLabel('关联门店').selectOption('1')
  await page.getByLabel('标题', { exact: true }).fill(title)
  await page.getByLabel('正文', { exact: true }).fill('用于验证举报和下架流程。')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'tiny.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1kAAAAASUVORK5CYII=', 'base64')
  })
  await page.getByRole('button', { name: '发布手记' }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  const noteUrl = page.url()
  const imageStyle = await page.locator('.note-photo').getAttribute('style')
  const imageSrc = imageStyle?.match(/\/api\/note-images\/[0-9a-f-]+/)?.[0]
  expect(imageSrc).toBeTruthy()
  expect((await page.request.get(imageSrc!)).status()).toBe(200)
  await signIn(page, 'visitor-b', consumerCode)
  await page.goto(noteUrl)
  await page.getByLabel('写评论').fill('隔离验收评论')
  await page.getByRole('button', { name: '发表评论' }).click()
  await expect(page.getByText('隔离验收评论', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '举报手记' }).click()
  await page.getByLabel('补充说明').fill(title)
  await page.getByRole('button', { name: '提交举报' }).click()
  await expect(page.getByRole('status')).toContainText('举报已提交')
  const platform = await browser.newPage()
  try {
    await signIn(platform, 'platform-a', platformCode, '/#platform')
    const row = platform.getByRole('row').filter({ hasText: title })
    await row.getByRole('button', { name: '查看举报' }).click()
    await platform.getByLabel('处理结果').selectOption('已下架')
    await platform.getByLabel('处理说明').fill('演示审核已核对原文')
    await platform.getByRole('button', { name: '记录结果' }).click()
    await expect(row).toContainText('演示审核已核对原文')
  } finally { await platform.close() }
  await page.reload()
  await expect(page.getByRole('heading', { name: '手记暂不可查看' })).toBeVisible()
  expect((await page.request.get(imageSrc!)).status()).toBe(404)
  await page.goto('/me')
  await expect(page.getByText(title, { exact: false }).filter({ hasText: '演示审核已核对原文' })).toBeVisible()
})
