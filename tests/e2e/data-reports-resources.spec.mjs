// 数据 / 报告 / 资源 三个工作台标签。
import { test, expect } from '@playwright/test'
import { openPanel, workbenchTab, waitForWorkbench } from './helpers.mjs'

test.describe('数据页', () => {
  test('列出本地数据文件 orders.csv', async ({ page }) => {
    await openPanel(page, test)
    await waitForWorkbench(page)
    await workbenchTab(page, '数据').click()
    await expect(page.getByText('orders.csv')).toBeVisible()
  })
})

test.describe('报告页', () => {
  test('本地报告说明、云端报告列表与定时任务区', async ({ page }) => {
    await openPanel(page, test)
    await waitForWorkbench(page)
    await workbenchTab(page, '报告').click()
    await expect(page.getByText('云端报告', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('定时任务', { exact: true })).toBeVisible()
    // 云端报告列表至少 1 份，每份带下载按钮
    await expect(page.getByRole('button', { name: '下载' }).first()).toBeVisible({ timeout: 20_000 })
  })
})

test.describe('资源页', () => {
  test('环境列表加载（类型切片默认「环境」）', async ({ page }) => {
    await openPanel(page, test)
    await waitForWorkbench(page)
    await workbenchTab(page, '资源').click()
    await expect(page.getByText('localhost:3100').first()).toBeVisible({ timeout: 30_000 })
  })

  test('类型切片切换到「接口」并列出接口清单', async ({ page }) => {
    await openPanel(page, test)
    await waitForWorkbench(page)
    await workbenchTab(page, '资源').click()
    // 精确匹配「接口」，避免命中「接口分组」切片
    await page.locator('.dat-chip', { hasText: /^接口$/ }).click()
    await expect(page.getByText('管理员登录').first()).toBeVisible({ timeout: 30_000 })
  })
})
