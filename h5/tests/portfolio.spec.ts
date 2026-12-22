import { expect, test } from '@playwright/test'

const host = process.env.XIANGLI_PORTFOLIO_TEST_URL
test.skip(!host, 'Requires the isolated HTTPS portfolio rehearsal')

test('公开站浏览与本地领券核销分离', async ({ browser }) => {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 840 } })
  try {
    await page.goto(host!)
    await expect(page.getByText('作品集 · 虚构门店与优惠')).toBeVisible()
    await expect(page.getByRole('heading', { name: '附近店铺' })).toBeVisible()
    await expect(page.getByRole('link', { name: '商户端', exact: true })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()

    let publicApiCalls = 0
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/')) publicApiCalls++
    })
    await page.getByRole('link', { name: '体验领券与核销' }).click()
    await expect(page.getByText('模拟体验 · 操作只保存在当前浏览器')).toBeVisible()
    await page.goto(new URL('/try#shop/judeng', host!).href)
    await page.getByRole('link', { name: '查看优惠', exact: true }).click()
    await page.getByRole('button', { name: '免费领券', exact: true }).click()
    await page.getByRole('button', { name: '前往商户核销' }).click()
    await page.getByRole('button', { name: '校验券码' }).click()
    await page.getByRole('button', { name: '确认核销' }).click()
    await expect(page.getByRole('status').filter({ hasText: '核销成功，券包已更新' })).toBeVisible()
    expect(publicApiCalls).toBe(0)
  } finally { await page.close() }
})
