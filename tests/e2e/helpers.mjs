// 面板 E2E 公共助手：进入应用 → 新会话 → 切到「接口测试」面板。
// 所有定位都基于面板实际渲染的文案与结构（zh 文案），并对 GUI 外壳的导航做了多层兜底。
import { expect } from '@playwright/test'

/** 是否停在「连接到此 Host」配对页（未认证）。 */
export async function isUnauthenticated(page) {
  return page.getByText('连接到此 Host').first().isVisible({ timeout: 2000 }).catch(() => false)
}

/** 未认证时跳过用例，并提示一次性认证引导。 */
export function skipIfUnauthenticated(page, test) {
  return async () => {
    if (await isUnauthenticated(page)) {
      await test.skip(true, '未认证：先运行 `npm run e2e:auth` 完成「连接到此 Host」（粘贴令牌链接或批准配对）')
    }
  }
}

/** 打开 GUI；若没有已打开的会话则新建一个，让右侧边栏出现。 */
export async function openAppShell(page) {
  await page.goto('/')
  if (await isUnauthenticated(page)) throw new Error('未认证：先运行 `npm run e2e:auth`')
  await page.waitForLoadState('networkidle').catch(() => {})
  // 关闭首启弹窗（预览版说明等），避免遮挡整个界面
  for (const name of ['继续', '开始使用', '知道了']) {
    const button = page.getByRole('button', { name })
    if (await button.isVisible().catch(() => false)) {
      await button.click().catch(() => {})
      await page.waitForTimeout(300)
    }
  }
}

/** 确保右侧「接口测试」面板处于打开状态。 */
export async function openApiTestPanel(page) {
  const panelTitle = page.locator('.dat-title', { hasText: '接口测试' })
  if (await panelTitle.first().isVisible().catch(() => false)) return

  // 右侧边栏收起时先展开
  const expand = page.getByRole('button', { name: '打开右侧边栏' })
  if (await expand.isVisible().catch(() => false)) {
    await expand.click().catch(() => {})
    await page.waitForTimeout(400)
  }

  // 没有打开的会话时先新建一个：右侧边栏才会出现标签条。
  const newChat = page.getByText('新会话', { exact: true })
  if (await newChat.first().isVisible().catch(() => false)) {
    await newChat.first().click().catch(() => {})
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(500)
  }

  // 侧边栏顶部条上的「接口测试」标签；存在多个候选时逐个尝试点击。
  const tab = page.getByText('接口测试', { exact: true })
  const count = await tab.count()
  for (let i = 0; i < count; i++) {
    const el = tab.nth(i)
    if (!(await el.isVisible().catch(() => false))) continue
    await el.click().catch(() => {})
    if (await panelTitle.first().isVisible({ timeout: 3000 }).catch(() => false)) return
  }
  throw new Error('未能打开「接口测试」面板：请在右侧边栏中确认「接口测试」标签存在后重试')
}

/** 测试前置：认证 → 打开接口测试面板。 */
export async function openPanel(page, test) {
  await openAppShell(page)
  const skip = await isUnauthenticated(page)
  if (skip) {
    await test.skip(true, '未认证：先运行 `npm run e2e:auth` 完成「连接到此 Host」（粘贴令牌链接或批准配对）')
    return
  }
  await openApiTestPanel(page)
  await expect(panelRoot(page)).toBeVisible()
}

export const panelRoot = (page) => page.locator('.dat-panel.dat-root')

/** 顶部工作台标签（场景/套件/用例/数据/报告/资源）。 */
export function workbenchTab(page, label) {
  return page.locator('.dat-tabs').first().locator('.dat-tab', { hasText: label })
}

/** 项目切换触发器（显示当前项目名 + 下拉）。 */
export const projectTrigger = (page) => page.locator('button.dat-trigger[aria-label="切换项目"]')

/** 项目下拉菜单。 */
export const projectMenu = (page) => page.locator('.dat-menu[role="menu"]')

/** 添加项目弹窗。 */
export const addProjectModal = (page) => page.locator('.dat-modal[role="dialog"][aria-label="添加项目"]')

/** 等待 workbench 数据加载完成（任一标签出现计数徽标或列表行）。 */
export async function waitForWorkbench(page) {
  await expect(projectTrigger(page)).toBeVisible({ timeout: 15_000 })
}
