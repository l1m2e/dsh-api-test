// 浏览器端到端（Playwright）测试：目标项目 api-tests/e2e/ 下的 *.spec 文件的列出、读写与运行。
// 运行走插件内置的 @playwright/test CLI（无头、系统 Chrome），结果解析为紧凑摘要。
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, delimiter, dirname, isAbsolute, join, normalize } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { runE2eProcess } from './e2e-process.js'

const RUN_TIMEOUT_MS = 5 * 60_000
const STEP_TIMEOUT_MS = 5_000
const TEST_TIMEOUT_MS = 15_000

const E2E_DIR_REL = join('api-tests', 'e2e')
const CONFIG_NAME = 'playwright.config.mjs'

const CONFIG_SOURCE = [
  '// 由 dsh-api-test 生成：目标项目前端端到端测试配置。',
  "// 零依赖：普通对象即可（目标项目未安装 @playwright/test）",
  'export default {',
  "  testDir: '.',",
  '',
  "  timeout: 60_000,",
  "  use: { baseURL: 'http://127.0.0.1:5173', headless: true, channel: 'chrome', locale: 'zh-CN', screenshot: 'only-on-failure', video: { mode: 'on', size: { width: 1280, height: 720 } } },",
  '}',
  '',
].join('\n')

/** 旧版生成的配置缺 screenshot/video 时补齐（其余内容保留用户改动）。 */
function ensureMediaKeys(configPath) {
  const text = readFileSync(configPath, 'utf8')
  if (text.includes('video:')) return
  writeFileSync(configPath, text.replace(/(use:\s*\{)/, "$1 screenshot: 'only-on-failure', video: { mode: 'on', size: { width: 1280, height: 720 } },"))
}

const isSpecFile = (name) => /\.spec\.[cm]?js$/.test(name)

// 面板「端到端」页签的人话说明来自 spec 文件里的 @guide 注释（说明随测试文件一起维护，避免第二份清单漂移）：
//   文件级 `@guide 标题/说明/重复运行/前提：<文字>`；用例级在每个 test 上方一行 `@guide 用例：<文字>`，按出现顺序对应。
const GUIDE_FILE_KEYS = { 标题: 'title', 说明: 'desc', 重复运行: 'repeat', 前提: 'prereq' }

function parseGuide(source) {
  const guide = { title: null, desc: null, repeat: null, prereq: null, cases: [], caseCount: 0 }
  const caseNotes = []
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/@guide\s*([^:：]+)[：:]\s*(.*?)\s*$/)
    if (!match) continue
    const key = GUIDE_FILE_KEYS[match[1].trim()]
    if (key) guide[key] = match[2] || null
    else if (match[1].trim() === '用例') caseNotes.push(match[2] || '')
  }
  const titles = [...source.matchAll(/(?:^|\n)[ \t]*(?:test|it)\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)].map((match) => match[2])
  guide.cases = titles.map((title, index) => ({ title, desc: caseNotes[index] || null }))
  guide.caseCount = titles.length
  return guide
}

function toDisplay(root, file) {
  return normalize(join(root, file)).replaceAll('\\', '/').slice(root.replaceAll('\\', '/').length + 1)
}

/** 解析插件内 @playwright/test 的 CLI 入口（bin 目标 cli.js 位于包目录旁，绕过 exports 限制）。 */
function playwrightCliPath() {
  const require = createRequire(import.meta.url)
  const pkgJson = require.resolve('@playwright/test/package.json')
  const cli = join(dirname(pkgJson), 'cli.js')
  if (!existsSync(cli)) throw new Error(`未找到 Playwright CLI：${cli}`)
  return cli
}

export function createE2eManager({ timeoutMs = RUN_TIMEOUT_MS } = {}) {
  function e2eDir(root) {
    return join(root, E2E_DIR_REL)
  }

  function ensureSetup(root) {
    const dir = e2eDir(root)
    mkdirSync(dir, { recursive: true })
    const configPath = join(dir, CONFIG_NAME)
    if (!existsSync(configPath)) writeFileSync(configPath, CONFIG_SOURCE)
    else ensureMediaKeys(configPath)
    return dir
  }

  /** 列出端到端测试文件与配置状态。 */
  function list({ root }) {
    ensureSetup(root)
    const dir = e2eDir(root)
    const rel = E2E_DIR_REL.replaceAll('\\', '/')
    const names = readdirSync(dir).filter((name) => isSpecFile(name)).sort()
    const guides = {}
    for (const name of names) {
      const path = `${rel}/${name}`
      try {
        guides[path] = parseGuide(readFileSync(join(dir, name), 'utf8'))
      } catch {
        // 读不了的 spec 文件不挡整个列表：留空，面板按“无说明”渲染。
        guides[path] = null
      }
    }
    return { ok: true, files: names.map((name) => `${rel}/${name}`), dir: rel, guides }
  }

  /** 校验路径确实位于 api-tests/e2e/ 之下。 */
  function assertE2ePath(root, path) {
    const normalized = normalize(isAbsolute(path) ? path : join(root, path))
    const base = normalize(e2eDir(root))
    if (!normalized.startsWith(base)) throw new Error(`路径必须在 ${E2E_DIR_REL.replaceAll('\\', '/')} 下：${path}`)
    return normalized
  }

  /** 读取一个用例文件的源码。 */
  function read({ root, path }) {
    const file = assertE2ePath(root, path)
    if (!existsSync(file)) throw new Error(`文件不存在：${path}`)
    return { ok: true, path: toDisplay(root, file), source: readFileSync(file, 'utf8') }
  }

  /** 保存用例文件源码（不存在则创建）。 */
  function save({ root, path, source }) {
    if (typeof source !== 'string' || source.trim() === '') throw new Error('source 不能为空')
    const file = assertE2ePath(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
    return { ok: true, file: toDisplay(root, file) }
  }

  /** 运行全部或单个用例文件，返回紧凑结果摘要。 */
  async function run({ root, path, headed = false }) {
    const started = Date.now()
    const dir = ensureSetup(root)
    const configPath = join(dir, CONFIG_NAME)
    const cli = playwrightCliPath()
    // 用例文件 require('@playwright/test')：项目未安装该包，注入插件自身的 node_modules 作为解析回退。
    const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
    const pluginNodeModules = join(pluginRoot, 'node_modules')
    const bundledBrowsers = join(pluginRoot, 'playwright-browsers')
    // 过滤器以文件名匹配（进程 cwd 已是 e2e 目录，绝对/相对长路径在 Windows 下匹配不稳）。
    const specFilter = path ? basename(assertE2ePath(root, path)) : undefined
    // A separate report file cannot be corrupted by test console output or an exit/pipe race.
    const temp = mkdtempSync(join(tmpdir(), 'dsh-e2e-'))
    const reportPath = join(temp, 'report.json')
    // Keep relative paths anchored beside the user's config. Only this temporary
    // overlay changes the run policy; the original config and specs stay intact.
    const runtimeConfig = join(dir, `.dsh-run-${randomUUID()}.config.mjs`)
    const args = ['test', ...(specFilter ? [specFilter] : []), '--config', runtimeConfig, '--reporter', 'json',
      '--max-failures', '1', '--workers', '1', '--retries', '0',
      '--global-timeout', String(Math.max(1, timeoutMs - Math.min(10_000, Math.floor(timeoutMs / 5)))),
      '--output', join(dir, 'test-results', `run-${randomUUID()}`), ...(headed ? ['--headed'] : [])]
    let execution
    let report = {}
    let reportError
    try {
      writeFileSync(runtimeConfig, [
        `import base from ${JSON.stringify(pathToFileURL(configPath).href)}`,
        'const cap = (value, limit) => typeof value === "number" && value > 0 ? Math.min(value, limit) : limit',
        `const use = (value = {}) => ({ ...value, actionTimeout: cap(value.actionTimeout, ${STEP_TIMEOUT_MS}), navigationTimeout: cap(value.navigationTimeout, ${STEP_TIMEOUT_MS}) })`,
        'export default { ...base,',
        `  timeout: cap(base.timeout, ${TEST_TIMEOUT_MS}),`,
        `  expect: { ...base.expect, timeout: cap(base.expect?.timeout, ${STEP_TIMEOUT_MS}) },`,
        '  use: use(base.use),',
        `  projects: base.projects?.map(project => ({ ...project, timeout: cap(project.timeout ?? base.timeout, ${TEST_TIMEOUT_MS}), use: use({ ...base.use, ...project.use }) })),`,
        '}',
      ].join('\n'))
      execution = await runE2eProcess({ executable: process.execPath, args: [cli, ...args], cwd: dir, timeoutMs,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: `${pluginNodeModules}${delimiter}${process.env.NODE_PATH ?? ''}`,
          PLAYWRIGHT_BROWSERS_PATH: bundledBrowsers, PLAYWRIGHT_JSON_OUTPUT_FILE: reportPath },
      })
      try { report = JSON.parse(readFileSync(reportPath, 'utf8')) }
      catch (error) { reportError = String(error.message ?? error) }
    } finally {
      rmSync(runtimeConfig, { force: true })
      rmSync(temp, { recursive: true, force: true })
    }
    // JSON reporter：用例嵌套在 suites[].specs[].tests[] 里，递归展开。
    const collected = []
    const walkSuites = (suites, parentTitle, parentFile) => {
      for (const suite of suites ?? []) {
        const suiteTitle = [parentTitle, suite.title].filter(Boolean).join(' › ')
        const suiteFile = suite.file || parentFile
        for (const spec of suite.specs ?? []) {
          const results = spec.tests?.at(-1)?.results ?? []
          const duration = results.reduce((sum, r) => sum + (r.duration ?? 0), 0)
          const failedResult = results.find((r) => r.error?.message || r.errors?.length)
          const attachments = (results.at(-1)?.attachments ?? [])
            .map((a) => ({ name: a.name, contentType: a.contentType, path: a.path }))
            .filter((a) => typeof a.path === 'string')
          collected.push({
            title: [suiteTitle, spec.title].filter(Boolean).join(' › '),
            file: suiteFile,
            ok: spec.ok === true && (results.at(-1)?.status ?? 'skipped') !== 'skipped',
            status: results.at(-1)?.status ?? 'skipped',
            duration,
            error: failedResult ? [...new Set([failedResult.error?.message, ...(failedResult.errors ?? []).map((error) => error.message)].filter(Boolean))].join('\n').replace(/\u001b\[[\d;]*m/g, '').slice(0, 1800) : null,
            attachments,
          })
        }
        walkSuites(suite.suites, suiteTitle, suiteFile)
      }
    }
    walkSuites(report.suites, '', '')
    const tests = collected
    const failures = []
    if (execution.timedOut) failures.push(`运行达到总时限 ${timeoutMs / 1000} 秒，已请求终止测试进程树。${execution.cleanupError ? `清理异常：${execution.cleanupError}` : ''}`)
    else if (execution.error) failures.push(`无法运行 Playwright：${execution.error}`)
    else if (reportError) failures.push(`Playwright 未生成有效报告（退出码 ${execution.code ?? execution.signal ?? '未知'}）。${execution.stderr.slice(-600) || reportError}`)
    for (const error of report.errors ?? []) {
      const message = error.message ?? error.value ?? String(error)
      // Playwright emits this informational message as a report error for fail-fast runs.
      if (!message.includes('Testing stopped early after 1 maximum allowed failures.')) failures.push(message)
    }
    if (!failures.length && execution.code !== 0 && !tests.some((test) => !test.ok && test.status !== 'skipped')) failures.push(`Playwright 异常退出（${execution.code ?? execution.signal}）`)
    if (!tests.length && !failures.length) failures.push('运行完成但未发现用例')
    // Suite/teardown errors are run-level failures, not additional user test cases.
    if (failures.length && !tests.some((test) => !test.ok && test.status !== 'skipped')) tests.push({ title: execution.timedOut ? 'Playwright 运行超时' : 'Playwright 运行失败', file: specFilter ?? '',
      ok: false, status: execution.timedOut ? 'timedOut' : 'failed', duration: 0, error: failures.join('\n'), attachments: [] })
    // 视频体量保险：超过上限时删掉已通过用例的视频，失败录像（排障需要）与截图保留。
    const VIDEO_BUDGET = 20 * 1024 * 1024
    const videoPaths = (test) => (test.attachments ?? []).filter((a) => a.contentType.startsWith('video/')).map((a) => a.path)
    let videoBytes = 0
    for (const test of tests) for (const path of videoPaths(test)) { try { videoBytes += statSync(path).size } catch { /* 已不存在，不计入 */ } }
    if (videoBytes > VIDEO_BUDGET) {
      for (const test of tests) {
        if (!test.ok) continue
        for (const path of videoPaths(test)) { try { unlinkSync(path) } catch { /* 已不存在 */ } }
        test.attachments = test.attachments.filter((a) => !a.contentType.startsWith('video/'))
      }
    }
    const stats = report.stats ?? {}
    return {
      ok: true,
      stats: {
        expected: stats.expected ?? 0,
        unexpected: Math.max(stats.unexpected ?? 0, tests.filter((test) => !test.ok && test.status !== 'skipped').length),
        flaky: stats.flaky ?? 0,
        skipped: stats.skipped ?? 0,
      },
      tests,
      runErrors: failures.map((message) => message.replace(/\u001b\[[\d;]*m/g, '')),
      durationMs: Date.now() - started,
    }
  }

  return { list, read, save, run }
}
