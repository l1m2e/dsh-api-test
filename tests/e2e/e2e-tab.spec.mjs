// 验证运行中 GUI 的「端到端」标签：打开面板 → 切到端到端标签 → 确认用例清单与代码 → 真实运行 → 响应校验。
import { test, expect } from '@playwright/test'
import { openPanel } from './helpers.mjs'

test('端到端标签：清单、代码查看与真实运行', async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const responses = []
  page.on('console', (msg) => {
    const text = msg.text()
    if (text.includes('[e2e-debug] response:')) responses.push(text)
  })
  await openPanel(page, testInfo)
  // 切到端到端标签（最后一个）
  await page.locator('.dat-tabs').first().locator('.dat-tab', { hasText: '端到端' }).click()
  // 用例清单出现
  const row = page.locator('.dat-res-row', { hasText: 'shop-admin-ui.spec.js' })
  await expect(row.first()).toBeVisible({ timeout: 20_000 })
  // 查看代码
  await row.first().click()
  await expect(page.locator('.dat-textarea', { hasText: 'login' }).first()).toBeVisible({ timeout: 10_000 })
  // 真实运行（整套：登录 → 仪表盘 → 订单 → 商品 → 退出），点击前面板会打日志记录响应
  await page.getByRole('button', { name: '全部运行' }).click()
  // 运行响应到达：e2e-debug 日志里的 JSON 含 ok:true 与预期通过数
  await expect.poll(() => responses.some((r) => r.includes('"ok":true') && r.includes('"expected":5')), { timeout: 180_000 }).toBe(true)
  const logged = responses.find((r) => r.includes('"expected":5'))
  expect(logged).toContain('"unexpected":0')
  expect(logged).toContain('登录成功并进入仪表盘')
})
