/**
 * @local/dsh-api-test — browser half.
 * DSH loads this module through `window.__ModuleLoader__`; React comes from the page's module table and the theme
 * comes from `--dsw-alias-*` tokens, so this file is plain JavaScript with `React.createElement` and one inline
 * stylesheet. It registers the locale, the `api-test/scenario` action-card body, and the right-sidebar "接口测试"
 * tab: an Apifox-style workbench with top tabs (场景 / 套件 / 用例 / 数据 / 报告 / 资源, remembered in
 * localStorage). The scenario detail mirrors the Apifox desktop scenario page with sub-tabs (测试步骤 / 测试数据 /
 * 测试报告 / CI/CD / 场景设置); suite and case details offer sync/run, results and history. Adding a project and
 * linking one to Apifox happen in modal dialogs. Data comes from GET /dsh-api-test/workbench, with a one-time
 * fallback to the older scenario-list endpoint so the panel still renders against older plugin builds.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-api-test',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } = React

    const ACTION = 'api-test/scenario'
    const NAMESPACE = 'apiTest'
    const PANEL_ID = '@local/dsh-api-test/panel'
    const TAB_STORAGE = 'dsh-api-test.tab'
    const METHOD_CLASS = { GET: 'get', POST: 'post', PUT: 'put', PATCH: 'patch', DELETE: 'delete', HEAD: 'other', OPTIONS: 'other' }
    const PRIMARY_TABS = [['scenario', 'tabScenario'], ['e2e', 'tabE2E']]
    const OVERFLOW_TABS = [['suite', 'tabSuite'], ['case', 'tabCase'], ['data', 'tabData'], ['report', 'tabReport'], ['resource', 'tabResource']]
    const TAB_LIST = [...PRIMARY_TABS, ...OVERFLOW_TABS]
    const TAB_KEYS = TAB_LIST.map(([key]) => key)
    const OVERFLOW_KEYS = OVERFLOW_TABS.map(([key]) => key)
    const TAB_ICONS = { scenario: () => Icon.list(), e2e: () => Icon.monitor() }
    const SUBTABS = [['steps', 'subSteps'], ['data', 'subData'], ['reports', 'subReports'], ['ci', 'subCI'], ['settings', 'subSettings']]
    const KIND_KEYS = { group: 'kind_group', if: 'kind_if', loop: 'kind_loop', forEach: 'kind_forEach', delay: 'kind_delay', script: 'kind_script', scenario: 'kind_scenario', socket: 'kind_socket' }
    const ON_ERROR_CHOICES = [['end', 'err_end'], ['break', 'err_break'], ['ignore', 'err_ignore'], ['continue', 'err_continue']]
    const REPORT_DETAIL_CHOICES = [['all', 'rd_all'], ['error', 'rd_error'], ['none', 'rd_none']]
    const PRIORITY_CHOICES = [['unset', 'prio_unset'], ['0', 'prio_0'], ['1', 'prio_1'], ['2', 'prio_2'], ['3', 'prio_3']]
    const RESOURCE_TYPES = ['environments', 'variables', 'teamVariables', 'endpoints', 'schemas', 'modules', 'mocks', 'commonParameters', 'responseComponents', 'securitySchemes', 'databaseConnections', 'commonScripts', 'runners']
    const EXPORT_FORMATS = ['openapi', 'markdown', 'html', 'postman', 'apifox']
    const CI_TARGETS = [['github', 'ciGithub'], ['gitlab', 'ciGitlab'], ['jenkins', 'ciJenkins']]

    // ---------- Icons: 16px inline SVG, stroked with the current text colour ----------

    function svg(paths, props) {
      return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, ...props }, React.Children.map(paths, (child, index) => React.cloneElement(child, { key: index })))
    }
    const Icon = {
      play: () => svg(h('path', { d: 'M5 3.5v9l7.5-4.5L5 3.5z', fill: 'currentColor', stroke: 'none' })),
      refresh: () => svg([h('path', { d: 'M13 8a5 5 0 0 1-8.5 3.6' }), h('path', { d: 'M3 8a5 5 0 0 1 8.5-3.6' }), h('path', { d: 'M11 2.5v2.2H8.8' }), h('path', { d: 'M5 13.5v-2.2h2.2' })]),
      sync: () => svg([h('path', { d: 'M2.5 6.5a5.5 5.5 0 0 1 9.6-1.6' }), h('path', { d: 'M13.5 9.5a5.5 5.5 0 0 1-9.6 1.6' }), h('path', { d: 'M12.5 2.5v2.5h-2.5' }), h('path', { d: 'M3.5 13.5V11H6' })]),
      sparkles: () => svg([h('path', { d: 'M6 2.5l1 2.6 2.6 1-2.6 1L6 9.7 5 7.1 2.4 6.1 5 5.1 6 2.5z', fill: 'currentColor', stroke: 'none' }), h('path', { d: 'M11.5 8.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z', fill: 'currentColor', stroke: 'none' })]),
      clock: () => svg([h('circle', { cx: 8, cy: 8, r: 5.5 }), h('path', { d: 'M8 5v3.2l2 1.3' })]),
      chevronRight: (props) => svg(h('path', { d: 'M6 4l4 4-4 4' }), props),
      chevronLeft: () => svg(h('path', { d: 'M10 4L6 8l4 4' })),
      chevronDown: (props) => svg(h('path', { d: 'M4 6l4 4 4-4' }), props),
      chevronUp: (props) => svg(h('path', { d: 'M4 10l4-4 4 4' }), props),
      check: () => svg(h('path', { d: 'M3.5 8.5l3 3 6-6.5' })),
      close: () => svg(h('path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' })),
      alert: () => svg([h('path', { d: 'M8 2.5l6 10.5H2L8 2.5z' }), h('path', { d: 'M8 7v3' }), h('path', { d: 'M8 12.2v.1' })]),
      folder: () => svg([h('path', { d: 'M2.5 4.5a1 1 0 0 1 1-1h3l1.5 1.5h4.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-7.5z' })]),
      inbox: () => svg([h('path', { d: 'M2.5 9.5h3l1 1.5h3l1-1.5h3' }), h('path', { d: 'M3.5 4.5h9l1 5v4a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-4l1-5z' })]),
      list: () => svg([h('path', { d: 'M5.5 4h8' }), h('path', { d: 'M5.5 8h8' }), h('path', { d: 'M5.5 12h8' }), h('path', { d: 'M2.5 4h.1' }), h('path', { d: 'M2.5 8h.1' }), h('path', { d: 'M2.5 12h.1' })]),
      plus: () => svg(h('path', { d: 'M8 3.5v9M3.5 8h9' })),
      results: () => svg([h('path', { d: 'M3 12.5V9' }), h('path', { d: 'M8 12.5V5' }), h('path', { d: 'M13 12.5V3' })]),
      copy: () => svg([h('rect', { x: 5.5, y: 5.5, width: 8, height: 8, rx: 1.5 }), h('path', { d: 'M3.5 10.5v-6a1 1 0 0 1 1-1h6' })]),
      download: () => svg([h('path', { d: 'M8 2.5v7.5' }), h('path', { d: 'M4.8 7.2L8 10.4l3.2-3.2' }), h('path', { d: 'M3 13h10' })]),
      file: () => svg([h('path', { d: 'M4 2.5h4.8l3.2 3.2v7.8a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z' }), h('path', { d: 'M8.8 2.5V6h3.2' })]),
      spinner: () => svg(h('path', { d: 'M8 2.5a5.5 5.5 0 1 1-5.2 3.7', className: 'dat-spin' })),
      external: () => svg([h('path', { d: 'M6.5 3.5H4a.5.5 0 0 0-.5.5v8a.5.5 0 0 0 .5.5h8a.5.5 0 0 0 .5-.5V9.5' }), h('path', { d: 'M9.5 2.5h4v4' }), h('path', { d: 'M13.2 2.8L8 8' })]),
      monitor: () => svg([h('rect', { x: 2.5, y: 3.5, width: 11, height: 8, rx: 1 }), h('path', { d: 'M6 13.5h4' }), h('path', { d: 'M8 11.5v2' })]),
    }

    // 轻量 JS 高亮（只读预览用）：注释/字符串/关键字/数字四类，按行输出方便配行号槽。
    const JS_TOKENS = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`)|\b(const|let|var|function|return|if|else|for|while|do|await|async|new|class|extends|import|export|from|default|try|catch|finally|throw|typeof|instanceof|in|of|break|continue|switch|case|delete|void|yield|this|super|null|undefined|true|false)\b|\b(0x[\da-fA-F]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)\b/g
    function highlightJsLines(source) {
      const parts = []
      let last = 0
      for (const match of source.matchAll(JS_TOKENS)) {
        if (match.index > last) parts.push({ text: source.slice(last, match.index) })
        parts.push({ text: match[0], cls: match[1] ? 'dat-tok-c' : match[2] ? 'dat-tok-s' : match[3] ? 'dat-tok-k' : 'dat-tok-n' })
        last = match.index + match[0].length
      }
      if (last < source.length) parts.push({ text: source.slice(last) })
      const lines = [[]]
      for (const part of parts) {
        const segments = part.text.split('\n')
        for (let index = 0; index < segments.length; index++) {
          if (index > 0) lines.push([])
          if (segments[index]) {
            const cell = lines[lines.length - 1]
            cell.push(part.cls ? h('span', { key: cell.length, className: part.cls }, segments[index]) : segments[index])
          }
        }
      }
      return lines
    }

    // ---------- Locale ----------

    const LOCALES = {
      en: {
        heading: 'API test scenario',
        source_frontend: 'frontend code', source_backend: 'backend code', source_spec: 'OpenAPI',
        steps: '{count} steps', cases: '{count} case variants', env: 'environment {env}',
        status_synced: 'Synced to Apifox as scenario {scenarioId}.', 'status_sync-failed': 'Sync failed ({stage}).',
        status_passed: 'All {passed} steps passed.', status_failed: '{failed} of {total} steps failed.', 'status_run-failed': 'Apifox could not run the scenario.',
        'status_analyze-requested': 'Asked the agent to analyze the failures.', status_dismissed: 'Dismissed.',
        sync: 'Sync', run: 'Run', analyze: 'Analyze', dismiss: 'Not now', working: 'Working…',
        panelTitle: 'Automated testing', panelDescription: 'One home for this project\'s tests: API scenarios reviewed, synced to Apifox and run in one click, plus browser end-to-end tests.',
        panelProjects: 'Projects', panelAddProject: 'Add project', removeProject: 'Remove', panelProjectsEmpty: 'No projects yet — add your Git repo root.',
        roleFrontend: 'Frontend', roleBackend: 'Backend', roleFullstack: 'Full stack',
        panelEmpty: 'No scenario YAML under api-tests/scenarios yet. Ask the agent to test a flow to generate one.',
        panelRefresh: 'Refresh', panelCurrent: 'Project', panelSwitch: 'Switch project', panelRoot: 'Project directory',
        panelRootPlaceholder: 'Pick or type a project root directory', panelBrowse: 'Browse…',
        panelBrowseTitle: 'Choose a directory', panelBrowseChoose: 'Choose this folder', panelBrowseUp: 'Parent directory', panelBrowseGo: 'Go', panelBrowseLoading: 'Loading…', panelBrowseEmpty: 'No subdirectories.', panelBrowseTruncated: 'Too many folders; only the first part is shown.', panelBrowseNew: 'New folder', panelBrowseNewName: 'New folder name', panelBrowseCreate: 'Create',
        panelName: 'Project name (optional)',
        panelNamePlaceholder: 'Defaults to the folder name', panelAddHint: 'The directory needs a .git folder or package.json; the project is discovered right after adding.',
        panelAddSubmit: 'Add', cancel: 'Cancel', close: 'Close',
        panelNoCli: 'apifox-cli is not installed; sync and run will fail until it is.', panelNoProject: 'api-tests/project.yaml is missing; ask the agent to discover the project first.',
        panelProblems: 'Needs fixes', ready: 'Ready', notSynced: 'Not synced', passed: 'Passed', failed: 'Failed', totalTime: '{ms} ms',
        assertions: '{failed} of {total} assertions failed', filter_all: 'All', filter_passed: 'Passed', filter_failed: 'Failed',
        totalTimeLabel: 'Total time (ms)', assertionsLabel: 'Assertions failed/total',
        history: 'Run history', historyEmpty: 'No runs recorded yet.', historyMore: 'Show more', historyError: 'Run failed',
        apifoxConnect: 'Link Apifox project', apifoxPick: 'Pick an Apifox project', apifoxEmpty: 'No reachable projects — sign in to Apifox or create one.',
        viewSteps: 'Steps', viewResults: 'Results', back: 'Back to scenarios', backSuite: 'Back to suites', backCase: 'Back to cases',
        stepAsserts: '{count} assert', stepExtracts: 'extract {count}', stepChildren: '{count} nested', stepLoopCount: 'loop × {count}', stepLoopForever: 'loop until break', stepForEachList: 'for each in {list}', stepIfCondition: 'if {cond}', stepGroup: 'group',
        stepOnErrorContinue: 'On Error: continue to next iteration', stepOnErrorBreak: 'On Error: break out of loop', stepOnErrorIgnore: 'On Error: ignore and continue', stepBreakWhen: 'Break when: {cond}',
        duration: '{ms} ms', discovered: 'Project discovered; profile written to api-tests/project.yaml.',
        transport: 'The reply was lost; retry.', unavailable: 'This action is unavailable right now.', access_denied: 'This action is not allowed in this session.',
        read_only: 'This conversation is read-only.', not_live_root: 'This conversation is no longer live.',
        tabScenario: 'Scenarios', tabSuite: 'Suites', tabCase: 'Cases', tabData: 'Data', tabReport: 'Reports', tabResource: 'Resources', tabE2E: 'E2E',
        e2eDir: 'Directory: {dir}',
        e2eEmpty: 'No browser E2E tests yet — put *.spec.mjs files into api-tests/e2e/ (the agent can record flows for you).', e2eRun: 'Run', e2eRunAll: 'Run all',
        e2ePassed: 'passed', e2eFailed: 'failed', e2eSkipped: 'skipped', moreTabs: 'More', loginCheckTitle: 'Automatic login', loginCheckNote: 'Sync adds a visible login request before the business steps in Apifox. Configure the login variables in the selected Apifox environment; the request extracts a fresh token for this run.', procNone: 'No operations.', procNonePre: 'No pre-operations.', procNonePost: 'No post-operations.', procReadonlyHint: 'Pre/post operations are view-only here; edit the scenario YAML or ask the agent to change them.', procMsValue: 'Wait {ms} ms', procConnValue: 'Database connection #{id}', e2eNoSelection: 'Select a spec file to view its code.',
        openDemo: 'Demo app', e2eResults: 'Results',
        headedOff: 'Headed', headedOn: 'Headed on', e2eRunning: 'Running tests…', e2eRunningHeaded: 'Running tests in a visible Chrome window…', e2eRunningHint: 'Stop at the first failure and skip remaining tests. Page actions and navigation wait up to 5 seconds.', e2eStopped: 'Stopped after the first failure; remaining tests were skipped.',
        e2eElapsed: 'Elapsed: {seconds} s', e2eDone: 'Testing finished: {passed} passed, {failed} failed, {skipped} skipped.', e2eRequestTimeout: 'Test run failed: no response within the time limit. The runner stops tests after 5 minutes; you can retry.',
        e2eCases: '{count} cases', e2eRepeat: 'Repeat runs', e2ePrereq: 'Prerequisites', e2eCode: 'Code', e2eGuideMissing: 'No @guide notes in this file yet — ask the agent to add plain-language notes.', e2ePassRatio: '{pass}/{total} passed',
        subSteps: 'Test steps', subData: 'Test data', subReports: 'Test reports', subCI: 'CI/CD', subSettings: 'Scenario settings',
        kind_group: 'Group', kind_if: 'If', kind_loop: 'Loop', kind_forEach: 'For each', kind_delay: 'Wait', kind_script: 'Script', kind_scenario: 'Scenario', kind_socket: 'WS',
        prio_unset: 'Unset', prio_0: 'P0 critical', prio_1: 'P1 high', prio_2: 'P2 medium', prio_3: 'P3 low',
        err_end: 'Stop', err_break: 'Break loop', err_ignore: 'Ignore', err_continue: 'Next step',
        rd_all: 'All', rd_error: 'Errors only', rd_none: 'None',
        setError: 'Failure strategy', setReportDetail: 'Report detail', setPriority: 'Priority', setTags: 'Tags', setTagsPlaceholder: 'Comma separated, e.g. smoke,checkout',
        setPre: 'Global pre operations', setPost: 'Global post operations', setSave: 'Save settings', setSaved: 'Scenario settings saved.',
        addPre: 'Add pre operation', addPost: 'Add post operation',
        proc_script: 'Script', proc_commonScript: 'Common script', proc_wait: 'Wait', proc_database: 'Database',
        procUp: 'Move up', procDown: 'Move down', procRemove: 'Remove', extractAdd: 'Add extraction', extractName: 'Variable name', extractPath: 'Extraction path',
        procCode: 'Script body (pm.*)', procIds: 'Common script ids, comma separated', procMs: 'Milliseconds', procConn: 'Database connection id', procSql: 'SQL query',
        dataBind: 'Local data file', dataUnbind: 'None', dataIdLabel: 'Cloud dataset id', dataIdPlaceholder: 'Leave empty for none',
        dataCurrent: 'Current binding', dataSave: 'Save binding', dataSaved: 'Test data binding saved.', dataPaneEmpty: 'No data files under api-tests/data yet.',
        dataBoundFile: 'file', dataBoundNone: 'no local file', dataIdNone: 'no cloud dataset',
        ciCommand: 'Run command', ciCopy: 'Copy', ciCopied: 'Copied', copyFail: 'Copy failed — select and copy manually.',
        ciGithub: 'GitHub Actions', ciGitlab: 'GitLab CI', ciJenkins: 'Jenkins',
        ciNeedSync: 'Sync to Apifox first; until then the ids in the command are placeholders.', ciToken: 'CI reads APIFOX_CLI_ACCESS_TOKEN from the environment.',
        reportsTitle: 'Cloud reports', reportDownload: 'Download', reportMore: 'Load more', reportsEmpty: 'No cloud reports yet.',
        reportLocal: 'Local reports live in api-tests/.apifox/reports/.', reportSaved: 'Report downloaded: {file}',
        schedulesTitle: 'Schedules', scheduleRunBtn: 'Run now', schedulesEmpty: 'No schedules.', scheduleDone: 'Schedule triggered.',
        resNote: 'Read-only browsing: to modify endpoints, environments or variables, ask the agent in the conversation.',
        res_environments: 'Environments', res_variables: 'Env variables', res_teamVariables: 'Team variables', res_endpoints: 'Endpoints', res_schemas: 'Schemas', res_modules: 'Modules', res_mocks: 'Mocks', res_commonParameters: 'Common parameters', res_responseComponents: 'Response components', res_securitySchemes: 'Security schemes', res_databaseConnections: 'Database connections', res_commonScripts: 'Common scripts', res_runners: 'Runners',
        resEmpty: 'No resources of this type.', resExport: 'Export project', resExportBtn: 'Export', resExported: 'Exported: {file}',
        suiteItems: '{count} scenarios', suiteDynamic: 'Dynamic filter', suiteStopOnFail: 'Stop on fail', suiteRunOpts: 'Run options',
        suiteEmpty: 'No suites under api-tests/suites yet. Ask the agent to group scenarios into one.',
        suiteItemsEmpty: 'No static items (dynamic filter only).', suiteSynced: 'Suite synced.',
        suiteIter: '{count} iterations', suiteIterData: 'Iteration data {value}', suiteCarry: 'Carry runtime variables', suiteUpload: 'Upload report',
        caseCategory: 'Category', caseAssertions: 'Assertions', caseEmpty: 'No single-interface cases under api-tests/cases yet.', caseSynced: 'Case synced.',
        assert_schema: 'schema {count}', assert_inferred: 'inferred {count}', assert_manual: 'manual {count}',
        dataTabName: 'Name', dataTabRows: 'Rows', dataTabSize: 'Size',
        dataTabHint: 'Bind a file on the Test data page of a scenario; runs pass it with -d.',
        dataTabEmpty: 'No data files under api-tests/data yet. Drop a CSV/JSON (one row per line), then bind it in a scenario.',
      },
      zh: {
        heading: '接口测试场景',
        source_frontend: '前端源码', source_backend: '后端源码', source_spec: 'OpenAPI',
        steps: '{count} 步', cases: '{count} 个用例变体', env: '环境 {env}',
        status_synced: '已同步到 Apifox，场景 ID {scenarioId}。', 'status_sync-failed': '同步失败（{stage}）。',
        status_passed: '{passed} 步全部通过。', status_failed: '{total} 步中 {failed} 步失败。', 'status_run-failed': 'Apifox 未能运行该场景。',
        'status_analyze-requested': '已请求 Agent 分析失败原因。', status_dismissed: '已忽略。',
        sync: '同步', run: '运行', analyze: '分析', dismiss: '暂不', working: '处理中…',
        panelTitle: '自动化测试', panelDescription: '本项目测试的统一入口：接口场景一键审阅、同步 Apifox 并运行，外加浏览器端到端测试。',
        panelProjects: '项目', panelAddProject: '添加项目', removeProject: '移除', panelProjectsEmpty: '还没有项目——添加你的 Git 仓库根目录。',
        roleFrontend: '前端', roleBackend: '后端', roleFullstack: '全栈',
        panelEmpty: 'api-tests/scenarios 下还没有场景文件。让 Agent 测一条流程即可生成。',
        panelRefresh: '刷新', panelCurrent: '项目', panelSwitch: '切换项目', panelRoot: '项目目录',
        panelRootPlaceholder: '选择或输入项目根目录', panelBrowse: '选择目录…',
        panelBrowseTitle: '选择目录', panelBrowseChoose: '选择此文件夹', panelBrowseUp: '上级目录', panelBrowseGo: '前往', panelBrowseLoading: '加载中…', panelBrowseEmpty: '没有子目录。', panelBrowseTruncated: '文件夹过多，仅显示前面一部分。', panelBrowseNew: '新建文件夹', panelBrowseNewName: '新文件夹名称', panelBrowseCreate: '创建',
        panelName: '项目名称（可选）', panelNamePlaceholder: '默认取目录名',
        panelAddHint: '目录需包含 .git 或 package.json，添加后会自动发现项目。', panelAddSubmit: '添加', cancel: '取消', close: '关闭',
        panelNoCli: '未安装 apifox-cli，同步与运行会失败。', panelNoProject: '缺少 api-tests/project.yaml，先让 Agent 发现项目。',
        panelProblems: '待修复', ready: '可用', notSynced: '未同步', passed: '通过', failed: '失败', totalTime: '{ms} ms',
        assertions: '断言 {total} 条，失败 {failed} 条', filter_all: '全部', filter_passed: '通过', filter_failed: '失败',
        totalTimeLabel: '总耗时 (ms)', assertionsLabel: '断言 失败/总数',
        history: '运行历史', historyEmpty: '还没有运行记录。', historyMore: '显示更多', historyError: '运行失败',
        apifoxConnect: '连接 Apifox 项目', apifoxPick: '选择要连接的 Apifox 项目', apifoxEmpty: '没有可用项目——先登录 Apifox 或创建一个项目。',
        viewSteps: '步骤', viewResults: '结果', back: '返回场景列表', backSuite: '返回套件列表', backCase: '返回用例列表',
        stepAsserts: '{count} 断言', stepExtracts: '提取 {count}', stepChildren: '{count} 个子步骤', stepLoopCount: '循环 × {count}', stepLoopForever: '循环直到中断', stepForEachList: '遍历 {list}', stepIfCondition: '条件 {cond}', stepGroup: '分组',
        stepOnErrorContinue: 'On Error：跳到下一轮循环', stepOnErrorBreak: 'On Error：跳出循环', stepOnErrorIgnore: 'On Error：忽略错误继续', stepBreakWhen: '中断条件：{cond}',
        duration: '{ms} ms', discovered: '已发现项目，画像已写入 api-tests/project.yaml。',
        transport: '回复丢失，请重试。', unavailable: '该操作当前不可用。', access_denied: '当前会话不允许此操作。',
        read_only: '当前会话为只读。', not_live_root: '当前会话已结束。',
        tabScenario: '场景', tabSuite: '套件', tabCase: '用例', tabData: '数据', tabReport: '报告', tabResource: '资源', tabE2E: '端到端',
        e2eDir: '目录：{dir}',
        e2eEmpty: '还没有浏览器端到端测试——把 *.spec.mjs 放进 api-tests/e2e/（可让 Agent 走查界面后生成）。', e2eRun: '运行', e2eRunAll: '全部运行',
        e2ePassed: '通过', e2eFailed: '失败', e2eSkipped: '跳过', moreTabs: '更多', loginCheckTitle: '自动登录', loginCheckNote: '同步后，Apifox 的业务步骤前会显示「登录并获取 token（自动）」请求。请在所选 Apifox 环境配置登录变量；该请求会提取本次运行的新 token。', procNone: '没有操作。', procNonePre: '没有前置操作。', procNonePost: '没有后置操作。', procReadonlyHint: '前置/后置操作在这里只读；要修改请编辑场景 YAML，或让 Agent 来改。', procMsValue: '等待 {ms} ms', procConnValue: '数据库连接 #{id}', e2eNoSelection: '选择一个用例文件查看代码。',
        openDemo: '演示站', e2eResults: '结果',
        headedOff: '有头运行', headedOn: '已开有头', e2eRunning: '正在运行测试…', e2eRunningHeaded: '正在可见的 Chrome 窗口中运行测试…', e2eRunningHint: '首个失败即停止，后续用例跳过；页面操作和跳转最多等待 5 秒。', e2eStopped: '已在首个失败后停止，尚未执行的用例已跳过。',
        e2eElapsed: '已运行 {seconds} 秒', e2eDone: '测试完成：{passed} 个通过，{failed} 个失败，{skipped} 个跳过。', e2eRequestTimeout: '测试运行失败：等待结果超过时限。执行器会在 5 分钟后终止测试，可以重新运行。',
        e2eCases: '{count} 个用例', e2eRepeat: '重复运行', e2ePrereq: '运行前提', e2eCode: '代码', e2eGuideMissing: '这个文件还没有 @guide 人话说明——让 Agent 补充后即可展示。', e2ePassRatio: '{pass}/{total} 通过',
        subSteps: '测试步骤', subData: '测试数据', subReports: '测试报告', subCI: 'CI/CD', subSettings: '场景设置',
        kind_group: '分组', kind_if: '如果', kind_loop: '循环', kind_forEach: '遍历', kind_delay: '等待', kind_script: '脚本', kind_scenario: '场景', kind_socket: 'WS',
        prio_unset: '未设置', prio_0: 'P0 关键', prio_1: 'P1 高', prio_2: 'P2 中', prio_3: 'P3 低',
        err_end: '终止', err_break: '跳出循环', err_ignore: '忽略', err_continue: '下一步',
        rd_all: '全部', rd_error: '仅失败', rd_none: '不保存',
        setError: '失败策略', setReportDetail: '报告详情', setPriority: '优先级', setTags: '标签', setTagsPlaceholder: '逗号分隔，如：冒烟,下单',
        setPre: '全局前置操作', setPost: '全局后置操作', setSave: '保存设置', setSaved: '场景设置已保存。',
        addPre: '添加前置操作', addPost: '添加后置操作',
        proc_script: '脚本', proc_commonScript: '公共脚本', proc_wait: '等待', proc_database: '数据库',
        procUp: '上移', procDown: '下移', procRemove: '删除', extractAdd: '添加提取变量', extractName: '变量名', extractPath: '提取路径',
        procCode: '脚本代码（pm.*）', procIds: '公共脚本 ID，逗号分隔', procMs: '等待毫秒', procConn: '数据库连接 ID', procSql: 'SQL 查询',
        dataBind: '本地数据文件', dataUnbind: '不绑定', dataIdLabel: '云端数据集 ID', dataIdPlaceholder: '留空表示不绑定',
        dataCurrent: '当前绑定', dataSave: '保存绑定', dataSaved: '测试数据绑定已保存。', dataPaneEmpty: 'api-tests/data 下还没有数据文件。',
        dataBoundFile: '本地文件', dataBoundNone: '未绑定本地文件', dataIdNone: '未绑定云端数据集',
        ciCommand: '运行命令', ciCopy: '复制', ciCopied: '已复制', copyFail: '复制失败，请手动选择复制。',
        ciGithub: 'GitHub Actions', ciGitlab: 'GitLab CI', ciJenkins: 'Jenkins',
        ciNeedSync: '同步到 Apifox 后会填入场景 ID；未同步时命令中的 ID 为占位符。', ciToken: 'CI 会读取环境变量 APIFOX_CLI_ACCESS_TOKEN。',
        reportsTitle: '云端报告', reportDownload: '下载', reportMore: '加载更多', reportsEmpty: '还没有云端报告。',
        reportLocal: '本地报告位于 api-tests/.apifox/reports/。', reportSaved: '报告已下载：{file}',
        schedulesTitle: '定时任务', scheduleRunBtn: '运行一次', schedulesEmpty: '没有定时任务。', scheduleDone: '已触发定时任务运行。',
        resNote: '只读浏览：如需修改接口、环境、变量等，请在对话里让 Agent 处理。',
        res_environments: '环境', res_variables: '环境变量', res_teamVariables: '团队变量', res_endpoints: '接口', res_schemas: '数据模型', res_modules: '接口分组', res_mocks: 'Mock 规则', res_commonParameters: '公共参数', res_responseComponents: '公共响应', res_securitySchemes: '安全方案', res_databaseConnections: '数据库连接', res_commonScripts: '公共脚本', res_runners: '运行器',
        resEmpty: '该类型下没有资源。', resExport: '项目导出', resExportBtn: '导出', resExported: '已导出：{file}',
        suiteItems: '{count} 个场景', suiteDynamic: '动态筛选', suiteStopOnFail: '失败即停', suiteRunOpts: '运行选项',
        suiteEmpty: 'api-tests/suites 下还没有套件。让 Agent 把场景编组即可生成。',
        suiteItemsEmpty: '套件没有静态条目（仅动态筛选）。', suiteSynced: '套件已同步。',
        suiteIter: '{count} 次迭代', suiteIterData: '迭代数据 {value}', suiteCarry: '传递运行时变量', suiteUpload: '上传报告',
        caseCategory: '分类', caseAssertions: '断言', caseEmpty: 'api-tests/cases 下还没有单接口用例。', caseSynced: '用例已同步。',
        assert_schema: 'schema {count}', assert_inferred: '推断 {count}', assert_manual: '手工 {count}',
        dataTabName: '名称', dataTabRows: '行数', dataTabSize: '大小',
        dataTabHint: '数据文件在场景详情的 测试数据 页绑定后，运行时以 -d 传入。',
        dataTabEmpty: 'api-tests/data 下还没有数据文件：放一份 CSV/JSON（每行一条），再到场景详情的测试数据页绑定。',
      },
    }

    // ---------- Styles: theme tokens only; one <style> element per mounted surface ----------

    const CSS = `
.dat-spin{transform-origin:8px 8px;animation:dat-spin 0.9s linear infinite}
@keyframes dat-spin{to{transform:rotate(360deg)}}
.dat-root{--dat-ok:var(--dsw-alias-state-success-primary);--dat-bad:var(--dsw-alias-state-error-primary);--dat-warn:var(--dsw-alias-state-warn-primary);--dat-get:var(--dsw-static-green-500);--dat-post:var(--dsw-static-blue-500);--dat-put:var(--dsw-static-amber-600);--dat-patch:var(--dsw-static-blue-450);--dat-del:var(--dsw-static-red-400);display:flex;flex-direction:column;gap:12px;font-size:13px;line-height:1.55;color:var(--dsw-alias-label-primary)}
.dat-panel.dat-root{height:100%;overflow:auto;box-sizing:border-box;padding:0 14px 28px;gap:12px}
.dat-topbar{position:sticky;top:0;z-index:30;display:flex;flex-direction:column;gap:8px;margin:0 -14px;padding:12px 14px 0;background:transparent;border-bottom:0.5px solid transparent}
.dat-topbar-scrolled{background:var(--dsw-alias-bg-layer-1);border-bottom-color:var(--dsw-alias-border-l1)}
.dat-muted{color:var(--dsw-alias-label-secondary)}
.dat-mono{font-family:var(--ds-font-family-code);font-size:12px}
.dat-row{display:flex;align-items:center;gap:8px}
.dat-grow{flex:1;min-width:0}
.dat-ellipsis{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dat-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px}
.dat-title{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;letter-spacing:.01em}
.dat-title svg{color:var(--dsw-alias-label-tertiary)}
.dat-head .dat-title svg{color:var(--dsw-alias-state-business-primary)}
.dat-iconbtn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:background-color 120ms ease,color 120ms ease}
.dat-iconbtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dat-iconbtn:disabled{opacity:.4;cursor:not-allowed}
.dat-iconbtn:focus-visible,.dat-btn:focus-visible,.dat-card:focus-visible,.dat-chip:focus-visible,.dat-tab:focus-visible{outline:none;box-shadow:inset 0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.dat-btn{display:inline-flex;align-items:center;gap:6px;height:29px;padding:0 12px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;font:inherit;font-size:12.5px;font-weight:500;color:var(--dsw-alias-label-primary);background:transparent;cursor:pointer;white-space:nowrap;transition:background-color 120ms ease,border-color 120ms ease,color 120ms ease}
.dat-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l3)}
.dat-btn:disabled{opacity:.4;cursor:not-allowed}
.dat-btn-primary{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground);font-weight:600}
.dat-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover);border-color:transparent}
.dat-btn-ghost{border-color:transparent;color:var(--dsw-alias-label-secondary)}
.dat-btn-ghost:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover);border-color:transparent}
.dat-card{display:block;width:100%;text-align:start;padding:11px 12px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px;background:transparent;color:inherit;font:inherit;cursor:pointer;transition:border-color 140ms ease,background-color 140ms ease}
.dat-card:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}
.dat-card:active{background:var(--dsw-alias-interactive-bg-active)}
.dat-pill{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 8px;border-radius:999px;font-size:11px;font-weight:500;line-height:1;border:0.5px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dat-pill-ok{color:var(--dat-ok);border-color:color-mix(in srgb,var(--dat-ok) 30%,transparent);background:color-mix(in srgb,var(--dat-ok) 10%,transparent)}.dat-pill-bad{color:var(--dat-bad);border-color:color-mix(in srgb,var(--dat-bad) 30%,transparent);background:color-mix(in srgb,var(--dat-bad) 10%,transparent)}
.dat-clickable{cursor:pointer;border:0;font:inherit}
.dat-clickable:hover{background:color-mix(in srgb,var(--dat-bad) 14%,transparent)}
.dat-dot{width:5px;height:5px;border-radius:50%;background:currentColor;flex:none}
.dat-method{display:inline-flex;align-items:center;justify-content:center;min-width:44px;height:20px;padding:0 7px;border-radius:6px;font-family:var(--ds-font-family-code);font-size:10.5px;font-weight:600;letter-spacing:.03em;background:var(--dat-mc,var(--dsw-alias-label-tertiary));color:#fff}
.dat-method-get{--dat-mc:#16a34a}.dat-method-post{--dat-mc:#6366f1}.dat-method-put{--dat-mc:#d97706}.dat-method-patch{--dat-mc:#0ea5e9}.dat-method-delete{--dat-mc:#dc2626}
.dat-methods{display:inline-flex;align-items:center;gap:4px;flex:none}
.dat-methods .dat-method{min-width:34px;height:16px;padding:0 5px;border-radius:4px;font-size:9.5px}
.dat-kind{display:inline-flex;align-items:center;height:18px;padding:0 7px;border-radius:5px;border:0.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-size:10.5px;font-weight:500;letter-spacing:.02em;white-space:nowrap}
/* Container kinds take the official client's hues: loop/forEach amber, if violet, group green */
.dat-kind-loop,.dat-kind-forEach{color:#f59e0b;border-color:color-mix(in srgb,#f59e0b 45%,transparent);background:color-mix(in srgb,#f59e0b 10%,transparent)}
.dat-kind-if,.dat-kind-else{color:#8b5cf6;border-color:color-mix(in srgb,#8b5cf6 45%,transparent);background:color-mix(in srgb,#8b5cf6 10%,transparent)}
.dat-kind-group{color:#22c55e;border-color:color-mix(in srgb,#22c55e 45%,transparent);background:color-mix(in srgb,#22c55e 10%,transparent)}
/* Helper rows (On Error / break condition): no number, muted or error tone, not real steps */
.dat-step-helper{background:transparent;border:0;padding:6px 10px}
.dat-step-helper-err .dat-helper-icon{color:#ef4444}
.dat-step-helper-muted .dat-helper-icon{color:var(--dsw-alias-label-tertiary)}
.dat-step-helper-err .dat-step-name{color:#ef4444}
.dat-step-helper-muted .dat-step-name{color:var(--dsw-alias-label-secondary)}
.dat-helper-icon{display:inline-flex;width:52px;justify-content:center;color:currentColor}
.dat-tabs{display:flex;align-items:center;gap:4px;overflow-x:auto;scrollbar-width:none}
.dat-tabs::-webkit-scrollbar{display:none}
.dat-tab{position:relative;display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 4px;margin-right:12px;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap;transition:color 120ms ease}
.dat-tab:hover{color:var(--dsw-alias-label-primary)}
.dat-tab-on{color:var(--dsw-alias-label-primary);font-weight:600}
.dat-tab-on::after{content:'';position:absolute;left:2px;right:2px;bottom:-1px;height:2px;border-radius:2px;background:var(--dsw-alias-state-business-primary)}
.dat-tab-count{font-size:11px;font-weight:500;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dat-tab-on .dat-tab-count{color:var(--dsw-alias-state-business-primary);font-weight:600}
/* Apifox-style pill tabs ("测试步骤" active = violet tint + violet text) */
.dat-tabs-sm{gap:4px;overflow:visible}
.dat-tabs-sm .dat-tab{height:28px;font-size:12.5px;padding:0 12px;margin-right:0;border-radius:8px;font-weight:500}
.dat-tabs-sm .dat-tab:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dat-tabs-sm .dat-tab-on{background:color-mix(in srgb,#6366f1 12%,transparent);color:#6366f1;font-weight:600}
.dat-tabs-sm .dat-tab-on::after{display:none}
.dat-tabs-sm .dat-tab-count{color:inherit}
.dat-steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px;overflow:hidden}
/* Step area in the Apifox style: ONE white card, hairline separators between rows, no per-row borders. */
.dat-steps-card{border:0.5px solid var(--dsw-alias-border-l1);border-radius:12px;background:transparent;overflow:hidden}
.dat-flow{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.dat-flow>li+li{border-top:0.5px solid var(--dsw-alias-border-l1)}
.dat-step-row{display:grid;grid-template-columns:22px 52px minmax(0,1fr) auto;gap:10px;align-items:center;padding:9px 14px;background:transparent;transition:background-color 120ms ease}
.dat-step-row:hover{background:transparent}
.dat-step-row .dat-step-main{flex-direction:row;align-items:baseline;gap:10px}
.dat-step-row .dat-step-main .dat-muted{flex:none;max-width:45%}
.dat-step-nested{padding:8px 12px 8px 10px}
.dat-step-nested .dat-step-main{flex-direction:column;gap:0}
.dat-step-main{display:flex;flex-direction:column;gap:1px;min-width:0}
.dat-step-name{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dat-step-meta{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
/* Container rows (loop / if / group): light grey bar, coloured glyph, bold name, muted description, count + chevron. */
.dat-block{display:flex;flex-direction:column}
.dat-block-head{display:grid;grid-template-columns:22px 52px minmax(0,1fr) auto 16px;gap:10px;align-items:center;width:100%;padding:9px 14px;border:0;background:transparent;color:inherit;font:inherit;text-align:start;cursor:pointer;transition:background-color 120ms ease}
.dat-block-head:hover{background:transparent}
.dat-block-head .dat-step-name{font-weight:600}
.dat-block-head .dat-step-main{flex-direction:row;align-items:baseline;gap:10px}
.dat-block-icon{display:inline-flex;justify-content:center;color:#f59e0b}
.dat-block-if .dat-block-icon,.dat-block-else .dat-block-icon{color:#8b5cf6}
.dat-block-group .dat-block-icon{color:#22c55e}
.dat-block-icon svg{width:16px;height:16px}
.dat-block-count{font-size:12px;font-variant-numeric:tabular-nums}
.dat-block-chevron{display:inline-flex;transition:transform 120ms ease}
.dat-block-collapsed .dat-block-chevron{transform:rotate(-90deg)}
.dat-block-body{list-style:none;margin:0;padding:6px 10px 8px 28px;display:flex;flex-direction:column;gap:2px;border-top:0.5px solid var(--dsw-alias-border-l1);background:transparent}
.dat-block-body>li+li{border-top:0.5px solid var(--dsw-alias-border-l1)}
.dat-block-body .dat-step-row{padding:8px 10px}
.dat-block-body .dat-step-row:hover{background:transparent}
.dat-block-body .dat-step-helper{grid-template-columns:52px minmax(0,1fr);padding:6px 10px 6px 32px}
.dat-logincheck{display:flex;flex-direction:column;gap:6px;margin:0 0 6px}
.dat-logincheck-head{display:flex;align-items:center;gap:8px;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:start;cursor:pointer}
.dat-logincheck-head .dat-chevron{display:inline-flex;transition:transform 120ms ease}
.dat-logincheck-head[aria-expanded='true'] .dat-chevron{transform:rotate(90deg)}
/* Read-only processor rows: collapsed by default, click to reveal the highlighted body */
.dat-proc-ro{border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px;background:transparent;overflow:hidden;transition:border-color 120ms ease}
.dat-proc-ro:hover{border-color:var(--dsw-alias-border-l3)}
.dat-proc-open{border-color:var(--dsw-alias-border-l2)}
.dat-proc-head{display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;border:0;background:transparent;color:inherit;font:inherit;text-align:start;cursor:pointer}
.dat-proc-head .dat-chevron{display:inline-flex;transition:transform 120ms ease}
.dat-proc-head[aria-expanded='true'] .dat-chevron{transform:rotate(90deg)}
.dat-proc-body{padding:0 10px 10px;display:flex;flex-direction:column;gap:6px}
/* Code editor: transparent textarea over a highlighted <pre>; identical metrics keep them aligned */
.dat-code{position:relative;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-layer-1)}
.dat-code:focus-within{border-color:var(--dsw-alias-state-business-primary,var(--dsw-alias-border-l3));box-shadow:inset 0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.dat-code-pre,.dat-code-input{margin:0;padding:10px 12px;font-family:var(--ds-font-family-code);font-size:12px;line-height:19px;tab-size:2;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere}
.dat-code-pre{position:relative;display:block;color:var(--dsw-alias-label-primary);pointer-events:none;min-height:inherit}
.dat-code-view{position:static;overflow:auto;border:0.5px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.dat-code-input{position:absolute;inset:0;width:100%;height:100%;box-sizing:border-box;border:0;outline:none;resize:none;background:transparent;color:transparent;caret-color:var(--dsw-alias-label-primary)}
.dat-code-input::placeholder{color:var(--dsw-alias-label-tertiary)}
.dat-code-input::selection{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 30%,transparent)}
.tok-k{color:#c792ea;font-weight:600}
.tok-s{color:#c3e88d}
.tok-n{color:#f78c6c}
.tok-c{color:#7d8590;font-style:italic}
.tok-g{color:#82aaff}
.tok-v{color:var(--dsw-alias-label-primary)}
.tok-p{color:var(--dsw-alias-label-secondary)}
.tok-w{color:inherit}
@media (prefers-color-scheme: light){.tok-k{color:#7c3aed}.tok-s{color:#15803d}.tok-n{color:#c2410c}.tok-c{color:#6b7280}.tok-g{color:#2563eb}.tok-p{color:#6b7280}}
.dat-step{display:grid;grid-template-columns:22px 52px auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:9px 12px;border-top:0.5px solid var(--dsw-alias-border-l1)}
.dat-step:first-child{border-top:0}
.dat-idx{width:20px;height:20px;border-radius:50%;background:var(--dsw-alias-bg-skeleton);color:var(--dsw-alias-label-tertiary);font-size:11px;display:inline-flex;align-items:center;justify-content:center}
.dat-stats{display:grid;grid-template-columns:repeat(4,1fr)}
.dat-stat{padding:2px 14px;border-left:0.5px solid var(--dsw-alias-border-l1);display:flex;flex-direction:column;gap:3px;min-width:0}
.dat-stat:first-child{border-left:0;padding-left:2px}
.dat-stat b{font-size:18px;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.dat-stat span{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dat-seg{display:inline-flex;padding:2px;gap:2px;border-radius:8px;border:0.5px solid var(--dsw-alias-border-l1)}
.dat-chip{height:24px;padding:0 10px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap;transition:background-color 120ms ease,color 120ms ease}
.dat-chip:hover{color:var(--dsw-alias-label-primary)}
.dat-chip-on{background:var(--dsw-alias-bg-skeleton);color:var(--dsw-alias-label-primary);font-weight:500}
.dat-chipwrap{display:flex;flex-wrap:wrap;gap:6px}
.dat-results{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px;overflow:hidden}
.dat-result{display:grid;grid-template-columns:auto minmax(72px,auto) 52px 1fr auto auto;gap:10px;align-items:center;padding:8px 12px;border-top:0.5px solid var(--dsw-alias-border-l1)}
.dat-result:first-child{border-top:0}
.dat-result-passed .dat-tag{color:var(--dat-ok)}.dat-result-failed .dat-tag{color:var(--dat-bad)}
.dat-tag{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:500;white-space:nowrap}
.dat-code{font-family:var(--ds-font-family-code);font-size:12px;font-variant-numeric:tabular-nums}
.dat-code-2{color:var(--dat-ok)}.dat-code-4{color:var(--dat-warn)}.dat-code-5{color:var(--dat-bad)}
.dat-msg{grid-column:1/-1;margin:0;font-size:12px;color:var(--dat-bad);overflow-wrap:anywhere}
.dat-alert{display:flex;gap:8px;align-items:flex-start;padding:9px 11px;border-radius:8px;border:0.5px solid color-mix(in srgb,var(--dat-bad) 25%,transparent);background:color-mix(in srgb,var(--dat-bad) 7%,transparent);font-size:12.5px;color:var(--dsw-alias-label-primary)}
.dat-alert svg{flex:none;margin-top:1px;color:var(--dat-bad)}
.dat-alert-ok{border-color:color-mix(in srgb,var(--dat-ok) 25%,transparent);background:color-mix(in srgb,var(--dat-ok) 7%,transparent)}
.dat-alert-ok svg{color:var(--dat-ok)}
.dat-empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:40px 12px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:12.5px}
.dat-empty svg{opacity:.6}
.dat-trigger{display:inline-flex;align-items:center;gap:5px;height:26px;max-width:200px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;transition:background-color 120ms ease,border-color 120ms ease}
.dat-trigger:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l3)}
.dat-trigger>.dat-ellipsis{max-width:150px}
.dat-trigger svg{color:var(--dsw-alias-label-tertiary)}
/* Workspace selector in the top bar: DSH-style folder + name, reads as the panel's heading. */
.dat-workspace{height:30px;max-width:260px;padding:0 8px 0 6px;gap:7px;font-size:13.5px;font-weight:600;border-color:transparent}
.dat-workspace>.dat-ellipsis{max-width:200px}
.dat-workspace:hover{border-color:var(--dsw-alias-border-l2)}
.dat-anchor{position:relative;display:inline-flex;min-width:0}
.dat-menu{position:absolute;top:calc(100% + 6px);left:0;z-index:60;display:flex;flex-direction:column;gap:2px;min-width:290px;max-width:min(380px,calc(100vw - 32px));padding:6px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-module-platform,var(--dsw-alias-bg-layer-1)));box-shadow:0 16px 40px rgba(0,0,0,.35);animation:dat-menu-in 130ms ease;backdrop-filter:var(--dsw-menu-backdrop-filter,blur(24px) saturate(1.4));-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter,blur(24px) saturate(1.4))}
@keyframes dat-menu-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
.dat-menu-label{padding:3px 9px 5px;font-size:10.5px;font-weight:600;letter-spacing:.05em;color:var(--dsw-alias-label-tertiary)}
.dat-menu-row{display:flex;align-items:center;gap:8px;width:100%;padding:7px 9px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;line-height:1.4;cursor:pointer;text-align:start;transition:background-color 100ms ease}
.dat-menu-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dat-menu-row:disabled{opacity:.5;cursor:not-allowed}
.dat-menu-name{font-weight:500}
.dat-menu-sep{height:0.5px;margin:4px 2px;background:var(--dsw-alias-border-l1)}
.dat-modal-backdrop{position:fixed;inset:0;z-index:600;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-mask-1);animation:dat-fade 140ms ease}
.dat-modal{display:flex;flex-direction:column;gap:12px;box-sizing:border-box;width:min(440px,100%);max-height:calc(100vh - 48px);padding:18px;overflow:auto;border:0.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-2);box-shadow:0 24px 64px rgba(0,0,0,.4);animation:dat-pop 160ms cubic-bezier(.2,.8,.3,1)}
@keyframes dat-fade{from{opacity:0}}
@keyframes dat-pop{from{opacity:0;transform:translateY(8px) scale(.98)}}
.dat-field{display:flex;flex-direction:column;gap:6px}
.dat-label{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dat-footer{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}
/* In-app directory browser (fallback when the OS chooser is not composed) */
.dat-modal:has(.dat-browser){width:min(620px,100%)}
.dat-crumbs{display:flex;align-items:center;flex-wrap:wrap;gap:2px;font-size:12px;min-height:20px}
.dat-crumb{border:0;padding:1px 5px;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;cursor:pointer;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dat-crumb:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dat-browser{display:flex;flex-direction:column;gap:1px;min-height:220px;max-height:320px;overflow:auto;padding:4px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px}
.dat-browser-row{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;text-align:start;cursor:pointer}
.dat-browser-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dat-browser-row svg{color:var(--dsw-alias-label-tertiary);flex:none}
.dat-input{box-sizing:border-box;height:30px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;min-width:0;transition:border-color 120ms ease}
.dat-input:hover{border-color:var(--dsw-alias-border-l3)}
.dat-input:focus-visible{outline:none;box-shadow:inset 0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.dat-textarea{box-sizing:border-box;width:100%;min-height:72px;padding:8px 10px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code);font-size:12px;line-height:1.6;resize:vertical;min-width:0;transition:border-color 120ms ease}
.dat-textarea:focus-visible{outline:none;box-shadow:inset 0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.dat-codeblock{border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px;overflow:hidden}
.dat-codeblock-head{padding:4px 6px 4px 10px;border-bottom:0.5px solid var(--dsw-alias-border-l1)}
.dat-pre{margin:0;padding:10px 12px;overflow:auto;max-height:280px;font-family:var(--ds-font-family-code);font-size:11.5px;line-height:1.6;white-space:pre;color:var(--dsw-alias-label-primary)}
.dat-table{display:flex;flex-direction:column;border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px;overflow:hidden}
.dat-tr{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:10px;align-items:center;padding:8px 12px;border-top:0.5px solid var(--dsw-alias-border-l1);font-size:12.5px}
.dat-tr:first-child{border-top:0}
.dat-tr-4{grid-template-columns:minmax(0,1fr) auto auto auto}
.dat-tr-head{font-size:11.5px;color:var(--dsw-alias-label-tertiary)}
.dat-tr-click{cursor:pointer}
.dat-tr-click:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dat-radio{width:14px;height:14px;border-radius:50%;border:1.5px solid var(--dsw-alias-border-l3);flex:none;display:inline-flex;align-items:center;justify-content:center}
.dat-radio-on{border-color:var(--dsw-alias-state-business-primary)}
.dat-radio-on::after{content:'';width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-business-primary)}
.dat-proc{display:flex;flex-direction:column;gap:8px;padding:10px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px}
.dat-extract{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) auto;gap:6px;align-items:center}
.dat-res-row{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:8px;cursor:pointer;font-size:12.5px;transition:background-color 100ms ease}
.dat-codebox{position:relative;border:0.5px solid var(--dsw-alias-border-l1);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);overflow:hidden}
.dat-codebar{position:absolute;top:6px;right:6px;z-index:2;display:flex;gap:2px}
.dat-codewrap{margin:0;overflow:auto;max-height:420px;padding:10px 0;font-family:var(--ds-font-family-code);font-size:12px;line-height:1.6}
.dat-codeline{display:grid;grid-template-columns:44px minmax(0,1fr)}
.dat-codeline:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent)}
.dat-codegut{user-select:none;text-align:right;padding:0 10px 0 12px;color:var(--dsw-alias-label-tertiary);opacity:.6;font-variant-numeric:tabular-nums}
.dat-codetext{white-space:pre;padding-right:12px}
.dat-tok-k{color:var(--dat-patch)}.dat-tok-s{color:var(--dat-put)}.dat-tok-c{color:var(--dsw-alias-label-tertiary);font-style:italic}.dat-tok-n{color:var(--dat-warn)}
.dat-res-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dat-res-row .dat-chevron{display:inline-flex;transition:transform 120ms ease}
.dat-res-row-open .dat-chevron{transform:rotate(90deg)}
.dat-raw{margin-top:4px;padding:6px 8px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-skeleton);font-family:var(--ds-font-family-code);font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;white-space:pre-wrap;word-break:break-all}
.dat-history{display:flex;flex-direction:column;gap:4px}
.dat-more-on{color:var(--dsw-alias-state-business-primary,var(--dsw-alias-label-primary))}
.dat-more-label{font-size:12px;font-weight:500}
.dat-btn[aria-pressed='true']{box-shadow:inset 0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));color:var(--dsw-alias-state-business-primary,var(--dsw-alias-label-primary))}
.dat-hist-toggle{display:flex;align-items:center;gap:6px;padding:6px 2px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;line-height:1;cursor:pointer}
.dat-hist-toggle svg{display:block}
.dat-hist-label{line-height:1}
.dat-hist-toggle:hover{color:var(--dsw-alias-label-primary)}
.dat-hist-row{display:grid;grid-template-columns:auto 1fr auto auto;gap:10px;align-items:center;padding:8px 10px;border-radius:8px;font-size:12.5px;cursor:pointer;transition:background-color 100ms ease}
.dat-hist-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dat-hist-row>.dat-chevron{display:inline-flex;transition:transform 120ms ease}
.dat-detail-head{align-items:flex-start}
.dat-detail-title{flex-wrap:wrap;row-gap:8px}
.dat-hist-row-open .dat-chevron{transform:rotate(90deg)}
.dat-hist-nested{margin:0 0 4px 24px}
.dat-skel{height:12px;border-radius:6px;background:var(--dsw-alias-bg-skeleton);animation:dat-pulse 1.4s ease-in-out infinite}
@keyframes dat-pulse{0%,100%{opacity:.55}50%{opacity:.85}}
/* Action card body */
.dat-cardbody{padding:16px 18px;display:flex;flex-direction:column;gap:10px}
.dat-cardbody summary{display:block}
`

    // ---------- Small building blocks ----------

    const style = () => h('style', { className: 'dat-style' }, CSS)
    /** Solid HTTP-method badge; renders nothing for steps without a method (loop / group / script …). */
    const MethodBadge = ({ method }) => (typeof method === 'string' && method ? h('span', { className: `dat-method dat-method-${METHOD_CLASS[method.toUpperCase()] ?? 'other'}` }, method.toUpperCase()) : null)
    const KindBadge = ({ kind, t }) => h('span', { className: `dat-kind dat-kind-${kind}` }, t(KIND_KEYS[kind] ?? 'kind_script'))

    // Apifox-style container glyphs (16px, stroked in the container's hue).
    const KIND_ICON = {
      loop: () => svg([h('path', { d: 'M3 8a5 5 0 0 1 8.5-3.5' }), h('path', { d: 'M13 8a5 5 0 0 1-8.5 3.5' }), h('path', { d: 'M11.5 2.5v2.5H9' }), h('path', { d: 'M4.5 13.5V11H7' })]),
      forEach: () => svg([h('path', { d: 'M3 8a5 5 0 0 1 8.5-3.5' }), h('path', { d: 'M13 8a5 5 0 0 1-8.5 3.5' }), h('path', { d: 'M11.5 2.5v2.5H9' }), h('path', { d: 'M4.5 13.5V11H7' })]),
      if: () => svg([h('path', { d: 'M4 3.5h5.5a2.5 2.5 0 0 1 0 5H4' }), h('path', { d: 'M4 3.5v9' }), h('path', { d: 'M4 8.5h7' }), h('path', { d: 'M11 8.5l2 2-2 2' })]),
      else: () => svg([h('path', { d: 'M4 8.5h7' }), h('path', { d: 'M11 8.5l2 2-2 2' })]),
      group: () => svg([h('rect', { x: 2.5, y: 3.5, width: 11, height: 9, rx: 1.5 }), h('path', { d: 'M2.5 6.5h11' })]),
      delay: () => svg([h('circle', { cx: 8, cy: 8, r: 5.5 }), h('path', { d: 'M8 5v3.2l2 1.3' })]),
      script: () => svg([h('path', { d: 'M5.5 4.5L2.5 8l3 3.5' }), h('path', { d: 'M10.5 4.5l3 3.5-3 3.5' })]),
      scenario: () => svg([h('path', { d: 'M3 4.5h10' }), h('path', { d: 'M3 8h10' }), h('path', { d: 'M3 11.5h6' })]),
      onError: () => svg([h('path', { d: 'M8 2.5l6 10.5H2L8 2.5z' }), h('path', { d: 'M8 7v3' }), h('path', { d: 'M8 12.2v.1' })]),
    }
    const Tag = ({ ok, children }) => h('span', { className: 'dat-tag' }, h('span', { className: 'dat-dot' }), children)
    const Pill = ({ tone, children }) => h('span', { className: `dat-pill ${tone ? `dat-pill-${tone}` : ''}` }, children)
    const Button = ({ icon, children, primary, ghost, className, ...rest }) =>
      h('button', { type: 'button', className: ['dat-btn', primary && 'dat-btn-primary', ghost && 'dat-btn-ghost', className].filter(Boolean).join(' '), ...rest }, icon, children)
    const IconButton = ({ icon, label, ...rest }) => h('button', { type: 'button', className: 'dat-iconbtn', 'aria-label': label, title: label, ...rest }, icon)
    const timeLabel = (at) => {
      const date = new Date(at)
      return Number.isNaN(date.getTime()) ? String(at) : date.toLocaleString()
    }
    const basename = (root) => (root ? String(root).replace(/[\\/]+$/, '').split(/[\\/]/).pop() : '')
    const fmtBytes = (bytes) => {
      const value = Number(bytes)
      if (!Number.isFinite(value)) return '–'
      return value >= 1024 ? `${(value / 1024).toFixed(1)} KB` : `${value} B`
    }
    const previewRaw = (raw) => {
      if (raw === undefined || raw === null) return ''
      try {
        const text = JSON.stringify(raw)
        return text.length > 200 ? `${text.slice(0, 200)}…` : text
      } catch {
        return ''
      }
    }

    async function panelFetch(path, options) {
      const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json', ...(options?.headers ?? {}) } })
      const text = await response.text()
      try {
        return JSON.parse(text)
      } catch {
        throw new Error(`HTTP ${response.status} ${text.trim().slice(0, 120)}`)
      }
    }

    /** Clipboard write with a hidden-textarea fallback for surfaces without the async clipboard API. */
    function copyViaArea(text) {
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        area.remove()
        return ok
      } catch {
        return false
      }
    }
    async function copyText(text) {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {
        // Fall through to the textarea path below.
      }
      return copyViaArea(text)
    }

    /**
     * Host services captured in `apply`; the jsdom test stubs them. `pickDirectory` is the OS chooser (native
     * capability only); `listDirectory` backs the in-app browser used when the host composes only `browse`.
     */
    const services = {
      pickDirectory: () => Promise.reject(new Error('uiWorkspace unavailable')),
      listDirectory: () => Promise.reject(new Error('uiWorkspace unavailable')),
      createDirectory: () => Promise.reject(new Error('uiWorkspace unavailable')),
    }

    // ---------- Action card body (chat) ----------

    function detailsOf(proposal) {
      const d = proposal?.details
      if (!d || typeof d !== 'object') return undefined
      const { scenario, path, title, steps } = d
      if (typeof scenario !== 'string' || typeof path !== 'string' || typeof title !== 'string' || typeof steps !== 'number') return undefined
      return { scenario, path, title, steps, cases: typeof d.cases === 'number' ? d.cases : 0, sources: Array.isArray(d.sources) ? d.sources.filter((s) => typeof s === 'string') : [] }
    }
    const dataOf = (decision) => (decision?.data && typeof decision.data === 'object' ? decision.data : {})
    function statusKey(phase) {
      return { passed: 'status_passed', failed: 'status_failed', 'sync-failed': 'status_sync-failed', 'run-failed': 'status_run-failed', 'analyze-requested': 'status_analyze-requested', synced: 'status_synced', dismissed: 'status_dismissed' }[phase]
    }

    function ScenarioBody({ proposal, decision, summary, fallback, act, t }) {
      const details = detailsOf(proposal)
      const [pending, setPending] = useState()
      const [error, setError] = useState()
      const run = useCallback(async (verb) => {
        setPending(verb)
        setError(undefined)
        try {
          const result = await act(verb)
          if (result === undefined) setError('transport')
          else if (result.status === 'refused' || result.status === 'unconfirmed') setError(result.reason === 'unknown' ? 'unavailable' : String(result.reason).replaceAll('-', '_'))
        } catch {
          setError('transport')
        } finally {
          setPending(undefined)
        }
      }, [act])
      if (!details) return fallback
      const phase = decision?.phase
      const data = dataOf(decision)
      const dismissed = phase === 'dismissed'
      const passed = phase === 'passed'
      const busy = pending !== undefined
      const total = Array.isArray(data.steps) ? data.steps.length : details.steps
      const failed = typeof data.failed === 'number' ? data.failed : 0
      const status = statusKey(phase)
      const params = { scenarioId: data.scenarioId ?? '', stage: data.stage ?? '', passed: data.passed ?? total, failed, total }
      const steps = Array.isArray(data.steps) ? data.steps : []
      const problems = Array.isArray(data.problems) ? data.problems.map(String).slice(0, 3) : []
      return h('div', { className: 'dat-root dat-cardbody' },
        style(),
        h('div', { className: 'dat-row' },
          h('span', { className: 'dat-title' }, Icon.list(), details.title),
          h('span', { className: 'dat-grow' }),
          details.sources.map((source) => h('span', { key: source, className: 'dat-pill' }, t(`source_${source}`) ?? source))),
        summary,
        h('div', { className: 'dat-row dat-muted', style: { fontSize: '12.5px' } }, `${t('steps', { count: details.steps })} · ${t('cases', { count: details.cases })}`),
        steps.length > 0 && h('ul', { className: 'dat-results' }, steps.map((step, index) => h('li', { key: `${index}-${step.name ?? ''}`, className: `dat-result dat-result-${step.status}` },
          h(Tag, { key: 'tag' }, t(step.status === 'passed' ? 'passed' : 'failed')),
          h('span', null, step.name),
          step.message ? h('p', { className: 'dat-msg' }, String(step.message).slice(0, 160)) : null))),
        status && h('p', { role: 'status', className: 'dat-muted', style: { fontSize: '12.5px', margin: 0 } }, t(status, params)),
        problems.length > 0 && h('div', { className: 'dat-alert' }, Icon.alert(), h('div', null, problems.map((problem, index) => h('div', { key: index }, problem)))),
        error && h('div', { className: 'dat-alert' }, Icon.alert(), t(error) ?? t('unavailable')),
        !dismissed && !passed && h('div', { className: 'dat-row', style: { marginTop: '4px' } },
          h(IconButton, { icon: Icon.chevronLeft(), label: t('back'), onClick: () => { void run('dismiss') }, disabled: busy }),
          h('span', { className: 'dat-grow' }),
          phase === 'failed' && h(Button, { ghost: true, icon: Icon.sparkles(), disabled: busy, onClick: () => { void run('analyze') } }, t(pending === 'analyze' ? 'working' : 'analyze')),
          phase !== 'synced' && h(Button, { icon: pending === 'sync' ? Icon.spinner() : Icon.sync(), disabled: busy, onClick: () => { void run('sync') } }, t(pending === 'sync' ? 'working' : 'sync')),
          h(Button, { primary: true, icon: pending === 'run' ? Icon.spinner() : Icon.play(), disabled: busy, onClick: () => { void run('run') } }, t(pending === 'run' ? 'working' : 'run'))))
    }

    // ---------- Shared result / history / report views ----------

    function stepRow(step, t, index) {
      return h('li', { key: `${index ?? 0}-${step.name ?? ''}`, className: `dat-result dat-result-${step.status}` },
        h(Tag, null, t(step.status === 'passed' ? 'passed' : 'failed')),
        h('span', { className: 'dat-ellipsis' }, step.name),
        MethodBadge({ method: step.method }),
        h('span', { className: 'dat-muted dat-mono dat-ellipsis', title: step.url }, step.url),
        step.code !== undefined && h('span', { className: `dat-code dat-code-${String(step.code)[0]}` }, String(step.code)),
        step.timeMs !== undefined && h('span', { className: 'dat-muted dat-code' }, `${step.timeMs} ms`),
        step.message && h('p', { className: 'dat-msg' }, step.message))
    }

    /** Stats tiles + status filter chips + per-step rows for one run response. */
    function RunResults({ result, t }) {
      const [filter, setFilter] = useState('all')
      useEffect(() => { setFilter('all') }, [result])
      const steps = Array.isArray(result?.steps) ? result.steps : []
      const shown = steps.filter((step) => filter === 'all' || step.status === filter)
      return h('div', { className: 'dat-root', style: { gap: '10px' } },
        h('div', { className: 'dat-stats' },
          h('div', { className: 'dat-stat', style: { color: 'var(--dat-ok)' } }, h('b', null, String(result.passed ?? 0)), h('span', null, t('passed'))),
          h('div', { className: 'dat-stat', style: { color: result.failed > 0 ? 'var(--dat-bad)' : undefined } }, h('b', null, String(result.failed ?? 0)), h('span', null, t('failed'))),
          h('div', { className: 'dat-stat' }, h('b', null, result.totalTimeMs !== undefined ? String(result.totalTimeMs) : '–'), h('span', null, t('totalTimeLabel'))),
          h('div', { className: 'dat-stat' }, h('b', null, result.assertions ? `${result.assertions.failed ?? 0}/${result.assertions.total ?? 0}` : '–'), h('span', null, t('assertionsLabel')))),
        h('div', { className: 'dat-seg' }, ['all', 'passed', 'failed'].map((key) => h('button', { key, type: 'button', className: `dat-chip ${filter === key ? 'dat-chip-on' : ''}`, onClick: () => { setFilter(key) } },
          `${t(`filter_${key}`)} ${key === 'all' ? steps.length : steps.filter((step) => step.status === key).length}`))),
        steps.length > 0 && h('ul', { className: 'dat-results' }, shown.map((step, index) => stepRow(step, t, index))))
    }

    /** Collapsible run-history list; the parent owns the fetch so several views can share one request. */
    function HistoryView({ history, t, defaultOpen = false }) {
      const [open, setOpen] = useState(defaultOpen)
      const [limit, setLimit] = useState(5)
      const [openRuns, setOpenRuns] = useState(() => new Set())
      const list = Array.isArray(history) ? history : []
      const toggleRun = (key) => setOpenRuns((previous) => {
        const next = new Set(previous)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
      return h('div', { className: 'dat-history' },
        h('button', { type: 'button', className: 'dat-hist-toggle', onClick: () => { setOpen((value) => !value) } },
          Icon.clock(), h('span', { className: 'dat-hist-label' }, `${t('history')}${Array.isArray(history) ? ` · ${history.length}` : ''}`), h('span', { className: 'dat-chevron' }, Icon.chevronRight())),
        open && list.length === 0 && h('div', { className: 'dat-muted', style: { fontSize: '12.5px', padding: '4px 2px' } }, t('historyEmpty')),
        open && list.slice(0, limit).map((entry, index) => {
          const key = `${entry.at}-${index}`
          const expanded = openRuns.has(key)
          const failedRun = entry.ok === false || entry.failed > 0
          return h('div', { key, className: `dat-hist-row ${expanded ? 'dat-hist-row-open' : ''}`, role: 'button', tabIndex: 0, onClick: () => { toggleRun(key) }, onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleRun(key) } } },
            h('span', { className: 'dat-tag', style: { color: failedRun ? 'var(--dat-bad)' : 'var(--dat-ok)' } }, h('span', { className: 'dat-dot' }), entry.ok === false ? t('historyError') : `${entry.passed ?? 0}/${(entry.passed ?? 0) + (entry.failed ?? 0)}`),
            h('span', { className: 'dat-grow dat-ellipsis' }, timeLabel(entry.at), entry.ok === false && h('span', { className: 'dat-muted' }, ` · ${(entry.problems ?? []).join('；')}`)),
            h('span', { className: 'dat-muted dat-code' }, entry.totalTimeMs !== undefined ? t('duration', { ms: entry.totalTimeMs }) : ''),
            h('span', { className: 'dat-chevron' }, Icon.chevronRight()),
            expanded && Array.isArray(entry.steps) && entry.steps.length > 0 && h('ul', { className: 'dat-results dat-hist-nested', style: { gridColumn: '1/-1' } }, entry.steps.map((step, stepIndex) => stepRow(step, t, stepIndex))),
            expanded && entry.ok === false && h('div', { className: 'dat-alert', style: { gridColumn: '1/-1' } }, Icon.alert(), h('div', null, (entry.problems ?? []).map(String).join('；'))))
        }),
        open && list.length > limit && h(Button, { ghost: true, onClick: () => { setLimit((value) => value + 10) } }, t('historyMore')))
    }

    /** Paginated cloud reports with a per-item download button. */
    function CloudReports({ t, sessionId, root, perPage = 10 }) {
      const [items, setItems] = useState([])
      const [loaded, setLoaded] = useState(false)
      const [page, setPage] = useState(0)
      const [more, setMore] = useState(false)
      const [loading, setLoading] = useState(false)
      const [downloading, setDownloading] = useState()
      const [notice, setNotice] = useState()
      const query = `sessionId=${encodeURIComponent(sessionId)}${root ? `&root=${encodeURIComponent(root)}` : ''}`
      const loadPage = useCallback(async (next) => {
        setLoading(true)
        try {
          const response = await panelFetch(`/dsh-api-test/reports?page=${next}&perPage=${perPage}&${query}`)
          const list = Array.isArray(response?.items) ? response.items : []
          setItems((previous) => (next === 1 ? list : [...previous, ...list]))
          setPage(next)
          setMore(list.length >= perPage)
          setLoaded(true)
        } catch (error) {
          setNotice({ problems: [`${t('transport')}（${error?.message ?? error}）`] })
        } finally {
          setLoading(false)
        }
      }, [perPage, query, t])
      useEffect(() => { void loadPage(1) }, [loadPage])
      const download = useCallback(async (id) => {
        setDownloading(id)
        setNotice(undefined)
        try {
          const response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action: 'reportDownload', sessionId, ...(root ? { root } : {}), id }) })
          setNotice(response?.ok ? { file: response.file } : { problems: (response?.problems ?? [t('unavailable')]).map(String) })
        } catch (error) {
          setNotice({ problems: [`${t('transport')}（${error?.message ?? error}）`] })
        } finally {
          setDownloading(undefined)
        }
      }, [root, sessionId, t])
      return h('div', { className: 'dat-root', style: { gap: '8px' } },
        h('div', { className: 'dat-row' },
          h('span', { className: 'dat-title', style: { fontSize: '13px' } }, t('reportsTitle')),
          h('span', { className: 'dat-grow' }),
          loading && h('span', { className: 'dat-muted', style: { display: 'inline-flex' } }, Icon.spinner())),
        !loaded && h('div', { className: 'dat-skel', style: { width: '70%' } }),
        loaded && items.length === 0 && h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, t('reportsEmpty')),
        items.map((item, index) => h('div', { key: `${item.id ?? index}`, className: 'dat-tr dat-tr-4' },
          h('span', { className: 'dat-grow dat-ellipsis', style: { fontWeight: 500 }, title: item.name }, item.raw?.title ?? item.name ?? `#${item.id}`),
          item.raw?.status !== undefined ? h(Pill, null, String(item.raw.status)) : h('span', null),
          item.raw?.duration !== undefined ? h('span', { className: 'dat-muted dat-code' }, `${item.raw.duration} ms`) : h('span', null),
          h(Button, { icon: downloading === item.id ? Icon.spinner() : Icon.download(), disabled: downloading !== undefined, onClick: () => { void download(item.id) } }, t('reportDownload')))),
        more && h('div', null, h(Button, { ghost: true, disabled: loading, onClick: () => { void loadPage(page + 1) } }, t('reportMore'))),
        notice && (notice.file
          ? h('div', { className: 'dat-muted', role: 'status', style: { fontSize: '12.5px' } }, t('reportSaved', { file: notice.file }))
          : h('div', { className: 'dat-alert', role: 'alert' }, Icon.alert(), h('div', null, notice.problems.join('；')))))
    }

    /** Read-only schedule list with a manual trigger. */
    function SchedulesSection({ t, sessionId, root }) {
      const [items, setItems] = useState()
      const [running, setRunning] = useState()
      const [notice, setNotice] = useState()
      const query = `sessionId=${encodeURIComponent(sessionId)}${root ? `&root=${encodeURIComponent(root)}` : ''}`
      useEffect(() => {
        let alive = true
        panelFetch(`/dsh-api-test/schedules?page=1&${query}`)
          .then((response) => { if (alive) setItems(Array.isArray(response?.items) ? response.items : []) })
          .catch(() => { if (alive) setItems([]) })
        return () => { alive = false }
      }, [query])
      const run = useCallback(async (id) => {
        setRunning(id)
        setNotice(undefined)
        try {
          const response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action: 'scheduleRun', sessionId, ...(root ? { root } : {}), id }) })
          setNotice(response?.ok ? { done: true } : { problems: (response?.problems ?? [t('unavailable')]).map(String) })
        } catch (error) {
          setNotice({ problems: [`${t('transport')}（${error?.message ?? error}）`] })
        } finally {
          setRunning(undefined)
        }
      }, [root, sessionId, t])
      return h('div', { className: 'dat-root', style: { gap: '8px' } },
        h('div', { className: 'dat-row' }, h('span', { className: 'dat-title', style: { fontSize: '13px' } }, t('schedulesTitle')), h('span', { className: 'dat-grow' })),
        !Array.isArray(items) && h('div', { className: 'dat-skel', style: { width: '60%' } }),
        Array.isArray(items) && items.length === 0 && h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, t('schedulesEmpty')),
        Array.isArray(items) && items.map((item, index) => h('div', { key: `${item.id ?? index}`, className: 'dat-tr dat-tr-4' },
          h('span', { className: 'dat-grow dat-ellipsis', style: { fontWeight: 500 }, title: item.name }, item.name ?? `#${item.id}`),
          h('span', null),
          h('span', { className: 'dat-muted dat-mono' }, `#${item.id ?? '?'}`),
          h(Button, { icon: running === item.id ? Icon.spinner() : Icon.play(), disabled: running !== undefined, onClick: () => { void run(item.id) } }, t('scheduleRunBtn')))),
        notice && (notice.done
          ? h('div', { className: 'dat-muted', role: 'status', style: { fontSize: '12.5px' } }, t('scheduleDone'))
          : h('div', { className: 'dat-alert', role: 'alert' }, Icon.alert(), h('div', null, notice.problems.join('；')))))
    }

    /** Titled code block with a clipboard button. */
    function CodeBlock({ title, code, t }) {
      const [state, setState] = useState('')
      const timer = useRef(null)
      useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
      const copy = useCallback(async () => {
        const ok = await copyText(code)
        setState(ok ? 'ok' : 'fail')
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => { setState('') }, 1500)
      }, [code])
      return h('div', { className: 'dat-codeblock' },
        h('div', { className: 'dat-row dat-codeblock-head' },
          h('span', { className: 'dat-grow dat-muted', style: { fontSize: '11.5px' } }, title),
          h(Button, { ghost: true, icon: Icon.copy(), onClick: () => { void copy() } }, state === 'ok' ? t('ciCopied') : state === 'fail' ? t('copyFail') : t('ciCopy'))),
        h('pre', { className: 'dat-pre' }, code))
    }

    // ---------- Overlays: modal dialog, add-project dialog, Apifox link dialog ----------

    /** Centered dialog over the whole window; Escape and a backdrop mousedown close it unless `locked`. */
    function Modal({ title, closeLabel, locked, onClose, footer, children }) {
      useEffect(() => {
        if (locked) return undefined
        const onKey = (event) => { if (event.key === 'Escape') onClose() }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [locked, onClose])
      return h('div', { className: 'dat-modal-backdrop', onMouseDown: (event) => { if (!locked && event.target === event.currentTarget) onClose() } },
        h('div', { className: 'dat-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
          h('div', { className: 'dat-row', style: { justifyContent: 'space-between' } },
            h('span', { className: 'dat-title' }, title),
            h(IconButton, { icon: Icon.close(), label: closeLabel, disabled: locked, onClick: onClose })),
          children,
          footer))
    }

    /**
     * In-app directory browser (the host's "browse" capability): breadcrumb trail, child-directory rows,
     * a path input, and "new folder". Selecting a row descends; "choose" returns the current level's path.
     * This is the fallback for when the OS chooser is not composed (Web GUI sessions).
     */
    function DirectoryBrowser({ t, onClose, onPicked }) {
      const [listing, setListing] = useState(null)
      const [draft, setDraft] = useState('')
      const [error, setError] = useState()
      const [busy, setBusy] = useState(false)
      const [creating, setCreating] = useState(false)
      const [newName, setNewName] = useState('')
      const load = useCallback(async (path) => {
        setBusy(true)
        setError(undefined)
        setCreating(false)
        try {
          const next = await services.listDirectory(path)
          setListing(next)
          setDraft(next.path)
        } catch (reason) {
          setError(reason?.message ?? String(reason))
        } finally {
          setBusy(false)
        }
      }, [])
      useEffect(() => { void load() }, [load])
      const sep = listing ? ((listing.home ?? listing.crumbs[0]?.path ?? listing.path).includes('\\') ? '\\' : '/') : '/'
      const go = (path) => { if (path && path !== listing?.path) void load(path) }
      const createFolder = async () => {
        const name = newName.trim()
        if (!name || !listing || busy) return
        setBusy(true)
        setError(undefined)
        try {
          const created = await services.createDirectory(listing.path, name)
          setNewName('')
          setCreating(false)
          await load(created)
        } catch (reason) {
          setError(reason?.message ?? String(reason))
        } finally {
          setBusy(false)
        }
      }
      const visible = (listing?.entries ?? []).filter((entry) => !entry.hidden)
      return h(Modal, {
          title: t('panelBrowseTitle'),
          closeLabel: t('close'),
          onClose,
          footer: h('div', { className: 'dat-footer' },
            h(Button, { ghost: true, onClick: onClose }, t('cancel')),
            h(Button, { primary: true, icon: Icon.check(), disabled: !listing || busy, onClick: () => { onPicked(listing.path) } }, t('panelBrowseChoose'))),
        },
        h('div', { className: 'dat-field' },
          h('div', { className: 'dat-row' },
            h(IconButton, { icon: Icon.chevronUp(), label: t('panelBrowseUp'), disabled: !listing || listing.crumbs.length <= 1 || busy, onClick: () => { go(listing.crumbs[listing.crumbs.length - 2]?.path) } }),
            h('input', { className: 'dat-input dat-grow', value: draft, spellCheck: false, placeholder: listing?.path ?? '', 'aria-label': t('panelRoot'), onChange: (event) => { setDraft(event.target.value) }, onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); go(draft.trim()) } } }),
            h(Button, { ghost: true, disabled: busy || !draft.trim(), onClick: () => { go(draft.trim()) } }, t('panelBrowseGo'))),
          listing && h('div', { className: 'dat-crumbs' }, listing.crumbs.flatMap((crumb, index) => [
            h('button', { key: `${index}-crumb`, type: 'button', className: 'dat-crumb', disabled: busy, title: crumb.path, onClick: () => { go(crumb.path) } }, index === 0 ? crumb.path : crumb.name),
            index < listing.crumbs.length - 1 ? h('span', { key: `${index}-sep`, className: 'dat-muted' }, sep) : null,
          ]).filter(Boolean))),
        error && h('div', { className: 'dat-alert', role: 'alert' }, Icon.alert(), h('div', null, error)),
        h('div', { className: 'dat-browser' },
          busy && !listing && h('div', { className: 'dat-muted' }, t('panelBrowseLoading')),
          listing && !busy && visible.length === 0 && h('div', { className: 'dat-muted' }, t('panelBrowseEmpty')),
          visible.map((entry) => h('button', { key: entry.path, type: 'button', className: 'dat-browser-row', disabled: busy, title: entry.path, onClick: () => { go(entry.path) }, onDoubleClick: () => { onPicked(entry.path) } },
            Icon.folder(), h('span', { className: 'dat-grow dat-ellipsis' }, entry.name), Icon.chevronRight())),
          listing?.truncated && h('div', { className: 'dat-muted', style: { fontSize: '12px', padding: '4px 8px' } }, t('panelBrowseTruncated'))),
        listing && h('div', { className: 'dat-row', style: { marginTop: '4px' } },
          creating
            ? h('div', { className: 'dat-row dat-grow' },
                h('input', { className: 'dat-input dat-grow', value: newName, autoFocus: true, placeholder: t('panelBrowseNewName'), spellCheck: false, onChange: (event) => { setNewName(event.target.value) }, onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); void createFolder() } } }),
                h(Button, { primary: true, disabled: busy || !newName.trim(), onClick: () => { void createFolder() } }, t('panelBrowseCreate')),
                h(IconButton, { icon: Icon.close(), label: t('cancel'), disabled: busy, onClick: () => { setCreating(false) } }))
            : h(Button, { ghost: true, icon: Icon.plus(), disabled: busy, onClick: () => { setCreating(true) } }, t('panelBrowseNew'))))
    }

    /** Add-project dialog: type or pick a directory, optional display name; failures stay inside the dialog. */
    function AddProjectModal({ t, onClose, onAdded }) {
      const [dir, setDir] = useState('')
      const [name, setName] = useState('')
      const [pending, setPending] = useState(false)
      const [problems, setProblems] = useState()
      const [browserOpen, setBrowserOpen] = useState(false)
      const submit = useCallback(async () => {
        const root = dir.trim()
        if (!root || pending) return
        setPending(true)
        setProblems(undefined)
        try {
          const response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action: 'addProject', root, ...(name.trim() ? { name: name.trim() } : {}) }) })
          if (!response?.ok) {
            setProblems((response?.problems ?? [t('transport')]).map(String))
            return
          }
          onAdded({ root: typeof response.root === 'string' ? response.root : root, projects: response.projects, notes: response.notes })
        } catch (error) {
          setProblems([`${t('transport')}（${error?.message ?? error}）`])
        } finally {
          setPending(false)
        }
      }, [dir, name, onAdded, pending, t])
      const browse = useCallback(async () => {
        try {
          const picked = await services.pickDirectory()
          if (picked) setDir(picked)
          setProblems(undefined)
        } catch (error) {
          // The OS chooser is not composed on this surface (Web GUI serves only "browse"); fall back to the in-app browser.
          setBrowserOpen(true)
        }
      }, [])
      const onEnter = (event) => { if (event.key === 'Enter') void submit() }
      if (browserOpen) return h(DirectoryBrowser, { t, onClose: () => { setBrowserOpen(false) }, onPicked: (path) => { setDir(path); setProblems(undefined); setBrowserOpen(false) } })
      return h(Modal, {
          title: t('panelAddProject'),
          closeLabel: t('close'),
          locked: pending,
          onClose,
          footer: h('div', { className: 'dat-footer' },
            h(Button, { ghost: true, disabled: pending, onClick: onClose }, t('cancel')),
            h(Button, { primary: true, icon: pending ? Icon.spinner() : Icon.plus(), disabled: pending || !dir.trim(), onClick: () => { void submit() } }, pending ? t('working') : t('panelAddSubmit'))),
        },
        h('div', { className: 'dat-field' },
          h('label', { className: 'dat-label' }, t('panelRoot')),
          h('div', { className: 'dat-row' },
            h('input', { className: 'dat-input dat-grow', value: dir, placeholder: t('panelRootPlaceholder'), autoFocus: true, spellCheck: false, onChange: (event) => { setDir(event.target.value) }, onKeyDown: onEnter }),
            h(Button, { icon: Icon.folder(), disabled: pending, onClick: () => { void browse() } }, t('panelBrowse')))),
        h('div', { className: 'dat-field' },
          h('label', { className: 'dat-label' }, t('panelName')),
          h('input', { className: 'dat-input', style: { width: '100%' }, value: name, placeholder: t('panelNamePlaceholder'), spellCheck: false, onChange: (event) => { setName(event.target.value) }, onKeyDown: onEnter })),
        h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, t('panelAddHint')),
        problems && h('div', { className: 'dat-alert', role: 'alert' }, Icon.alert(), h('div', null, problems.join('；'))))
    }

    /** Link-Apifox dialog: pick one reachable Apifox project for the current project root. */
    function ApifoxConnectModal({ t, sessionId, disabled, onClose, onPick }) {
      const [list, setList] = useState()
      useEffect(() => {
        let alive = true
        panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action: 'listApifoxProjects', sessionId }) })
          .then((response) => { if (alive) setList(Array.isArray(response?.apifoxProjects) ? response.apifoxProjects : []) })
          .catch(() => { if (alive) setList([]) })
        return () => { alive = false }
      }, [sessionId])
      return h(Modal, { title: t('apifoxPick'), closeLabel: t('close'), onClose },
        !Array.isArray(list) && h('div', { className: 'dat-skel', style: { width: '70%' } }),
        Array.isArray(list) && list.length === 0 && h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, t('apifoxEmpty')),
        Array.isArray(list) && list.map((project) => h('button', { key: project.id, type: 'button', className: 'dat-menu-row', disabled, onClick: () => { onPick(project.id) } },
          h('span', { className: 'dat-grow dat-ellipsis' }, project.name),
          h('span', { className: 'dat-muted dat-code' }, `#${project.id}`))))
    }

    // ---------- Scenario detail: steps / data / reports / CI / settings ----------

    /** The summary step list is flattened; recover nesting depth from the per-step children counts. */
    /** Short muted description under a container step name ("loop × 3", "if a == b", "group"). */
    const describeContainer = (step, t) => {
      const kind = step.kind ?? 'http'
      if (kind === 'loop') return step.count !== undefined ? t('stepLoopCount', { count: step.count }) : t('stepLoopForever')
      if (kind === 'forEach') return step.list ? t('stepForEachList', { list: step.list }) : ''
      if (kind === 'if') return step.condition ? t('stepIfCondition', { cond: `${step.condition.left ?? ''} ${step.condition.op ?? ''} ${step.condition.right ?? ''}`.trim() }) : ''
      if (kind === 'group') return t('stepGroup')
      return ''
    }

    function stepsWithDepth(steps) {
      const rows = []
      const stack = []
      for (const step of steps) {
        const depth = stack.length
        if (stack.length > 0) {
          stack[stack.length - 1] -= 1
          while (stack.length > 0 && stack[stack.length - 1] === 0) stack.pop()
        }
        if ((step.children ?? 0) > 0) stack.push(step.children)
        rows.push({ step, depth })
      }
      return rows
    }

    function StepsList({ steps, baseUrl, t }) {
      // Numbering follows the flattened order (the same order the run report uses), independent of block grouping.
      const rows = useMemo(() => stepsWithDepth(steps).map((row, index) => ({ ...row, index })), [steps])
      // Group rows into visual "blocks": a container row owns the nested rows that follow it.
      // The container is pushed to `out` once when it opens; closing only detaches it (never pushes again).
      const blocks = useMemo(() => {
        const out = []
        let open = null
        for (const row of rows) {
          const isContainer = (row.step.children ?? 0) > 0
          if (open && row.depth <= open.depth) open = null
          if (isContainer) { open = { ...row, nested: [] }; out.push(open); continue }
          if (open) open.nested.push(row)
          else out.push({ ...row, nested: [] })
        }
        return out
      }, [rows])
      // The auxiliary rows Apifox renders inside a loop/group: error handling and the break condition.
      // They are not steps and take no number; they mirror the official client's visual nodes.
      const helperRows = (step) => {
        const kind = step.kind ?? 'http'
        const rows = []
        const onError = step.onError
        if (onError && onError !== 'end') {
          const label = { continue: 'stepOnErrorContinue', break: 'stepOnErrorBreak', ignore: 'stepOnErrorIgnore' }[onError]
          if (label) rows.push({ tone: 'err', icon: Icon.alert(), label: t(label) })
        }
        if (kind === 'loop' && step.breakWhen) {
          const cond = `${step.breakWhen.left ?? ''} ${step.breakWhen.op ?? ''} ${step.breakWhen.right ?? ''}`.trim()
          rows.push({ tone: 'muted', icon: Icon.close(), label: t('stepBreakWhen', { cond }) })
        }
        return rows
      }
      // Apifox-style rows. Container rows are collapsible grey bars: coloured glyph + bold name + muted
      // description on the left, child count + chevron on the right. Plain steps show a solid method badge.
      const renderRow = ({ step, depth, index }, nested = false) => {
        const kind = step.kind ?? 'http'
        const isHttp = kind === 'http'
        const asserts = step.asserts ?? 0
        const extracts = step.extracts ?? 0
        return h('li', { key: `${index}-${step.name ?? ''}`, className: `dat-step-row${isHttp ? '' : ' dat-step-ctrl'}${nested ? ' dat-step-nested' : ''}` },
          h('span', { className: 'dat-idx' }, String(index + 1)),
          isHttp ? MethodBadge({ method: step.method }) : KindBadge({ kind, t }),
          h('div', { className: 'dat-step-main' },
            h('div', { className: 'dat-step-name' }, step.name ?? step.operation ?? '–'),
            h('div', { className: 'dat-muted dat-mono dat-ellipsis', title: isHttp ? `${baseUrl}${step.path ?? ''}` : undefined }, isHttp ? `${baseUrl}${step.path ?? ''}` : describeContainer(step, t))),
          isHttp && h('div', { className: 'dat-step-meta' },
            asserts > 0 && h('span', { className: 'dat-pill' }, t('stepAsserts', { count: asserts })),
            extracts > 0 && h('span', { className: 'dat-pill dat-pill-ok' }, t('stepExtracts', { count: extracts }))))
      }
      const renderBlock = (block) => {
        if (block.nested.length === 0) return renderRow(block)
        return h(ContainerBlock, { key: `${block.index}-${block.step.name ?? ''}`, block, t,
          helpers: helperRows(block.step),
          children: block.nested.map((row) => renderRow(row, true)) })
      }
      return h('div', { className: 'dat-steps-card' }, h('ol', { className: 'dat-flow' }, blocks.map(renderBlock)))
    }

    /** A collapsible container (loop / if / group) in the Apifox style; expanded by default. */
    function ContainerBlock({ block, helpers, children, t }) {
      const [open, setOpen] = useState(true)
      const step = block.step
      const kind = step.kind ?? 'http'
      const icon = KIND_ICON[kind] ?? KIND_ICON.script
      const count = (step.children ?? 0)
      return h('li', { className: `dat-block dat-block-${kind}${open ? '' : ' dat-block-collapsed'}` },
        h('button', { type: 'button', className: 'dat-block-head', 'aria-expanded': open, onClick: () => { setOpen((value) => !value) } },
          h('span', { className: 'dat-idx' }, String(block.index + 1)),
          h('span', { className: 'dat-block-icon' }, icon()),
          h('span', { className: 'dat-step-main' },
            h('span', { className: 'dat-step-name' }, step.name ?? '–'),
            h('span', { className: 'dat-muted dat-block-desc' }, describeContainer(step, t))),
          h('span', { className: 'dat-muted dat-block-count' }, t('stepChildren', { count })),
          h('span', { className: 'dat-chevron dat-block-chevron' }, Icon.chevronDown())),
        open && h('ol', { className: 'dat-block-body' },
          helpers.map((row, i) => h('li', { key: `helper-${i}`, className: `dat-step-row dat-step-helper dat-step-helper-${row.tone}` },
            h('span', { className: 'dat-helper-icon' }, row.icon),
            h('div', { className: 'dat-step-main' }, h('div', { className: 'dat-step-name' }, row.label)))),
          children))
    }

    /** 测试数据 pane: bind a local data file or a cloud dataset id, saved through scenarioSettings. */
    function DataPane({ scenario, files, sessionId, root, t, onSaved }) {
      const summary = scenario.summary ?? {}
      const [dataFile, setDataFile] = useState(summary.dataFile ?? '')
      const [dataId, setDataId] = useState(summary.dataId ?? '')
      const [pending, setPending] = useState(false)
      const [problems, setProblems] = useState()
      const save = useCallback(async () => {
        setPending(true)
        setProblems(undefined)
        try {
          const response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({
            action: 'scenarioSettings', sessionId, ...(root ? { root } : {}), path: scenario.path,
            settings: { dataId: dataId.trim() || null, dataFile: dataFile || null },
          }) })
          if (!response?.ok) setProblems((response?.problems ?? [t('transport')]).map(String))
          else onSaved(t('dataSaved'))
        } catch (error) {
          setProblems([`${t('transport')}（${error?.message ?? error}）`])
        } finally {
          setPending(false)
        }
      }, [dataFile, dataId, onSaved, root, scenario.path, sessionId, t])
      const list = Array.isArray(files) ? files : []
      return h('div', { className: 'dat-root', style: { gap: '10px' } },
        h('div', { className: 'dat-field' },
          h('span', { className: 'dat-label' }, t('dataBind')),
          list.length === 0 && h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, t('dataPaneEmpty')),
          h('div', { className: 'dat-table' },
            h('div', { className: 'dat-tr dat-tr-click', role: 'button', tabIndex: 0, onClick: () => { setDataFile('') } },
              h('span', { className: 'dat-row' }, h('span', { className: `dat-radio ${dataFile === '' ? 'dat-radio-on' : ''}` }), t('dataUnbind')),
              h('span', null), h('span', null)),
            list.map((file, index) => h('div', { key: `${file.name ?? file.file ?? index}`, className: 'dat-tr dat-tr-click', role: 'button', tabIndex: 0, onClick: () => { setDataFile(file.name) } },
              h('span', { className: 'dat-row dat-ellipsis' }, h('span', { className: `dat-radio ${dataFile === file.name ? 'dat-radio-on' : ''}` }), h('span', { className: 'dat-mono dat-ellipsis', title: file.file }, file.name ?? file.file)),
              h('span', { className: 'dat-muted' }, file.rows !== undefined ? String(file.rows) : '–'),
              h('span', { className: 'dat-muted dat-code' }, fmtBytes(file.bytes)))))),
        h('div', { className: 'dat-field' },
          h('label', { className: 'dat-label' }, t('dataIdLabel')),
          h('input', { className: 'dat-input', style: { width: '100%' }, value: dataId, placeholder: t('dataIdPlaceholder'), spellCheck: false, onChange: (event) => { setDataId(event.target.value) } })),
        h('div', { className: 'dat-muted', style: { fontSize: '12px' } },
          `${t('dataCurrent')}：${dataFile ? `${t('dataBoundFile')} ${dataFile}` : t('dataBoundNone')}；${dataId.trim() ? `#${dataId.trim()}` : t('dataIdNone')}`),
        problems && h('div', { className: 'dat-alert', role: 'alert' }, Icon.alert(), h('div', null, problems.join('；'))),
        h('div', null, h(Button, { primary: true, icon: pending ? Icon.spinner() : Icon.check(), disabled: pending, onClick: () => { void save() } }, t('dataSave'))))
    }

    /** CI/CD pane: runnable CLI command plus three switchable pipeline snippets. */
    function CIPane({ scenario, project, sessionId, root, t }) {
      const summary = scenario.summary ?? {}
      const scenarioId = summary.apifox?.scenarioId
      const projectId = project?.apifox?.projectId
      const envName = summary.env ?? 'test'
      const [envId, setEnvId] = useState('')
      const [target, setTarget] = useState('github')
      useEffect(() => {
        let alive = true
        panelFetch(`/dsh-api-test/resources?type=environments&sessionId=${encodeURIComponent(sessionId)}${root ? `&root=${encodeURIComponent(root)}` : ''}`)
          .then((response) => {
            if (!alive) return
            const items = Array.isArray(response?.items) ? response.items : []
            const hit = items.find((item) => item.name === envName || item.raw?.name === envName)
            setEnvId(hit ? String(hit.id ?? hit.raw?.id ?? '') : '')
          })
          .catch(() => { if (alive) setEnvId('') })
        return () => { alive = false }
      }, [envName, root, sessionId])
      const command = `apifox test-scenario run ${scenarioId ?? '<场景ID>'} --project ${projectId ?? '<项目ID>'} -e ${envId || '环境ID'} -r cli,html`
      const snippets = {
        github: [
          'name: API tests',
          'on:',
          '  push:',
          '    branches: [main]',
          'jobs:',
          '  api-test:',
          '    runs-on: ubuntu-latest',
          '    steps:',
          '      - uses: actions/checkout@v4',
          '      - uses: actions/setup-node@v4',
          '        with:',
          '          node-version: 22',
          '      - run: npm install -g apifox-cli',
          '      - name: Run scenario',
          `        run: ${command}`,
          '        env:',
          '          APIFOX_CLI_ACCESS_TOKEN: \${{ secrets.APIFOX_CLI_ACCESS_TOKEN }}',
        ].join('\n'),
        gitlab: [
          '# 在 CI/CD 设置里配置变量 APIFOX_CLI_ACCESS_TOKEN',
          'api-test:',
          '  stage: test',
          '  image: node:22',
          '  script:',
          '    - npm install -g apifox-cli',
          `    - ${command}`,
        ].join('\n'),
        jenkins: [
          'pipeline {',
          '  agent any',
          '  stages {',
          "    stage('API tests') {",
          '      steps {',
          "        withCredentials([string(credentialsId: 'apifox-cli-token', variable: 'APIFOX_CLI_ACCESS_TOKEN')]) {",
          `          sh '${command}'`,
          '        }',
          '      }',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      }
      const active = CI_TARGETS.find(([key]) => key === target) ?? CI_TARGETS[0]
      return h('div', { className: 'dat-root', style: { gap: '10px' } },
        !scenarioId && h('div', { className: 'dat-alert' }, Icon.alert(), h('div', null, t('ciNeedSync'))),
        h(CodeBlock, { title: t('ciCommand'), code: command, t }),
        h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, t('ciToken')),
        h('div', { className: 'dat-seg' }, CI_TARGETS.map(([key, label]) => h('button', { key, type: 'button', className: `dat-chip ${target === key ? 'dat-chip-on' : ''}`, onClick: () => { setTarget(key) } }, t(label)))),
        h(CodeBlock, { title: t(active[1]), code: snippets[active[0]], t }))
    }

    // ---------- Code editor with syntax highlighting (no dependencies) ----------

    /** Minimal JS/SQL tokenizer → tokens `[type, text]`; types map to CSS classes `tok-*`. */
    function tokenize(code, language) {
      const tokens = []
      const src = String(code ?? '')
      let i = 0
      const push = (type, text) => { if (text) tokens.push([type, text]) }
      if (language === 'txt') { push('v', src); return tokens }
      if (language === 'sql') {
        const re = /(--[^\n]*|'(?:[^'\\]|\\.)*'|\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|JOIN|LEFT|RIGHT|INNER|ON|AND|OR|NOT|NULL|IS|IN|LIKE|ORDER|BY|GROUP|LIMIT|AS|COUNT|DISTINCT|HAVING|UNION|EXISTS|BETWEEN)\b|\b\d+(?:\.\d+)?\b|[A-Za-z_][A-Za-z0-9_]*|\s+|.)/gi
        let m
        while ((m = re.exec(src))) {
          const s = m[0]
          if (/^--/.test(s)) push('c', s)
          else if (/^'/.test(s)) push('s', s)
          else if (/^\d/.test(s)) push('n', s)
          else if (/^[A-Za-z_]/.test(s)) push(/^(SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|JOIN|LEFT|RIGHT|INNER|ON|AND|OR|NOT|NULL|IS|IN|LIKE|ORDER|BY|GROUP|LIMIT|AS|COUNT|DISTINCT|HAVING|UNION|EXISTS|BETWEEN)$/i.test(s) ? 'k' : 'v', s)
          else push('p', s)
        }
        return tokens
      }
      while (i < src.length) {
        const ch = src[i]
        const rest = src.slice(i)
        let m
        if ((m = rest.match(/^\/\/[^\n]*|^\/\*[\s\S]*?\*\//))) { push('c', m[0]); i += m[0].length; continue }
        if ((m = rest.match(/^'(?:[^'\\\n]|\\.)*'|^"(?:[^"\\\n]|\\.)*"|^`(?:[^`\\]|\\.)*`/))) { push('s', m[0]); i += m[0].length; continue }
        if ((m = rest.match(/^\d+(?:\.\d+)?/))) { push('n', m[0]); i += m[0].length; continue }
        if ((m = rest.match(/^[A-Za-z_$][A-Za-z0-9_$]*/))) {
          const word = m[0]
          push(/^(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|throw|try|catch|finally|typeof|instanceof|in|of|true|false|null|undefined|async|await|class|extends|this|yield|delete|void)$/.test(word) ? 'k' : /^(pm|px|console|JSON|Math|Date|Object|Array|String|Number|Promise|Error|encodeURIComponent|decodeURIComponent|escape|atob|btoa)$/.test(word) ? 'g' : 'v', word)
          i += word.length; continue
        }
        if ((m = rest.match(/^\s+/))) { push('w', m[0]); i += m[0].length; continue }
        if ((m = rest.match(/^=>|^[+\-*/%=!<>&|^~?:.,;()[\]{}]+/))) { push('p', m[0]); i += m[0].length; continue }
        push('p', ch); i += 1
      }
      return tokens
    }

    /** Highlighted, editable code area: a transparent `<textarea>` over a tokenized `<pre>` (native input kept). */
    function CodeEditor({ value, language = 'js', placeholder, onChange, minHeight = 120, t }) {
      const tokens = useMemo(() => tokenize(value, language), [value, language])
      // The highlighted layer is in normal flow and therefore sizes the box (wrapped lines included);
      // the transparent textarea is absolutely positioned over it with identical padding and metrics.
      return h('div', { className: 'dat-code', style: { minHeight: `${minHeight}px` } },
        h('pre', { className: `dat-code-pre lang-${language}`, 'aria-hidden': true }, tokens.map(([type, text], index) => h('span', { key: index, className: `tok-${type}` }, text), '\n'),
        h('textarea', { className: 'dat-code-input', value: value ?? '', placeholder, spellCheck: false, 'aria-label': placeholder, onChange: (event) => { onChange(event.target.value) } })))
    }

    /** Read-only highlighted snippet (e.g. the generated login-check script). */
    function CodeView({ value, language = 'js', maxHeight = 160 }) {
      const tokens = useMemo(() => tokenize(value, language), [value, language])
      return h('pre', { className: `dat-code-pre dat-code-view lang-${language}`, style: { maxHeight: `${maxHeight}px` } }, tokens.map(([type, text], index) => h('span', { key: index, className: `tok-${type}` }, text)))
    }

    /** One read-only processor row: type badge, a one-line preview, and an expandable highlighted body. */
    function ProcessorRow({ item, t, open: controlledOpen, onToggle }) {
      const [uncontrolled, setUncontrolled] = useState(false)
      const open = controlledOpen ?? uncontrolled
      const toggle = onToggle ?? (() => { setUncontrolled((value) => !value) })
      const type = item.type ?? 'script'
      const preview = type === 'script' ? (item.code ?? '').split('\n').find((line) => line.trim() && !line.trim().startsWith('//')) ?? ''
        : type === 'commonScript' ? (item.scriptIds ?? []).join(', ')
          : type === 'wait' ? `${item.ms ?? ''} ms`
            : type === 'database' ? (item.sql ?? item.mongo?.operationType ?? item.redis?.operationType ?? '')
              : ''
      const body = () => {
        switch (type) {
          case 'script': return h(CodeView, { value: item.code ?? '', language: 'js', maxHeight: 320 })
          case 'commonScript': return h(CodeView, { value: (item.scriptIds ?? []).join('\n'), language: 'txt', maxHeight: 120 })
          case 'wait': return h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, t('procMsValue', { ms: item.ms ?? '–' }))
          case 'database': return h('div', { className: 'dat-root', style: { gap: '6px' } },
            h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, t('procConnValue', { id: item.connectionId ?? '–' })),
            (item.sql ?? item.mongo?.operationType ?? item.redis?.operationType) ? h(CodeView, { value: item.sql ?? JSON.stringify({ mongo: item.mongo, redis: item.redis }, null, 2), language: item.sql ? 'sql' : 'js', maxHeight: 200 }) : null,
            (item.extracts ?? []).length > 0 && h('div', { className: 'dat-row', style: { gap: '4px', flexWrap: 'wrap' } }, item.extracts.map((extract, index) => h('span', { key: index, className: 'dat-pill dat-pill-ok' }, `${extract.name || '–'} ← ${extract.path || extract.jsonPath || '–'}`))))
          default: return null
        }
      }
      return h('div', { className: `dat-proc dat-proc-ro ${open ? 'dat-proc-open' : ''}` },
        h('button', { type: 'button', className: 'dat-proc-head', 'aria-expanded': open, onClick: toggle },
          h('span', { className: 'dat-kind' }, t(`proc_${type}`)),
          h('span', { className: 'dat-muted dat-mono dat-ellipsis dat-grow', style: { fontSize: '12px', textAlign: 'start' } }, preview || '–'),
          h('span', { className: 'dat-chevron' }, Icon.chevronRight())),
        open && h('div', { className: 'dat-proc-body' }, body()))
    }

    /** Read-only processor list (view only; no add / reorder / remove). Empty lists show a hint. */
    function ProcessorList({ items, t, emptyLabel }) {
      const visible = items ?? []
      if (visible.length === 0) return h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, emptyLabel ?? t('procNone'))
      return h('div', { className: 'dat-root', style: { gap: '6px' } }, visible.map((item, index) => h(ProcessorRow, { key: index, item, t })))
    }

    /** 场景设置 pane: failure strategy, report detail, priority and tags are editable; pre/post are view-only. */
    function SettingsPane({ scenario, sessionId, root, t, onSaved, authConfigured }) {
      const summary = scenario.summary ?? {}
      const [options, setOptions] = useState(() => ({ onError: summary.options?.onError ?? 'end', saveReportDetail: summary.options?.saveReportDetail ?? 'all' }))
      const [priority, setPriority] = useState(() => (summary.priority ?? null) === null ? 'unset' : String(summary.priority))
      const [tagsText, setTagsText] = useState(() => (summary.tags ?? []).join(', '))
      const [pending, setPending] = useState(false)
      const [problems, setProblems] = useState()
      const save = useCallback(async () => {
        setPending(true)
        setProblems(undefined)
        try {
          // Only the four editable settings are sent; pre/post processors stay owned by the YAML / the agent.
          const response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({
            action: 'scenarioSettings', sessionId, ...(root ? { root } : {}), path: scenario.path,
            settings: {
              options: { ...options },
              priority: priority === 'unset' ? null : Number(priority),
              tags: tagsText.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean),
            },
          }) })
          if (!response?.ok) setProblems((response?.problems ?? [t('transport')]).map(String))
          else onSaved(t('setSaved'))
        } catch (error) {
          setProblems([`${t('transport')}（${error?.message ?? error}）`])
        } finally {
          setPending(false)
        }
      }, [onSaved, options, priority, root, scenario.path, sessionId, tagsText, t])
      const choiceRow = (label, choices, value, onPick) => h('div', { className: 'dat-field' },
        h('span', { className: 'dat-label' }, label),
        h('div', { className: 'dat-seg' }, choices.map(([key, labelKey]) => h('button', { key: String(key), type: 'button', className: `dat-chip ${value === String(key) ? 'dat-chip-on' : ''}`, onClick: () => { onPick(String(key)) } }, t(labelKey)))))
      return h('div', { className: 'dat-root', style: { gap: '12px' } },
        choiceRow(t('setError'), ON_ERROR_CHOICES, options.onError, (key) => { setOptions((previous) => ({ ...previous, onError: key })) }),
        choiceRow(t('setReportDetail'), REPORT_DETAIL_CHOICES, options.saveReportDetail, (key) => { setOptions((previous) => ({ ...previous, saveReportDetail: key })) }),
        choiceRow(t('setPriority'), PRIORITY_CHOICES, priority, setPriority),
        h('div', { className: 'dat-field' },
          h('label', { className: 'dat-label' }, t('setTags')),
          h('input', { className: 'dat-input', style: { width: '100%' }, value: tagsText, placeholder: t('setTagsPlaceholder'), spellCheck: false, onChange: (event) => { setTagsText(event.target.value) } })),
        h('div', { className: 'dat-field' },
          h('span', { className: 'dat-label' }, t('setPre')),
          authConfigured && h('div', { className: 'dat-muted', style: { fontSize: '12px', margin: '0 0 6px' } }, t('loginCheckNote')),
          h(ProcessorList, { items: summary.pre ?? [], t, emptyLabel: t('procNonePre') })),
        h('div', { className: 'dat-field' },
          h('span', { className: 'dat-label' }, t('setPost')),
          h(ProcessorList, { items: summary.post ?? [], t, emptyLabel: t('procNonePost') })),
        h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, t('procReadonlyHint')),
        problems && h('div', { className: 'dat-alert', role: 'alert' }, Icon.alert(), h('div', null, problems.join('；'))),
        h('div', null, h(Button, { primary: true, icon: pending ? Icon.spinner() : Icon.check(), disabled: pending, onClick: () => { void save() } }, t('setSave'))))
    }

    // ---------- Detail views ----------

    function ScenarioDetail({ scenario, dataFiles, project, sessionId, root, t, onBack, onSaved }) {
      const summary = scenario.summary ?? {}
      const [sub, setSub] = useState('steps')
      const [result, setResult] = useState()
      const [pending, setPending] = useState()
      const [view, setView] = useState('steps')
      const [history, setHistory] = useState()
      const loadHistory = useCallback(async () => {
        try {
          const response = await panelFetch(`/dsh-api-test/history?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(scenario.path)}${root ? `&root=${encodeURIComponent(root)}` : ''}&kind=scenario`)
          setHistory(Array.isArray(response?.history) ? response.history : [])
        } catch {
          setHistory([])
        }
      }, [root, scenario.path, sessionId])
      useEffect(() => { void loadHistory() }, [loadHistory])
      const act = useCallback(async (action) => {
        setPending(action)
        let response
        try {
          response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action, sessionId, path: scenario.path, ...(root ? { root } : {}) }) })
        } catch (error) {
          response = { ok: false, problems: [`${t('transport')}（${error?.message ?? error}）`] }
        }
        setResult(response)
        if (action === 'run') {
          if (response?.ok && response.stage === 'run') setView('results')
          await loadHistory()
        }
        setPending(undefined)
      }, [loadHistory, root, scenario.path, sessionId, t])
      const baseUrl = project?.envs?.[summary.env]?.baseUrl ?? ''
      const steps = summary.steps ?? []
      const synced = summary.apifox?.scenarioId
      const hasResults = Boolean(result?.ok && result.stage === 'run')
      const busy = pending !== undefined
      return h('div', { className: 'dat-root', style: { gap: '12px' } },
        h('div', { className: 'dat-row dat-detail-head', style: { gap: '6px' } },
          h(IconButton, { icon: Icon.chevronLeft(), label: t('back'), onClick: onBack }),
          h('div', { className: 'dat-grow' },
            h('div', { className: 'dat-row dat-detail-title' },
              h('div', { className: 'dat-title dat-ellipsis', style: { fontSize: '14px' } }, summary.title ?? scenario.path),
              h('div', { className: 'dat-row', style: { gap: '6px', marginLeft: 'auto' } },
                h(Button, { ghost: true, icon: Icon.sparkles(), disabled: busy || !(result?.failed > 0), onClick: () => { void act('analyze') } }, t(pending === 'analyze' ? 'working' : 'analyze')),
                h(Button, { icon: pending === 'sync' ? Icon.spinner() : Icon.sync(), disabled: busy || !scenario.ok, onClick: () => { void act('sync') } }, t(pending === 'sync' ? 'working' : 'sync')),
                h(Button, { primary: true, icon: pending === 'run' ? Icon.spinner() : Icon.play(), disabled: busy || !scenario.ok, onClick: () => { void act('run') } }, t(pending === 'run' ? 'working' : 'run')))),
            h('div', { className: 'dat-row dat-muted dat-ellipsis', style: { fontSize: '12px', gap: '8px' }, title: scenario.path },
              h('span', { className: 'dat-ellipsis' }, `${t('steps', { count: steps.length })} · ${t('cases', { count: (summary.cases ?? []).length })} · ${t('env', { env: summary.env ?? '-' })}`),
              synced ? h(Pill, { tone: 'ok' }, h('span', { className: 'dat-dot' }), `Apifox #${synced}`) : h(Pill, null, t('notSynced')),
              (summary.priority ?? null) !== null && h(Pill, null, t(`prio_${summary.priority}`)),
              (summary.tags ?? []).slice(0, 3).map((tag) => h(Pill, { key: tag }, tag))))),
        !scenario.ok && h('div', { className: 'dat-alert' }, Icon.alert(), h('div', null, `${t('panelProblems')}：${(scenario.problems ?? [])[0]}`)),
        result && result.ok === false && h('div', { className: 'dat-alert' }, Icon.alert(), h('div', null, (result.problems ?? []).map(String).slice(0, 3).join('；'))),
        result?.ok && result.stage === 'analyze-requested' && h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, t('status_analyze-requested')),
        result?.ok && result.stage === 'synced' && h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, t('status_synced', { scenarioId: result.scenarioId })),
        h('div', { className: 'dat-tabs dat-tabs-sm' }, SUBTABS.map(([key, label]) => h('button', { key, type: 'button', className: `dat-tab ${sub === key ? 'dat-tab-on' : ''}`, onClick: () => { setSub(key) } }, t(label)))),
        sub === 'steps' && h('div', { className: 'dat-root', style: { gap: '10px' } },
          hasResults && h('div', { className: 'dat-row' },
            h('div', { className: 'dat-seg' }, ['steps', 'results'].map((key) => h('button', { key, type: 'button', className: `dat-chip ${view === key ? 'dat-chip-on' : ''}`, onClick: () => { setView(key) } }, t(key === 'steps' ? 'viewSteps' : 'viewResults')))),
            h('span', { className: 'dat-grow' })),
          view === 'steps' || !hasResults ? h(StepsList, { steps, baseUrl, t }) : h(RunResults, { result, t }),
          h(HistoryView, { history, t })),
        sub === 'data' && h(DataPane, { scenario, files: dataFiles, sessionId, root, t, onSaved }),
        sub === 'reports' && h('div', { className: 'dat-root', style: { gap: '14px' } },
          h(HistoryView, { history, t, defaultOpen: true }),
          h(CloudReports, { t, sessionId, root, perPage: 6 })),
        sub === 'ci' && h(CIPane, { scenario, project, sessionId, root, t }),
        sub === 'settings' && h(SettingsPane, { scenario, sessionId, root, t, onSaved, authConfigured: Boolean(project?.auth?.loginPath) }))
    }

    function SuiteDetail({ suite, sessionId, root, t, onBack }) {
      const summary = suite.summary ?? {}
      const [result, setResult] = useState()
      const [pending, setPending] = useState()
      const [syncOk, setSyncOk] = useState(false)
      const [history, setHistory] = useState()
      const loadHistory = useCallback(async () => {
        try {
          const response = await panelFetch(`/dsh-api-test/history?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(suite.path)}${root ? `&root=${encodeURIComponent(root)}` : ''}&kind=suite`)
          setHistory(Array.isArray(response?.history) ? response.history : [])
        } catch {
          setHistory([])
        }
      }, [root, suite.path, sessionId])
      useEffect(() => { void loadHistory() }, [loadHistory])
      const act = useCallback(async (action) => {
        setPending(action)
        setSyncOk(false)
        let response
        try {
          response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action, sessionId, path: suite.path, ...(root ? { root } : {}) }) })
        } catch (error) {
          response = { ok: false, problems: [`${t('transport')}（${error?.message ?? error}）`] }
        }
        if (action === 'suiteRun') {
          if (response?.ok && (response.stage === 'run' || Array.isArray(response.steps))) setResult(response)
          else setResult(response?.ok ? undefined : response)
          await loadHistory()
        } else {
          setSyncOk(response?.ok === true)
          if (!response?.ok) setResult(response)
        }
        setPending(undefined)
      }, [loadHistory, root, suite.path, sessionId, t])
      const synced = summary.apifox?.suiteId
      const items = summary.items ?? []
      const dynamic = summary.dynamic ?? null
      const runOpts = summary.run ?? null
      return h('div', { className: 'dat-root', style: { gap: '12px' } },
        h('div', { className: 'dat-row dat-detail-head', style: { gap: '6px' } },
          h(IconButton, { icon: Icon.chevronLeft(), label: t('backSuite'), onClick: onBack }),
          h('div', { className: 'dat-grow' },
            h('div', { className: 'dat-row dat-detail-title' },
              h('div', { className: 'dat-title dat-ellipsis', style: { fontSize: '14px' } }, summary.title ?? suite.path),
              h('div', { className: 'dat-row', style: { gap: '6px', marginLeft: 'auto' } },
                h(Button, { icon: pending === 'suiteSync' ? Icon.spinner() : Icon.sync(), disabled: pending !== undefined || !suite.ok, onClick: () => { void act('suiteSync') } }, t(pending === 'suiteSync' ? 'working' : 'sync')),
                h(Button, { primary: true, icon: pending === 'suiteRun' ? Icon.spinner() : Icon.play(), disabled: pending !== undefined || !suite.ok, onClick: () => { void act('suiteRun') } }, t(pending === 'suiteRun' ? 'working' : 'run')))),
            h('div', { className: 'dat-row dat-muted dat-ellipsis', style: { fontSize: '12px', gap: '8px' }, title: suite.path },
              h('span', { className: 'dat-ellipsis' }, `${t('suiteItems', { count: items.length })} · ${t('env', { env: summary.env ?? '-' })}`),
              synced ? h(Pill, { tone: 'ok' }, h('span', { className: 'dat-dot' }), `Apifox #${synced}`) : h(Pill, null, t('notSynced')),
              dynamic && h(Pill, null, t('suiteDynamic')),
              (summary.priority ?? null) !== null && h(Pill, null, t(`prio_${summary.priority}`))))),
        !suite.ok && h('div', { className: 'dat-alert' }, Icon.alert(), h('div', null, `${t('panelProblems')}：${(suite.problems ?? [])[0]}`)),
        result && result.ok === false && h('div', { className: 'dat-alert' }, Icon.alert(), h('div', null, (result.problems ?? []).map(String).slice(0, 3).join('；'))),
        syncOk && h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, t('suiteSynced')),
        items.length > 0 && h('ul', { className: 'dat-steps' }, items.map((item, index) => h('li', { key: `${item.scenario ?? item.scenarioId ?? index}`, className: 'dat-step', style: { gridTemplateColumns: '22px minmax(0,1fr) auto' } },
          h('span', { className: 'dat-idx' }, String(index + 1)),
          h('span', { className: 'dat-mono dat-ellipsis', title: item.scenario ?? undefined }, item.scenario ?? `#${item.scenarioId ?? '?'}`),
          h('span', { className: 'dat-row', style: { gap: '6px', justifyContent: 'flex-end' } },
            item.scenario && item.scenarioId ? h('span', { className: 'dat-muted dat-mono' }, `#${item.scenarioId}`) : null,
            item.stopOnFail ? h(Pill, { tone: 'bad' }, t('suiteStopOnFail')) : null)))),
        items.length === 0 && dynamic && h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, t('suiteItemsEmpty')),
        dynamic && h('div', { className: 'dat-row', style: { gap: '6px', flexWrap: 'wrap' } },
          h('span', { className: 'dat-label' }, t('suiteDynamic')),
          (dynamic.priorities ?? []).map((value) => h(Pill, { key: `p${value}` }, t(`prio_${value}`))),
          (dynamic.tags ?? []).map((tag) => h(Pill, { key: tag }, tag))),
        runOpts && h('div', { className: 'dat-row', style: { gap: '6px', flexWrap: 'wrap' } },
          h('span', { className: 'dat-label' }, t('suiteRunOpts')),
          runOpts.iterationCount !== undefined && h(Pill, null, t('suiteIter', { count: runOpts.iterationCount })),
          runOpts.iterationData ? h(Pill, null, t('suiteIterData', { value: runOpts.iterationData })) : null,
          runOpts.carryRuntimeVariables ? h(Pill, null, t('suiteCarry')) : null,
          runOpts.uploadReport ? h(Pill, null, t('suiteUpload')) : null),
        result?.ok && Array.isArray(result.steps) && h(RunResults, { result, t }),
        h(HistoryView, { history, t }))
    }

    function CaseDetail({ item, sessionId, root, t, onBack }) {
      const summary = item.summary ?? {}
      const [result, setResult] = useState()
      const [pending, setPending] = useState()
      const [syncOk, setSyncOk] = useState(false)
      const [history, setHistory] = useState()
      const loadHistory = useCallback(async () => {
        try {
          const response = await panelFetch(`/dsh-api-test/history?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(item.path)}${root ? `&root=${encodeURIComponent(root)}` : ''}&kind=case`)
          setHistory(Array.isArray(response?.history) ? response.history : [])
        } catch {
          setHistory([])
        }
      }, [item.path, root, sessionId])
      useEffect(() => { void loadHistory() }, [loadHistory])
      const act = useCallback(async (action) => {
        setPending(action)
        setSyncOk(false)
        let response
        try {
          response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action, sessionId, path: item.path, ...(root ? { root } : {}) }) })
        } catch (error) {
          response = { ok: false, problems: [`${t('transport')}（${error?.message ?? error}）`] }
        }
        if (action === 'caseRun') {
          if (response?.ok && (response.stage === 'run' || Array.isArray(response.steps))) setResult(response)
          else setResult(response?.ok ? undefined : response)
          await loadHistory()
        } else {
          setSyncOk(response?.ok === true)
          if (!response?.ok) setResult(response)
        }
        setPending(undefined)
      }, [item.path, loadHistory, root, sessionId, t])
      const synced = summary.apifox?.caseId
      const assertions = summary.assertions ?? {}
      const assertTotal = (assertions.schema ?? 0) + (assertions.inferred ?? 0) + (assertions.manual ?? 0)
      return h('div', { className: 'dat-root', style: { gap: '12px' } },
        h('div', { className: 'dat-row dat-detail-head', style: { gap: '6px' } },
          h(IconButton, { icon: Icon.chevronLeft(), label: t('backCase'), onClick: onBack }),
          h('div', { className: 'dat-grow' },
            h('div', { className: 'dat-row dat-detail-title' },
              h('div', { className: 'dat-title dat-ellipsis', style: { fontSize: '14px' } }, summary.title ?? item.path),
              h('div', { className: 'dat-row', style: { gap: '6px', marginLeft: 'auto' } },
                h(Button, { icon: pending === 'caseSync' ? Icon.spinner() : Icon.sync(), disabled: pending !== undefined || !item.ok, onClick: () => { void act('caseSync') } }, t(pending === 'caseSync' ? 'working' : 'sync')),
                h(Button, { primary: true, icon: pending === 'caseRun' ? Icon.spinner() : Icon.play(), disabled: pending !== undefined || !item.ok, onClick: () => { void act('caseRun') } }, t(pending === 'caseRun' ? 'working' : 'run')))),
            h('div', { className: 'dat-row dat-muted dat-ellipsis', style: { fontSize: '12px', gap: '8px' }, title: item.path },
              MethodBadge({ method: summary.method }),
              h('span', { className: 'dat-mono dat-ellipsis' }, summary.path ?? ''),
              synced ? h(Pill, { tone: 'ok' }, h('span', { className: 'dat-dot' }), `Apifox #${synced}`) : h(Pill, null, t('notSynced'))))),
        !item.ok && h('div', { className: 'dat-alert' }, Icon.alert(), h('div', null, `${t('panelProblems')}：${(item.problems ?? [])[0]}`)),
        result && result.ok === false && h('div', { className: 'dat-alert' }, Icon.alert(), h('div', null, (result.problems ?? []).map(String).slice(0, 3).join('；'))),
        syncOk && h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, t('caseSynced')),
        h('div', { className: 'dat-table' },
          h('div', { className: 'dat-tr dat-tr-4' },
            h('span', { className: 'dat-row dat-ellipsis' }, MethodBadge({ method: summary.method }), h('span', { className: 'dat-mono dat-ellipsis' }, summary.path ?? '')),
            summary.operation ? h('span', { className: 'dat-muted dat-mono dat-ellipsis' }, summary.operation) : h('span', null),
            h('span', { className: 'dat-muted' }, summary.category ?? ''),
            h('span', { className: 'dat-muted' }, `${t('caseAssertions')} ${assertTotal}`)),
          h('div', { className: 'dat-tr dat-tr-4' },
            h('span', { className: 'dat-row', style: { gap: '6px', flexWrap: 'wrap' } },
              (assertions.schema ?? 0) > 0 ? h(Pill, null, t('assert_schema', { count: assertions.schema })) : null,
              (assertions.inferred ?? 0) > 0 ? h(Pill, null, t('assert_inferred', { count: assertions.inferred })) : null,
              (assertions.manual ?? 0) > 0 ? h(Pill, null, t('assert_manual', { count: assertions.manual })) : null),
            h('span', null),
            h('span', { className: 'dat-muted' }, t('env', { env: summary.env ?? '-' })),
            h('span', null))),
        result?.ok && Array.isArray(result.steps) && h(RunResults, { result, t }),
        h(HistoryView, { history, t }))
    }

    // ---------- Workbench tabs: data / report / resource ----------

    function DataTab({ files, t }) {
      const list = Array.isArray(files) ? files : []
      return h('div', { className: 'dat-root', style: { gap: '8px' } },
        h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, t('dataTabHint')),
        list.length === 0
          ? h('div', { className: 'dat-empty' }, Icon.file(), h('div', null, t('dataTabEmpty')))
          : h('div', { className: 'dat-table' },
              h('div', { className: 'dat-tr dat-tr-head' }, h('span', null, t('dataTabName')), h('span', null, t('dataTabRows')), h('span', null, t('dataTabSize'))),
              list.map((file, index) => h('div', { key: `${file.name ?? file.file ?? index}`, className: 'dat-tr' },
                h('span', { className: 'dat-mono dat-ellipsis', title: file.file ?? file.name }, file.name ?? file.file),
                h('span', { className: 'dat-muted' }, file.rows !== undefined ? String(file.rows) : '–'),
                h('span', { className: 'dat-muted dat-code' }, fmtBytes(file.bytes))))))
    }

    function ResourceTab({ t, sessionId, root }) {
      const [type, setType] = useState('environments')
      const [items, setItems] = useState()
      const [open, setOpen] = useState(() => new Set())
      const [format, setFormat] = useState('openapi')
      const [pending, setPending] = useState(false)
      const [notice, setNotice] = useState()
      const query = `sessionId=${encodeURIComponent(sessionId)}${root ? `&root=${encodeURIComponent(root)}` : ''}`
      useEffect(() => {
        let alive = true
        setItems(undefined)
        panelFetch(`/dsh-api-test/resources?type=${type}&${query}`)
          .then((response) => { if (alive) setItems(Array.isArray(response?.items) ? response.items : []) })
          .catch(() => { if (alive) setItems([]) })
        return () => { alive = false }
      }, [query, type])
      const toggle = (key) => setOpen((previous) => {
        const next = new Set(previous)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
      const runExport = useCallback(async () => {
        setPending(true)
        setNotice(undefined)
        try {
          const response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action: 'exportProject', sessionId, ...(root ? { root } : {}), format }) })
          setNotice(response?.ok ? { file: response.file } : { problems: (response?.problems ?? [t('unavailable')]).map(String) })
        } catch (error) {
          setNotice({ problems: [`${t('transport')}（${error?.message ?? error}）`] })
        } finally {
          setPending(false)
        }
      }, [format, root, sessionId, t])
      return h('div', { className: 'dat-root', style: { gap: '10px' } },
        h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, t('resNote')),
        h('div', { className: 'dat-row' },
          h('label', { className: 'dat-label' }, t('resExport')),
          h('select', { className: 'dat-input', value: format, 'aria-label': t('resExport'), onChange: (event) => { setFormat(event.target.value) } },
            EXPORT_FORMATS.map((item) => h('option', { key: item, value: item }, item))),
          h(Button, { icon: pending ? Icon.spinner() : Icon.download(), disabled: pending, onClick: () => { void runExport() } }, t('resExportBtn'))),
        notice && (notice.file
          ? h('div', { className: 'dat-muted', role: 'status', style: { fontSize: '12.5px' } }, t('resExported', { file: notice.file }))
          : h('div', { className: 'dat-alert', role: 'alert' }, Icon.alert(), h('div', null, notice.problems.join('；')))),
        h('div', { className: 'dat-chipwrap' }, RESOURCE_TYPES.map((item) => h('button', { key: item, type: 'button', className: `dat-chip ${type === item ? 'dat-chip-on' : ''}`, onClick: () => { setType(item) } }, t(`res_${item}`)))),
        !Array.isArray(items) && h('div', { className: 'dat-skel', style: { width: '65%' } }),
        Array.isArray(items) && items.length === 0 && h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, t('resEmpty')),
        Array.isArray(items) && h('div', { className: 'dat-root', style: { gap: '2px' } }, items.map((item, index) => {
          const key = String(item.id ?? index)
          const expanded = open.has(key)
          return h('div', { key, className: 'dat-root', style: { gap: '0px' } },
            h('div', { className: `dat-res-row ${expanded ? 'dat-res-row-open' : ''}`, role: 'button', tabIndex: 0, onClick: () => { toggle(key) }, onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(key) } } },
              h('span', { className: 'dat-grow dat-ellipsis' }, item.name ?? '–'),
              h('span', { className: 'dat-muted dat-mono' }, `#${item.id ?? '?'}`),
              h('span', { className: 'dat-chevron' }, Icon.chevronRight())),
            expanded && h('div', { className: 'dat-raw' }, previewRaw(item.raw)))
        })))
    }

    // ---------- Workbench tab: browser E2E (Playwright) ----------

    function E2ETab({ t, sessionId, root, openDemo }) {
      const [files, setFiles] = useState()
      const [guides, setGuides] = useState({})
      const [expanded, setExpanded] = useState({})
      const [selected, setSelected] = useState()
      const [source, setSource] = useState()
      const [results, setResults] = useState()
      const [running, setRunning] = useState(false)
      const [notice, setNotice] = useState()
      const [elapsed, setElapsed] = useState(0)
      const activeRun = useRef(null)
      useEffect(() => {
        setRunning(false)
        setNotice(undefined)
        setResults(undefined)
        return () => {
          activeRun.current?.abort()
          activeRun.current = null
        }
      }, [root, sessionId])
      useEffect(() => {
        if (!running) return
        const started = Date.now()
        const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
        return () => clearInterval(timer)
      }, [running])
      const [headed, setHeaded] = useState(() => {
        try { return localStorage.getItem('dsh-api-test.e2e.headed') === '1' } catch { return false }
      })
      const rootQuery = root ? `&root=${encodeURIComponent(root)}` : ''
      const attachmentUrl = (attachmentPath) => `/dsh-api-test/attachment?sessionId=${encodeURIComponent(sessionId)}${rootQuery}&path=${encodeURIComponent(attachmentPath)}`
      const toggleHeaded = useCallback(() => {
        setHeaded((previous) => {
          const next = !previous
          try { localStorage.setItem('dsh-api-test.e2e.headed', next ? '1' : '0') } catch { /* storage unavailable */ }
          return next
        })
      }, [])

      const loadFiles = useCallback(async () => {
        try {
          const response = await panelFetch(`/dsh-api-test/e2e?sessionId=${encodeURIComponent(sessionId)}${rootQuery}`)
          setFiles(Array.isArray(response?.files) ? response.files : [])
          setGuides(response?.guides ?? {})
        } catch {
          setFiles([])
          setGuides({})
        }
      }, [rootQuery, sessionId])
      useEffect(() => { void loadFiles() }, [loadFiles])

      const openFile = useCallback(async (path) => {
        setNotice(undefined)
        try {
          const response = await panelFetch(`/dsh-api-test/e2e/file?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(path)}${rootQuery}`)
          if (response?.ok) {
            setSelected(path)
            setSource(response.source)
            setResults(undefined)
          } else {
            setNotice({ problems: response?.problems ?? [t('transport')] })
          }
        } catch (error) {
          setNotice({ problems: [String(error?.message ?? error)] })
        }
      }, [rootQuery, sessionId, t])

      const closeEditor = useCallback(() => {
        setSelected(undefined)
        setSource(undefined)
      }, [])

      const copyCode = useCallback(async () => {
        const ok = await copyText(source ?? '')
        setNotice(ok ? { notes: [t('ciCopied')] } : { problems: [t('copyFail')] })
      }, [source, t])

      const run = useCallback(async (path) => {
        if (activeRun.current) return
        const controller = new AbortController()
        activeRun.current = controller
        let deadline
        setRunning(true)
        setElapsed(0)
        setResults(undefined)
        setNotice({ running: true })
        try {
          const response = await Promise.race([
            panelFetch('/dsh-api-test/action', { method: 'POST', signal: controller.signal, body: JSON.stringify({ action: 'e2eRun', sessionId, ...(root ? { root } : {}), ...(path ? { path } : {}), headed }) }),
            new Promise((_, reject) => { deadline = setTimeout(() => { reject(new Error(t('e2eRequestTimeout'))); controller.abort() }, 320_000) }),
          ])
          if (activeRun.current !== controller) return
          if (response?.ok) {
            setResults(response)
            const summary = t('e2eDone', { passed: response.stats?.expected ?? 0, failed: response.stats?.unexpected ?? 0, skipped: response.stats?.skipped ?? 0 })
            setNotice((response.stats?.unexpected ?? 0) > 0 || response.runErrors?.length ? { problems: [summary, ...((response.stats?.unexpected ?? 0) > 0 && (response.stats?.skipped ?? 0) > 0 ? [t('e2eStopped')] : []), ...(response.runErrors ?? [])] } : { notes: [summary] })
            if ((response.tests ?? []).length === 0) {
              const diag = response.diag ? `（诊断：stdout=${response.diag.stdoutHead ?? ''} | stderr=${response.diag.stderrTail ?? ''}）` : ''
              setNotice({ problems: ['运行完成但未发现用例' + diag] })
            }
          } else {
            setNotice({ problems: response?.problems ?? [t('transport')] })
          }
        } catch (error) {
          if (activeRun.current === controller) setNotice({ problems: [String(error?.message ?? error)] })
        } finally {
          clearTimeout(deadline)
          if (activeRun.current === controller) {
            activeRun.current = null
            setRunning(false)
          }
        }
      }, [headed, root, sessionId, t])

      // 每个测试文件渲染成一张人话卡片：标题/说明/重复运行/前提来自 spec 里的 @guide 注释，
      // 运行后用结果里的 file 字段把通过/失败映射回对应卡片与用例行。
      const e2eFileCards = Array.isArray(files) ? files.map((file) => {
        const guide = guides?.[file] ?? null
        const base = file.split('/').pop()
        const entries = (results?.tests ?? []).filter((entry) => (entry.file ?? '') === base)
        const evaluated = entries.filter((entry) => entry.status !== 'skipped')
        const passed = evaluated.filter((entry) => entry.ok).length
        const skipped = entries.length - evaluated.length
        const caseStatus = (caseTitle) => {
          const entry = entries.find((candidate) => candidate.title === caseTitle || candidate.title.endsWith(` › ${caseTitle}`))
          if (!entry) return null
          if (entry.status === 'skipped') return h('span', { className: 'dat-muted', style: { flex: 'none' } }, t('e2eSkipped'))
          return entry.ok
            ? h('span', { className: 'dat-tag', style: { color: 'var(--dat-ok)', flex: 'none' } }, Icon.check())
            : h('span', { className: 'dat-tag', style: { color: 'var(--dat-bad)', flex: 'none' } }, Icon.close())
        }
        const open = expanded[file] !== false
        const toggle = () => setExpanded((previous) => ({ ...previous, [file]: !(previous[file] !== false) }))
        const cases = Array.isArray(guide?.cases) ? guide.cases : []
        const codeLines = selected === file ? highlightJsLines(source ?? '') : null
        const codeBox = selected === file && h('div', { className: 'dat-codebox' },
          h('div', { className: 'dat-codebar' },
            h('span', { className: 'dat-iconbtn', role: 'button', tabIndex: 0, 'aria-label': t('ciCopy'), title: t('ciCopy'), onClick: (event) => { event.stopPropagation(); void copyCode() }, onKeyDown: (event) => { if (event.key === 'Enter') { event.stopPropagation(); void copyCode() } } }, Icon.copy()),
            h('span', { className: 'dat-iconbtn', role: 'button', tabIndex: 0, 'aria-label': t('close'), title: t('close'), onClick: (event) => { event.stopPropagation(); closeEditor() }, onKeyDown: (event) => { if (event.key === 'Enter') { event.stopPropagation(); closeEditor() } } }, Icon.close())),
          h('div', { className: 'dat-codewrap' }, codeLines.map((line, index) => h('div', { key: index, className: 'dat-codeline' },
            h('span', { className: 'dat-codegut' }, String(index + 1)),
            h('span', { className: 'dat-codetext' }, line.length > 0 ? line : ' ')))))
        const metaRow = (label, text) => h('div', { className: 'dat-row', style: { gap: '6px', alignItems: 'flex-start', fontSize: '12px' } },
          h('span', { className: 'dat-kind', style: { flex: 'none', marginTop: 1 } }, label),
          h('span', { className: 'dat-muted', style: { fontSize: '12px', minWidth: 0 } }, text))
        return h('div', { key: file, style: { border: '0.5px solid var(--dsw-alias-border-l1)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 } },
          h('div', { className: 'dat-row', role: 'button', tabIndex: 0, style: { cursor: 'pointer' }, onClick: toggle, onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle() } } },
            open ? Icon.chevronDown() : Icon.chevronRight(),
            h('span', { className: 'dat-title', style: { fontSize: '13px', flex: 'none' } }, guide?.title ?? base),
            h('span', { className: 'dat-grow dat-ellipsis dat-muted dat-mono', style: { fontSize: '11px' } }, file),
            evaluated.length > 0 && h('span', { className: `dat-pill ${passed === evaluated.length ? 'dat-pill-ok' : 'dat-pill-bad'}` }, t('e2ePassRatio', { pass: passed, total: evaluated.length })),
            skipped > 0 && h('span', { className: 'dat-pill' }, `${skipped} ${t('e2eSkipped')}`),
            cases.length > 0 && h('span', { className: 'dat-pill' }, t('e2eCases', { count: cases.length })),
            h('span', { className: 'dat-iconbtn', role: 'button', tabIndex: 0, 'aria-label': t('e2eCode'), title: t('e2eCode'), 'aria-pressed': selected === file ? true : undefined, onClick: (event) => { event.stopPropagation(); if (selected === file) closeEditor(); else void openFile(file) }, onKeyDown: (event) => { if (event.key === 'Enter') { event.stopPropagation(); if (selected === file) closeEditor(); else void openFile(file) } } }, Icon.file()),
            h(Button, { icon: running ? Icon.spinner() : Icon.play(), disabled: running, onClick: (event) => { event.stopPropagation(); void run(file) } }, t('e2eRun'))),
          open && h('div', { className: 'dat-root', style: { gap: '6px', paddingBottom: 2 } },
            guide?.desc && h('div', { className: 'dat-muted', style: { fontSize: '12.5px' } }, guide.desc),
            guide?.repeat && metaRow(t('e2eRepeat'), guide.repeat),
            guide?.prereq && metaRow(t('e2ePrereq'), guide.prereq),
            !guide?.desc && !guide?.repeat && !guide?.prereq && cases.length === 0 && h('div', { className: 'dat-row dat-muted', style: { gap: '6px', fontSize: '12px' } }, Icon.sparkles(), h('span', null, t('e2eGuideMissing'))),
            cases.length > 0 && h('ol', { className: 'dat-steps' }, cases.map((entry, index) => h('li', { key: `${index}-${entry.title}`, className: 'dat-step', style: { gridTemplateColumns: '22px minmax(0,1fr) auto', gridAutoRows: 'min-content', rowGap: 2 } },
              h('span', { className: 'dat-idx' }, String(index + 1)),
              h('div', { style: { minWidth: 0 } },
                h('div', { style: { fontSize: '12.5px', fontWeight: 500 } }, entry.title),
                entry.desc && h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, entry.desc)),
              caseStatus(entry.title)))),
            codeBox))
      }) : null
      const statsText = results ? `${results.stats.expected} ${t('e2ePassed')} · ${results.stats.unexpected} ${t('e2eFailed')}${results.stats.skipped > 0 ? ` · ${results.stats.skipped} ${t('e2eSkipped')}` : ''}` : ''
      const e2eTestRow = (entry, index) => h('div', { key: `${index}-${entry.title}`, className: 'dat-root', style: { gap: '2px' } },
        h('div', { className: 'dat-res-row', style: { cursor: 'default' } },
          h('span', { className: 'dat-tag', style: { color: entry.status === 'skipped' ? 'var(--dsw-alias-label-secondary)' : entry.ok ? 'var(--dat-ok)' : 'var(--dat-bad)' } }, h('span', { className: 'dat-dot' }), entry.status === 'skipped' ? t('e2eSkipped') : entry.ok ? t('e2ePassed') : t('e2eFailed')),
          h('span', { className: 'dat-grow dat-ellipsis' }, entry.title),
          h('span', { className: 'dat-muted dat-code' }, `${entry.duration} ms`)),
        entry.error && h('div', { className: 'dat-raw' }, entry.error),
        (entry.attachments ?? []).filter((a) => String(a.contentType).startsWith('video/')).map((a) => h('video', { key: a.path, controls: true, src: attachmentUrl(a.path), style: { width: '100%', maxWidth: '560px', borderRadius: 'var(--dsw-radius-sm)', background: '#000' } })),
        (entry.attachments ?? []).filter((a) => String(a.contentType).startsWith('image/')).map((a) => h('img', { key: a.path, src: attachmentUrl(a.path), alt: a.name, style: { width: '100%', maxWidth: '560px', borderRadius: 'var(--dsw-radius-sm)', border: '0.5px solid var(--dsw-alias-border-l1)' } })))
      return h('div', { className: 'dat-root', style: { gap: '10px' } },
        h('div', { className: 'dat-row' },
          h('span', { className: 'dat-muted', style: { fontSize: '12px' } }, t('e2eDir', { dir: 'api-tests/e2e' })),
          h('span', { className: 'dat-grow' }),
          h(Button, { ghost: true, icon: Icon.external(), onClick: () => { openDemo?.('/orders') } }, t('openDemo')),
          h(Button, { ghost: true, icon: Icon.monitor(), onClick: toggleHeaded, 'aria-pressed': headed, className: headed ? 'dat-headed-on' : undefined }, t(headed ? 'headedOn' : 'headedOff')),
          h(Button, { ghost: true, icon: Icon.refresh(), onClick: () => { void loadFiles() } }, t('panelRefresh')),
          h(Button, { primary: true, icon: running ? Icon.spinner() : Icon.play(), disabled: running, onClick: () => { void run() } }, running ? t('working') : t('e2eRunAll'))),
        running && h('div', { className: 'dat-row dat-muted', role: 'status', style: { fontSize: '12.5px', gap: '8px' } },
          Icon.spinner(), headed ? t('e2eRunningHeaded') : t('e2eRunning'), t('e2eElapsed', { seconds: elapsed })),
        notice && (notice.running
          ? h('div', { className: 'dat-row dat-muted', role: 'status', style: { fontSize: '12.5px', gap: '8px' } }, Icon.spinner(), h('div', null, t('e2eRunningHint')))
          : h('div', { className: `dat-alert ${notice.problems ? '' : 'dat-alert-ok'}`, role: notice.problems ? 'alert' : 'status' }, notice.problems ? Icon.alert() : Icon.check(), h('div', null, (notice.problems ?? notice.notes ?? []).join('；')))),
        !Array.isArray(files) && h('div', { className: 'dat-skel', style: { width: '65%' } }),
        Array.isArray(files) && files.length === 0 && h('div', { className: 'dat-empty' }, Icon.inbox(), h('div', null, t('e2eEmpty'))),
        Array.isArray(files) && e2eFileCards.length > 0 && h('div', { className: 'dat-root', style: { gap: '10px' } }, e2eFileCards),
        results && h('div', { className: 'dat-root', style: { gap: '6px' } },
          h('div', { className: 'dat-row' },
            h('span', { className: 'dat-title', style: { fontSize: '13px' } }, t('e2eResults')),
            h('span', { className: 'dat-grow' }),
            h('span', { className: 'dat-muted', style: { fontSize: '12px' } }, statsText),
            results.durationMs !== undefined && h('span', { className: 'dat-muted dat-code' }, t('duration', { ms: results.durationMs }))),
          Array.isArray(results.tests) && results.tests.map(e2eTestRow)))
    }

    // ---------- Side panel: tabbed workbench ----------

    function ScenarioPanel({ sessionId, t, openDemo }) {
      const [data, setData] = useState()
      const [error, setError] = useState()
      const [pending, setPending] = useState()
      const [notice, setNotice] = useState()
      const [selected, setSelected] = useState()
      const [selectedSuite, setSelectedSuite] = useState()
      const [selectedCase, setSelectedCase] = useState()
      const [menuOpen, setMenuOpen] = useState(false)
      const [moreOpen, setMoreOpen] = useState(false)
      const moreRef = useRef(null)
      const [addOpen, setAddOpen] = useState(false)
      const [projects, setProjects] = useState()
      const [connectOpen, setConnectOpen] = useState(false)
      const [scrolled, setScrolled] = useState(false)
      const [tab, setTab] = useState(() => {
        try {
          const stored = localStorage.getItem(TAB_STORAGE)
          return TAB_KEYS.includes(stored) ? stored : 'scenario'
        } catch {
          return 'scenario'
        }
      })
      const menuRef = useRef(null)
      // An explicit project override the user applied; empty means "let the Host pick" (defaults.json, then the Session cwd).
      const [override, setOverride] = useState(() => {
        try { return localStorage.getItem('dsh-api-test.root') ?? '' } catch { return '' }
      })
      const rootQuery = override ? `&root=${encodeURIComponent(override)}` : ''
      const load = useCallback(async () => {
        setError(undefined)
        try {
          setData(await panelFetch(`/dsh-api-test/workbench?sessionId=${encodeURIComponent(sessionId)}${rootQuery}`))
        } catch {
          // Older plugin backends only serve the scenario list; degrade once and fill in the missing workbench fields.
          try {
            const legacy = await panelFetch(`/dsh-api-test/scenarios?sessionId=${encodeURIComponent(sessionId)}${rootQuery}`)
            setData({ ...legacy, suites: [], cases: [], dataFiles: [] })
          } catch (err) {
            setError(`${t('transport')}（${err?.message ?? err}）`)
          }
        }
      }, [rootQuery, sessionId, t])
      const loadProjects = useCallback(async () => {
        try {
          const response = await panelFetch('/dsh-api-test/projects')
          setProjects(Array.isArray(response?.projects) ? response.projects : [])
        } catch {
          setProjects([])
        }
      }, [])
      useEffect(() => { void load() }, [load])
      useEffect(() => { void loadProjects() }, [loadProjects])
      // Click-away and Escape close the project menu; the trigger lives inside the anchor so toggling it stays a toggle.
      useEffect(() => {
        if (!menuOpen) return undefined
        const onDown = (event) => { if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false) }
        const onKey = (event) => { if (event.key === 'Escape') setMenuOpen(false) }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDown)
          document.removeEventListener('keydown', onKey)
        }
      }, [menuOpen])
      useEffect(() => {
        if (!moreOpen) return undefined
        const onDown = (event) => { if (moreRef.current && !moreRef.current.contains(event.target)) setMoreOpen(false) }
        const onKey = (event) => { if (event.key === 'Escape') setMoreOpen(false) }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDown)
          document.removeEventListener('keydown', onKey)
        }
      }, [moreOpen])
      const applyOverride = useCallback((next) => {
        try { localStorage.setItem('dsh-api-test.root', next) } catch { /* storage unavailable; the override still applies for this mount */ }
        setOverride(next)
        setSelected(undefined)
        setSelectedSuite(undefined)
        setSelectedCase(undefined)
        setData(undefined)
        setNotice(undefined)
      }, [])
      const openMenu = useCallback(() => {
        setMenuOpen((open) => {
          if (!open) void loadProjects()
          return !open
        })
      }, [loadProjects])
      const switchProject = useCallback((root) => {
        applyOverride(root)
        setMenuOpen(false)
      }, [applyOverride])
      const onAdded = useCallback(({ root, projects: next }) => {
        setProjects(Array.isArray(next) ? next : [])
        setAddOpen(false)
        applyOverride(root)
        setNotice({ notes: [] })
      }, [applyOverride])
      const removeProject = useCallback(async (root) => {
        try {
          const response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action: 'removeProject', root }) })
          setProjects(Array.isArray(response?.projects) ? response.projects : [])
          if (override === root) applyOverride('')
        } catch (err) {
          setNotice({ problems: [`${t('transport')}（${err?.message ?? err}）`] })
        }
      }, [applyOverride, override, t])
      const connect = useCallback(async (projectId) => {
        const root = override || data?.root
        if (!root) return
        setPending('connect')
        try {
          const response = await panelFetch('/dsh-api-test/action', { method: 'POST', body: JSON.stringify({ action: 'connectApifox', sessionId, root, projectId }) })
          if (!response?.ok) {
            setNotice({ problems: response?.problems ?? [t('transport')] })
            return
          }
          setConnectOpen(false)
          await load()
          await loadProjects()
        } catch (err) {
          setNotice({ problems: [`${t('transport')}（${err?.message ?? err}）`] })
        } finally {
          setPending(undefined)
        }
      }, [data?.root, load, loadProjects, override, t])
      const switchTab = useCallback((key) => {
        try { localStorage.setItem(TAB_STORAGE, key) } catch { /* storage unavailable; the tab still applies for this mount */ }
        setTab(key)
        setSelected(undefined)
        setSelectedSuite(undefined)
        setSelectedCase(undefined)
        setMoreOpen(false)
      }, [])
      const onSaved = useCallback((text) => {
        setNotice({ text })
        void load()
      }, [load])
      const roleLabel = (role) => (role === 'frontend' ? t('roleFrontend') : role === 'backend' ? t('roleBackend') : role === 'fullstack' ? t('roleFullstack') : role)
      const scenarios = data?.scenarios ?? []
      const suites = data?.suites ?? []
      const cases = data?.cases ?? []
      const dataFiles = data?.dataFiles ?? []
      const current = selected ? scenarios.find((item) => item.path === selected) : undefined
      const currentSuite = selectedSuite ? suites.find((item) => item.path === selectedSuite) : undefined
      const currentCase = selectedCase ? cases.find((item) => item.path === selectedCase) : undefined
      const detailOpen = tab === 'scenario' && Boolean(current)
      const activeRoot = data?.root
      const detailRoot = override || activeRoot
      const counts = { scenario: scenarios.length, suite: suites.length, case: cases.length, data: dataFiles.length }
      return h('div', { className: 'dat-root dat-panel', onScroll: (event) => { setScrolled(event.currentTarget.scrollTop > 4) } },
        style(),
        h('div', { className: `dat-topbar ${scrolled ? 'dat-topbar-scrolled' : ''}` },
          // Workspace row, DSH style: folder + project name + chevron opens the project menu (switch / add / remove).
          h('div', { className: 'dat-head' },
            data?.ok && h('span', { className: 'dat-anchor', ref: menuRef },
              h('button', { type: 'button', className: 'dat-trigger dat-workspace', 'aria-haspopup': 'menu', 'aria-expanded': menuOpen, 'aria-label': t('panelSwitch'), title: activeRoot, onClick: openMenu },
                Icon.folder(),
                h('span', { className: 'dat-ellipsis' }, basename(activeRoot)),
                Icon.chevronDown()),
              menuOpen && h('div', { className: 'dat-menu', role: 'menu' },
                h('div', { className: 'dat-menu-label' }, t('panelProjects')),
                !Array.isArray(projects) && h('div', { className: 'dat-skel', style: { width: '70%' } }),
                Array.isArray(projects) && projects.map((project) => h('div', { key: project.root, className: 'dat-row', style: { gap: '2px' } },
                  h('button', { type: 'button', className: 'dat-menu-row dat-grow', role: 'menuitem', title: project.root, onClick: () => { switchProject(project.root) } },
                    project.root === activeRoot ? h('span', { className: 'dat-dot', style: { color: 'var(--dat-ok)', flex: 'none' } }) : h('span', { style: { width: 6, flex: 'none' } }),
                    h('span', { className: 'dat-grow dat-ellipsis dat-menu-name' }, project.name),
                    (project.roles ?? []).map((role) => h(Pill, { key: role }, roleLabel(role))),
                    project.apifox ? h(Pill, { tone: 'ok' }, h('span', { className: 'dat-dot' }), `#${project.apifox}`) : null),
                  h(IconButton, { icon: Icon.close(), label: t('removeProject'), onClick: () => { void removeProject(project.root) } }))),
                Array.isArray(projects) && projects.length === 0 && h('div', { className: 'dat-muted', style: { fontSize: '12px', padding: '0 6px 4px' } }, t('panelProjectsEmpty')),
                h('div', { className: 'dat-menu-sep' }),
                h('button', { type: 'button', className: 'dat-menu-row', role: 'menuitem', onClick: () => { setMenuOpen(false); setAddOpen(true) } },
                  Icon.plus(), h('span', { className: 'dat-menu-name' }, t('panelAddProject'))))),
            h('div', { className: 'dat-row', style: { gap: '2px' } },
              h('div', { className: 'dat-anchor', ref: moreRef },
                h('button', { type: 'button', className: `dat-iconbtn ${OVERFLOW_KEYS.includes(tab) ? 'dat-more-on' : ''}`, 'aria-haspopup': 'menu', 'aria-expanded': moreOpen, 'aria-label': t('moreTabs'), title: t('moreTabs'), onClick: () => { setMoreOpen((open) => !open) } },
                  OVERFLOW_KEYS.includes(tab) ? h('span', { className: 'dat-more-label' }, t(TAB_LIST.find(([key]) => key === tab)[1])) : Icon.list()),
                moreOpen && h('div', { className: 'dat-menu', role: 'menu', style: { right: 0, left: 'auto' } },
                  OVERFLOW_TABS.map(([key, label]) => h('button', { key, type: 'button', className: 'dat-menu-row', role: 'menuitem', onClick: () => { switchTab(key) } },
                    h('span', { className: 'dat-grow' }, t(label)),
                    counts[key] !== undefined && h('span', { className: 'dat-muted dat-code' }, String(counts[key])))))),
              h(IconButton, { icon: Icon.refresh(), label: t('panelRefresh'), onClick: () => { void load() } }))),
          h('div', { className: 'dat-tabs' },
            PRIMARY_TABS.map(([key, label]) => h('button', { key, type: 'button', className: `dat-tab ${tab === key ? 'dat-tab-on' : ''}`, onClick: () => { switchTab(key) } },
              TAB_ICONS[key](),
              h('span', null, t(label)),
              counts[key] !== undefined && h('span', { className: 'dat-tab-count' }, String(counts[key])))))),
        notice && h('div', { className: `dat-alert ${notice.problems ? '' : 'dat-alert-ok'}`, role: notice.problems ? 'alert' : 'status' },
          notice.problems ? Icon.alert() : Icon.check(),
          h('div', null, notice.text ?? ((notice.problems ?? notice.notes ?? []).join('；') || t('discovered')))),
        data && !data.ok && h('div', { className: 'dat-alert', role: 'alert' }, Icon.alert(), h('div', null, (data.problems ?? []).join('；'))),
        data?.ok && !data.project && h('div', { className: 'dat-alert' }, Icon.alert(), h('div', null, t('panelNoProject'))),
        data?.ok && !detailOpen && h('div', { className: 'dat-row dat-muted', style: { fontSize: '12px' } },
          h('span', { className: 'dat-grow' }),
          data.cliAvailable === false && h(Pill, { tone: 'bad' }, 'apifox-cli'),
          data.project?.apifox?.projectId
            ? h(Pill, { tone: 'ok' }, h('span', { className: 'dat-dot' }), `Apifox 项目 #${data.project.apifox.projectId}`)
            : h('button', { type: 'button', className: 'dat-pill dat-pill-bad dat-clickable', onClick: () => { setConnectOpen(true) } }, h('span', { className: 'dat-dot' }), t('apifoxConnect'))),
        !data && !error && h('div', { className: 'dat-root', style: { gap: '8px' } }, h('div', { className: 'dat-skel', style: { width: '60%' } }), h('div', { className: 'dat-skel', style: { width: '85%' } }), h('div', { className: 'dat-skel', style: { width: '70%' } })),
        error && h('div', { className: 'dat-alert', role: 'alert' }, Icon.alert(), h('div', null, error)),
        data?.ok && tab === 'scenario' && (current
          ? h(ScenarioDetail, { key: current.path, scenario: current, dataFiles, project: data.project, sessionId, root: detailRoot, t, onBack: () => { setSelected(undefined) }, onSaved })
          : h('div', { className: 'dat-root', style: { gap: '8px' } },
              scenarios.length === 0
                ? h('div', { className: 'dat-empty' }, Icon.inbox(), h('div', null, t('panelEmpty')))
                : scenarios.map((scenario) => {
                    const summary = scenario.summary
                    const synced = summary?.apifox?.scenarioId
                    return h('button', { key: scenario.path, type: 'button', className: 'dat-card', onClick: () => { setSelected(scenario.path); setMenuOpen(false) } },
                      h('div', { className: 'dat-row' },
                        h('span', { className: 'dat-grow dat-ellipsis', style: { fontWeight: 500 } }, summary?.title ?? scenario.path),
                        scenario.ok ? (synced ? h(Pill, { tone: 'ok' }, h('span', { className: 'dat-dot' }), `#${synced}`) : h(Pill, null, t('notSynced'))) : h(Pill, { tone: 'bad' }, t('panelProblems')),
                        h('span', { className: 'dat-muted' }, Icon.chevronRight())),
                      h('div', { className: 'dat-row dat-muted', style: { fontSize: '12px', marginTop: '5px' } },
                        `${t('steps', { count: (summary?.steps ?? []).length })} · ${t('cases', { count: (summary?.cases ?? []).length })} · ${t('env', { env: summary?.env ?? '-' })}`,
                        h('span', { className: 'dat-grow' }),
                        // Only real HTTP steps carry a method; loop/group/etc. steps have `method: null` and must not render a "?" badge.
                        h('span', { className: 'dat-methods' }, [...new Set((summary?.steps ?? []).map((step) => step.method).filter(Boolean))].map((m) => h(MethodBadge, { key: m, method: m })))))
                  }))),
        data?.ok && tab === 'suite' && (currentSuite
          ? h(SuiteDetail, { key: currentSuite.path, suite: currentSuite, sessionId, root: detailRoot, t, onBack: () => { setSelectedSuite(undefined) } })
          : h('div', { className: 'dat-root', style: { gap: '8px' } },
              suites.length === 0
                ? h('div', { className: 'dat-empty' }, Icon.inbox(), h('div', null, t('suiteEmpty')))
                : suites.map((suite) => {
                    const summary = suite.summary ?? {}
                    const synced = summary.apifox?.suiteId
                    return h('button', { key: suite.path, type: 'button', className: 'dat-card', onClick: () => { setSelectedSuite(suite.path); setMenuOpen(false) } },
                      h('div', { className: 'dat-row' },
                        h('span', { className: 'dat-grow dat-ellipsis', style: { fontWeight: 500 } }, summary.title ?? suite.path),
                        suite.ok ? (synced ? h(Pill, { tone: 'ok' }, h('span', { className: 'dat-dot' }), `#${synced}`) : h(Pill, null, t('notSynced'))) : h(Pill, { tone: 'bad' }, t('panelProblems')),
                        h('span', { className: 'dat-muted' }, Icon.chevronRight())),
                      h('div', { className: 'dat-row dat-muted', style: { fontSize: '12px', marginTop: '4px', gap: '6px' } },
                        h('span', null, t('suiteItems', { count: (summary.items ?? []).length })),
                        summary.dynamic && h(Pill, null, t('suiteDynamic')),
                        h('span', { className: 'dat-grow' }),
                        h('span', null, t('env', { env: summary.env ?? '-' }))))
                  }))),
        data?.ok && tab === 'case' && (currentCase
          ? h(CaseDetail, { key: currentCase.path, item: currentCase, sessionId, root: detailRoot, t, onBack: () => { setSelectedCase(undefined) } })
          : h('div', { className: 'dat-root', style: { gap: '8px' } },
              cases.length === 0
                ? h('div', { className: 'dat-empty' }, Icon.inbox(), h('div', null, t('caseEmpty')))
                : cases.map((item) => {
                    const summary = item.summary ?? {}
                    const synced = summary.apifox?.caseId
                    return h('button', { key: item.path, type: 'button', className: 'dat-card', onClick: () => { setSelectedCase(item.path); setMenuOpen(false) } },
                      h('div', { className: 'dat-row' },
                        MethodBadge({ method: summary.method }),
                        h('span', { className: 'dat-grow dat-ellipsis', style: { fontWeight: 500 } }, summary.title ?? item.path),
                        item.ok ? (synced ? h(Pill, { tone: 'ok' }, h('span', { className: 'dat-dot' }), `#${synced}`) : h(Pill, null, t('notSynced'))) : h(Pill, { tone: 'bad' }, t('panelProblems')),
                        h('span', { className: 'dat-muted' }, Icon.chevronRight())),
                      h('div', { className: 'dat-row dat-muted', style: { fontSize: '12px', marginTop: '4px', gap: '6px' } },
                        h('span', { className: 'dat-mono dat-ellipsis' }, summary.path ?? ''),
                        summary.category ? h(Pill, null, summary.category) : null,
                        h('span', { className: 'dat-grow' }),
                        h('span', null, t('env', { env: summary.env ?? '-' }))))
                  }))),
        data?.ok && tab === 'data' && h(DataTab, { files: dataFiles, t }),
        data?.ok && tab === 'report' && h('div', { className: 'dat-root', style: { gap: '14px' } },
          h('div', { className: 'dat-muted', style: { fontSize: '12px' } }, t('reportLocal')),
          h(CloudReports, { t, sessionId, root: detailRoot, perPage: 10 }),
          h(SchedulesSection, { t, sessionId, root: detailRoot })),
        data?.ok && tab === 'resource' && h(ResourceTab, { t, sessionId, root: detailRoot }),
        data?.ok && tab === 'e2e' && h(E2ETab, { t, sessionId, root: detailRoot, openDemo }),
        addOpen && h(AddProjectModal, { t, onClose: () => { setAddOpen(false) }, onAdded }),
        connectOpen && h(ApifoxConnectModal, { t, sessionId, disabled: pending !== undefined, onClose: () => { setConnectOpen(false) }, onPick: (projectId) => { void connect(projectId) } }))
    }

    const DEMO_URL = 'http://127.0.0.1:5173'

    return {
      // Exposed for the jsdom interaction test; the module loader reads only `inject` and `apply`.
      components: { ScenarioPanel, ScenarioDetail, ScenarioBody },
      inject: ['actionCards', 'locale', 'slots', 'sidebarRight', 'sidebarRightTabs', 'uiWorkspace'],
      apply(ctx) {
        const t = ctx.locale.bind(NAMESPACE)
        services.pickDirectory = () => ctx.uiWorkspace.pickDirectory()
        services.listDirectory = (path, signal) => ctx.uiWorkspace.listDirectory(path, signal)
        services.createDirectory = (path, name) => ctx.uiWorkspace.createDirectory(path, name)
        ctx.effect(() => ctx.locale.register(NAMESPACE, LOCALES), 'api-test: locale')
        ctx.effect(() => ctx.actionCards.register({ action: ACTION, locale: NAMESPACE, Body: ScenarioBody }), 'api-test: card body')
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: PANEL_ID,
          kind: 'api-test',
          priority: 'extension',
          title: () => t('panelTitle'),
          guide: [{ id: 'scenarios', order: 30, title: () => t('panelTitle'), description: () => t('panelDescription') }],
        }), 'api-test: panel type')
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab', key: PANEL_ID, locale: NAMESPACE,
          inject: (sessionId) => ({
            sessionId,
            // 在 DSH 内部浏览器里打开演示站（Playwright 用例的 baseURL），方便边跑边看界面效果。
            openDemo: (path) => ctx.sidebarRight.openTab('browser', { params: { url: path ? `${DEMO_URL}${path}` : DEMO_URL } }),
          }),
        }, ScenarioPanel)), 'api-test: panel body')
      },
    }
  },
})
