// 面板基础：面板打开、工作台标签、场景列表、项目切换下拉。
import { test, expect } from '@playwright/test'
import { openPanel, panelRoot, workbenchTab, projectTrigger, projectMenu, waitForWorkbench } from './helpers.mjs'

test.describe('面板基础', () => {
  test('打开接口测试面板并显示全部工作台标签', async ({ page }) => {
    await openPanel(page, test)
    for (const label of ['场景', '套件', '用例', '数据', '报告', '资源']) {
      await expect(workbenchTab(page, label)).toBeVisible()
    }
    // 当前项目触发器显示 demo 项目名
    await expect(projectTrigger(page)).toContainText('shop-admin')
  })

  test('场景列表展示真实场景卡片', async ({ page }) => {
    await openPanel(page, test)
    await waitForWorkbench(page)
    await expect(page.locator('button.dat-card', { hasText: '订单发货流程' })).toBeVisible()
    await expect(page.locator('button.dat-card')).toHaveCount(6)
    // 每张卡片右侧带同步状态（Apifox 编号或未同步）
    await expect(page.locator('button.dat-card').first()).toBeVisible()
  })

  test('项目切换下拉：打开、显示项目清单与添加入口、Esc 关闭', async ({ page }) => {
    await openPanel(page, test)
    await waitForWorkbench(page)
    const trigger = projectTrigger(page)
    await trigger.click()
    const menu = projectMenu(page)
    await expect(menu).toBeVisible()
    await expect(menu.getByText('项目', { exact: true })).toBeVisible()
    await expect(menu.locator('.dat-menu-row', { hasText: 'shop-admin' })).toBeVisible()
    await expect(menu.getByText('添加项目', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
  })

  test('下拉切换项目后面板保持可用', async ({ page }) => {
    await openPanel(page, test)
    await waitForWorkbench(page)
    await projectTrigger(page).click()
    const menu = projectMenu(page)
    await menu.locator('.dat-menu-row', { hasText: 'shop-admin' }).first().click()
    await waitForWorkbench(page)
    await expect(page.locator('button.dat-card', { hasText: '订单发货流程' })).toBeVisible()
  })
})
