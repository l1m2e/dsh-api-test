# 端到端测试（Playwright）

插件内置微软的 **Playwright** 端到端测试库，覆盖「接口测试」面板的全部用户流程：
面板打开、工作台标签、场景/套件/用例详情、真实运行、项目切换下拉、添加项目弹窗
（含内联报错与临时项目增删）、数据/报告/资源页。

这是**静态**测试：用例固化在 `tests/e2e/*.spec.mjs` 里，任何人任何时候都能重跑，
不依赖 Agent 在场。

## 一次性准备

```sh
cd plugin
pnpm install                 # 安装 @playwright/test
pnpm exec playwright install chromium   # 首次需要下载浏览器
```

## 一次性认证（连接 Host）

面板嵌在 DSH 的 Web GUI 里，GUI 需要「连接到此 Host」鉴权。两种方式：

```sh
# 方式一：已有令牌链接（已登录设备的 设置 → 远程连接 里复制）
DSH_E2E_TOKEN="http://127.0.0.1:6777/?token=xxx" npm run e2e:auth

# 方式二：无令牌，脚本打开浏览器走「申请配对」，
# 然后在已登录设备的 设置 → 远程连接 里批准配对码
npm run e2e:auth
```

认证成功后生成 `tests/e2e/.auth/state.json`（已在 .gitignore 里，含凭据勿提交），
之后的运行全部复用它，不再需要任何手动步骤。

## 运行

```sh
npm run test:e2e            # 全部用例（headless）
npx playwright test --headed    # 有头模式观察执行过程
npx playwright test tests/e2e/panel-core.spec.mjs   # 单文件
```

环境变量：`DSH_E2E_URL`（默认 `http://127.0.0.1:6777`）、`DSH_E2E_TOKEN`（仅认证引导用）。

注意：运行中的桌面 App 需要**加载当前版本的插件**（Host 侧改动需重载插件或重启 App），
否则「导出/下载报告/触发定时任务」等按钮走的还是旧代码。

## 用例清单

| 文件 | 覆盖 |
|---|---|
| `panel-core.spec.mjs` | 面板打开、6 个工作台标签、场景列表卡片、项目切换下拉（打开/切换/Esc） |
| `add-project.spec.mjs` | 添加项目弹窗结构、空目录禁用、无效目录内联报错、取消/Esc、真实添加临时项目并清理 |
| `details.spec.mjs` | 场景详情（子标签/步骤/返回）、真实运行（结果统计）、运行历史展开、套件详情、用例详情 |
| `data-reports-resources.spec.mjs` | 数据页、报告页（云端列表/下载/定时任务）、资源页（环境/接口清单） |

用例全部基于面板实际渲染的中文文案与结构定位；未认证时用例自动跳过并提示引导命令。
