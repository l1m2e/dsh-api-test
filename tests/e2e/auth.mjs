// 一次性认证引导（三种方式，按优先级自动选择）：
// ① DSH_E2E_TOKEN 环境变量/参数：粘贴令牌链接（已登录设备的 设置 → 远程连接 里复制）。
// ② 复制桌面 App 的已认证 Chromium 分区（AppData\Roaming\@deepseek-ai\dsh-desktop\Partitions\dsh-platform-*）
//    到 tests/e2e/.auth/profile，用系统 Chrome 以持久上下文打开并导出 storageState。
// ③ 都没有：打开空白连接页手动配对/粘贴，脚本等待认证完成。
// 产出：tests/e2e/.auth/state.json（gitignored），供 `npm run test:e2e` 复用。
import { chromium } from '@playwright/test'
import { mkdirSync, existsSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const authDir = join(here, '.auth')
const stateFile = join(authDir, 'state.json')
const profileDir = join(authDir, 'profile')
const base = process.env.DSH_E2E_URL ?? 'http://127.0.0.1:6777'
const token = process.env.DSH_E2E_TOKEN ?? ''

mkdirSync(authDir, { recursive: true })

if (existsSync(stateFile) && !process.env.DSH_E2E_FORCE) {
  const state = JSON.parse(readFileSync(stateFile, 'utf8'))
  const fresh = (state.origins ?? []).some((origin) => (origin.localStorage ?? []).length > 0)
  if (fresh) {
    console.log(`已有认证状态：${stateFile}`)
    console.log('如需重新认证，删除该文件或设置 DSH_E2E_FORCE=1 后重跑。')
    process.exit(0)
  }
}

const findDesktopPartition = () => {
  const partitions = join(process.env.APPDATA ?? '', '@deepseek-ai', 'dsh-desktop', 'Partitions')
  if (!existsSync(partitions)) return undefined
  const dirs = readdirSync(partitions).filter((name) => name.startsWith('dsh-platform-'))
  return dirs.length > 0 ? join(partitions, dirs[0]) : undefined
}

const connectPageGone = async (page) => {
  await page.waitForSelector(':text("连接到此 Host")', { state: 'hidden', timeout: 0 }).catch(() => {})
  await page.waitForLoadState('networkidle').catch(() => {})
}

const executable = process.env.DSH_E2E_CHROME ?? undefined

// ② 复制桌面 App 的已认证分区（零手动步骤）。
const partition = findDesktopPartition()
if (!token && partition) {
  console.log(`复制桌面 App 已认证分区：${partition}`)
  rmSync(profileDir, { recursive: true, force: true })
  mkdirSync(join(authDir, 'profile'), { recursive: true })
  // robocopy 用 0-7 表示成功（1=已复制文件）；>=8 才是失败。
  let copyStatus = 0
  try {
    execSync(`robocopy "${partition}" "${profileDir}" /E /NFL /NDL /NJH /NJS /NP`, { stdio: 'ignore' })
  } catch (error) {
    copyStatus = error.status ?? 8
  }
  if (copyStatus >= 8) throw new Error(`分区复制失败（robocopy ${copyStatus}）`)
  // 复制过来的单例锁会让 Chromium 以为配置被原 App 占用，清掉。
  for (const lock of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile']) {
    const lockPath = join(profileDir, lock)
    if (existsSync(lockPath)) rmSync(lockPath, { force: true })
  }
  console.log('以系统 Chrome 打开复制的分区，导出认证状态…')
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    ...(executable ? { executablePath: executable } : { channel: 'chrome' }),
  })
  const page = await context.newPage()
  await page.goto(base + '/')
  await connectPageGone(page)
  await context.storageState({ path: stateFile })
  await context.close()
  console.log(`认证状态已保存：${stateFile}`)
  process.exit(0)
}

// ①/③ 令牌链接或手动配对。
const browser = await chromium.launch({ headless: false, channel: 'chrome' })
const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } })
const page = await context.newPage()

if (token) {
  const link = /^https?:\/\//.test(token) ? token : `${base}/?token=${token}`
  console.log(`使用令牌链接进入 ${base} …`)
  await page.goto(link)
} else {
  console.log('已打开「连接到此 Host」页面。请在浏览器窗口里：')
  console.log('  ① 粘贴令牌链接（已登录设备的 设置 → 远程连接 里复制）；或')
  console.log('  ② 点「申请配对」，然后到已登录设备的 设置 → 远程连接 批准配对码。')
  console.log('脚本会一直等待，直到进入应用主界面…')
  await page.goto(base + '/')
}

await connectPageGone(page)
await context.storageState({ path: stateFile })
console.log(`认证状态已保存：${stateFile}`)
await browser.close()

