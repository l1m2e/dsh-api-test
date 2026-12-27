// 添加项目弹窗：结构、禁用态、内联报错、Esc/取消关闭、真实添加临时项目并清理。
import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPanel, projectTrigger, projectMenu, addProjectModal, waitForWorkbench } from './helpers.mjs'

async function openAddModal(page) {
  await openPanel(page, test)
  await waitForWorkbench(page)
  await projectTrigger(page).click()
  await projectMenu(page).getByText('添加项目', { exact: true }).click()
  await expect(addProjectModal(page)).toBeVisible()
}

function makeTempProject() {
  const tempRoot = join(tmpdir(), 'dsh-api-test-e2e-playwright-project')
  mkdirSync(`${tempRoot}/api-tests`, { recursive: true })
  writeFileSync(`${tempRoot}/package.json`, '{"name":"e2e-playwright-project","private":true}')
  writeFileSync(`${tempRoot}/api-tests/project.yaml`, 'project:\n  name: e2e-playwright-project\nenvs: {}\n')
  return tempRoot
}

test.describe('添加项目弹窗', () => {
  test('弹窗结构：目录输入、选择目录、可选名称、取消与添加', async ({ page }) => {
    await openAddModal(page)
    const modal = addProjectModal(page)
    await expect(modal.getByText('项目目录', { exact: true })).toBeVisible()
    await expect(modal.locator('input[placeholder="选择或输入项目根目录"]')).toBeVisible()
    await expect(modal.getByRole('button', { name: '选择目录…' })).toBeVisible()
    await expect(modal.getByText('项目名称（可选）', { exact: true })).toBeVisible()
    await expect(modal.getByRole('button', { name: '取消' })).toBeVisible()
    // 目录为空时「添加」禁用
    await expect(modal.getByRole('button', { name: '添加', exact: true })).toBeDisabled()
  })

  test('无效目录：弹窗保持打开并内联报错', async ({ page }) => {
    await openAddModal(page)
    const modal = addProjectModal(page)
    await modal.locator('input[placeholder="选择或输入项目根目录"]').fill('G:/definitely/not/a/project-root-xyz')
    await modal.getByRole('button', { name: '添加', exact: true }).click()
    await expect(modal.locator('.dat-alert', { hasText: '目录不存在' })).toBeVisible({ timeout: 20_000 })
    await expect(modal).toBeVisible()
    await modal.getByRole('button', { name: '取消' }).click()
    await expect(modal).toBeHidden()
  })

  test('取消与 Esc 都能关闭弹窗', async ({ page }) => {
    await openAddModal(page)
    await addProjectModal(page).getByRole('button', { name: '取消' }).click()
    await expect(addProjectModal(page)).toBeHidden()

    await openAddModal(page)
    await page.keyboard.press('Escape')
    await expect(addProjectModal(page)).toBeHidden()
  })

  test('真实添加一个临时项目并清理', async ({ page }) => {
    const tempRoot = makeTempProject()
    await openAddModal(page)
    const modal = addProjectModal(page)
    await modal.locator('input[placeholder="选择或输入项目根目录"]').fill(tempRoot)
    await modal.getByRole('button', { name: '添加', exact: true }).click()
    // 成功后弹窗关闭，面板切换到新项目（各标签计数归零）
    await expect(modal).toBeHidden({ timeout: 90_000 })
    await expect(projectTrigger(page)).toContainText('e2e-playwright-project', { timeout: 20_000 })
    // 清理：打开下拉，移除临时项目
    await projectTrigger(page).click()
    const menu = projectMenu(page)
    const row = menu.locator('.dat-row', { hasText: 'e2e-playwright-project' })
    await row.locator('button[aria-label="移除"]').click()
    await expect(menu.locator('.dat-row', { hasText: 'e2e-playwright-project' })).toBeHidden()
    rmSync(tempRoot, { recursive: true, force: true })
  })
})
