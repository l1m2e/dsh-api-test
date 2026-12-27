// @playwright/test 配置：面向运行中的 DSH Web GUI（桌面 App 内置同一服务）。
//
// 一次性认证：先 `npm run e2e:auth`（或 `pnpm run e2e:auth`）完成「连接 Host」，
// 生成 tests/e2e/.auth/state.json；之后的运行全部复用它。
// 环境变量：
//   DSH_E2E_URL    Host 地址（默认 http://127.0.0.1:6777）
//   DSH_E2E_TOKEN  令牌链接或纯 token（http://127.0.0.1:6777/?token=xxx），
//                  也可以在认证引导页里手动粘贴。
import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const stateFile = new URL('./tests/e2e/.auth/state.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const hasState = existsSync(stateFile)

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'tests/e2e/.results',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.DSH_E2E_URL ?? 'http://127.0.0.1:6777',
    channel: 'chrome',
    headless: true,
    locale: 'zh-CN',
    viewport: { width: 1680, height: 950 },
    ...(hasState ? { storageState: stateFile } : {}),
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
  },
})

