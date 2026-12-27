// 场景/套件/用例详情：子标签、步骤列表、Apifox 徽章、返回导航、真实运行。
import { test, expect } from '@playwright/test'
import { openPanel, workbenchTab, waitForWorkbench } from './helpers.mjs'

async function openScenarioDetail(page, title = '订单发货流程') {
  await openPanel(page, test)
  await waitForWorkbench(page)
  await workbenchTab(page, '场景').click()
  await expect(page.locator('button.dat-card', { hasText: title })).toBeVisible()
  await page.locator('button.dat-card', { hasText: title }).click()
  await expect(page.locator('.dat-title', { hasText: title })).toBeVisible()
}

test.describe('场景详情', () => {
  test('详情头：标题、子标签、步骤列表与返回', async ({ page }) => {
    await openScenarioDetail(page)
    // 子标签
    for (const label of ['测试步骤', '测试数据', '场景设置']) {
      await expect(page.locator('.dat-tabs-sm .dat-tab', { hasText: label }).first()).toBeVisible()
    }
    // 步骤列表（真实步骤名）
    await expect(page.locator('.dat-steps .dat-step', { hasText: '登录' })).toBeVisible()
    // 返回场景列表
    await page.locator('button[aria-label="返回场景列表"]').click()
    await expect(page.locator('button.dat-card', { hasText: '订单发货流程' })).toBeVisible()
  })

  test('子标签切换：测试数据与场景设置表单', async ({ page }) => {
    await openScenarioDetail(page)
    await page.locator('.dat-tabs-sm .dat-tab', { hasText: '测试数据' }).first().click()
    await expect(page.getByText('本地数据文件', { exact: true })).toBeVisible()
    await page.locator('.dat-tabs-sm .dat-tab', { hasText: '场景设置' }).first().click()
    await expect(page.getByText('失败策略', { exact: true })).toBeVisible()
    await expect(page.getByText('报告详情', { exact: true })).toBeVisible()
  })

  // 真实运行选用只读场景「仪表盘统计」（登录 → 拉取总览），不依赖可变库存数据。
  test('真实运行场景并展示结果统计', async ({ page }) => {
    await openScenarioDetail(page, '仪表盘统计')
    await page.getByRole('button', { name: '运行', exact: true }).click()
    // 同步 + Apifox 真实运行需要一些时间；结果页出现统计瓷片与逐步骤结果
    await expect(page.locator('.dat-stats')).toBeVisible({ timeout: 90_000 })
    await expect(page.locator('.dat-results .dat-result').first()).toBeVisible({ timeout: 15_000 })
    const rows = await page.locator('.dat-results .dat-result').count()
    expect(rows).toBeGreaterThanOrEqual(2)
    const passed = Number((await page.locator('.dat-stat').first().textContent())?.match(/\d+/)?.[0] ?? '0')
    const summary = (await page.locator('.dat-stats').textContent())?.slice(0, 60)
    console.log(`[真实运行] 仪表盘统计：通过=${passed}，统计区=${summary}，结果行=${rows}`)
    expect(passed).toBeGreaterThan(0)
  })

  test('运行历史可展开', async ({ page }) => {
    await openScenarioDetail(page, '仪表盘统计')
    const toggle = page.locator('.dat-hist-toggle')
    await expect(toggle).toBeVisible()
    await toggle.click()
    await expect(page.locator('.dat-hist-row').first()).toBeVisible({ timeout: 15_000 })
  })
})

test.describe('套件与用例', () => {
  test('套件详情：标题、包含场景、运行选项', async ({ page }) => {
    await openPanel(page, test)
    await waitForWorkbench(page)
    await workbenchTab(page, '套件').click()
    await expect(page.locator('button.dat-card', { hasText: '冒烟套件' })).toBeVisible()
    await page.locator('button.dat-card', { hasText: '冒烟套件' }).click()
    await expect(page.locator('.dat-title', { hasText: '冒烟套件' })).toBeVisible()
    await expect(page.getByText('运行选项', { exact: true })).toBeVisible()
    await expect(page.locator('.dat-steps .dat-step', { hasText: 'order-ship-flow' })).toBeVisible()
  })

  test('用例详情：标题、分组与返回', async ({ page }) => {
    await openPanel(page, test)
    await waitForWorkbench(page)
    await workbenchTab(page, '用例').click()
    await expect(page.locator('button.dat-card', { hasText: '登录成功' })).toBeVisible()
    await page.locator('button.dat-card', { hasText: '登录成功' }).click()
    await expect(page.locator('.dat-title', { hasText: '登录成功' })).toBeVisible()
    // 用例分组（正向）以纯文本展示；断言计数「断言 N」
    await expect(page.getByText('正向').first()).toBeVisible()
    await expect(page.getByText(/断言 \d/).first()).toBeVisible()
    await expect(page.locator('button[aria-label="返回用例列表"]')).toBeVisible()
  })
})
