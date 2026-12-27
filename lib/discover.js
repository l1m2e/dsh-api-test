/**
 * Project discovery: detect where a project keeps its OpenAPI document, generated API layer, router and backend,
 * then map OpenAPI operations to the generated functions and their call sites.
 *
 * Nothing here is project-specific: detection follows file names and dependency names that the common generators
 * (Kubb, Orval, openapi-typescript) and routers (vue-router, react-router) use.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'

const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.pnpm-store', 'coverage', '.output', '.nuxt', '.next'])
const SOURCE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.vue', '.mjs', '.mts'])
const MAX_FILES = 20000

function toPosix(file) {
  return file.replaceAll('\\', '/')
}

/** List files under `root` as POSIX relative paths, skipping dependency and build directories. */
export function walkFiles(root, { exts = SOURCE_EXTS, maxDepth = 6 } = {}) {
  const out = []
  const stack = [[root, 0]]
  while (stack.length && out.length < MAX_FILES) {
    const [dir, depth] = stack.pop()
    let entries
    try {
      entries = statSync(dir).isDirectory() ? readdirSync(dir) : []
    } catch {
      entries = []
    }
    for (const name of entries) {
      const full = join(dir, name)
      let stats
      try {
        stats = statSync(full)
      } catch {
        continue
      }
      if (stats.isDirectory()) {
        if (!IGNORED_DIRS.has(name) && depth < maxDepth) stack.push([full, depth + 1])
      } else if (exts.has(extOf(name))) {
        out.push(toPosix(relative(root, full)))
      }
    }
  }
  return out.sort()
}

function extOf(name) {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot) : ''
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

function depsOf(manifest) {
  return new Set([...Object.keys(manifest?.dependencies ?? {}), ...Object.keys(manifest?.devDependencies ?? {})])
}

const GENERATOR_PACKAGES = [
  ['kubb', /^@kubb\//],
  ['orval', /^orval$/],
  ['openapi-typescript', /^openapi-typescript$/],
  ['openapi-fetch', /^openapi-fetch$/],
]

function detectGenerator(deps) {
  for (const [name, pattern] of GENERATOR_PACKAGES) if ([...deps].some((dep) => pattern.test(dep))) return name
  return undefined
}

/** Read `input`/`output` paths from a Kubb or Orval config without evaluating it. */
function readGeneratorConfig(configFile) {
  const text = readFileSync(configFile, 'utf8')
  const input = text.match(/\binput:\s*['"]([^'"]+)['"]/)?.[1]
  const output = text.match(/\boutput:\s*(?:['"]([^'"]+)['"]|\{[^}]*?\btarget:\s*['"]([^'"]+)['"])/)
  return { input, output: output?.[1] ?? output?.[2], hooks: /pluginVueQuery|pluginReactQuery|pluginSwr|pluginVueQuery/.test(text) }
}

function findConfigFile(root, candidates) {
  for (const candidate of candidates) {
    const full = join(root, candidate)
    if (existsSync(full)) return full
  }
  return undefined
}

const ROUTER_CANDIDATES = ['src/router/index.ts', 'src/router/index.js', 'src/router.ts', 'src/router.js', 'src/routes/index.ts', 'src/routes/index.tsx', 'src/routes.tsx', 'src/router/routes.ts']

const AUTH_CLIENT_CANDIDATES = ['src/lib/api.ts', 'src/api/client.ts', 'src/api/index.ts', 'src/http.ts', 'src/http/index.ts', 'src/utils/request.ts', 'src/utils/http.ts', 'src/lib/http.ts', 'src/services/api.ts']

/**
 * Detect the project profile under `root`, merging an existing `api-tests/project.yaml` with detected values.
 * @returns {{ profile: object, detected: object, existing: boolean, notes: string[] }}
 */
export function detectProfile(root) {
  const notes = []
  const existingFile = join(root, 'api-tests', 'project.yaml')
  const existing = existsSync(existingFile) ? parseYaml(readFileSync(existingFile, 'utf8')) : undefined
  const files = walkFiles(root, { exts: new Set([...SOURCE_EXTS, '.json', '.yaml', '.yml']) })
  const manifests = files.filter((file) => basename(file) === 'package.json' && !file.includes('node_modules/'))

  let frontendRoot
  let generator
  let apiLayer
  let generatorConfig
  for (const manifestFile of manifests) {
    const manifest = readJson(join(root, manifestFile))
    const deps = depsOf(manifest)
    const detected = detectGenerator(deps)
    if (!detected) continue
    frontendRoot = toPosix(dirname(manifestFile)) || '.'
    generator = detected
    const config = findConfigFile(join(root, frontendRoot), ['kubb.config.ts', 'kubb.config.js', 'orval.config.ts', 'orval.config.js', 'openapi-ts.config.ts', 'openapi-ts.config.js'])
    if (config) generatorConfig = { file: toPosix(relative(root, config)), ...readGeneratorConfig(config) }
    break
  }
  if (!frontendRoot) {
    const withSrc = manifests
      .map((file) => toPosix(dirname(file)))
      .map((dir) => (dir === '.' ? '' : dir))
      .find((dir) => files.some((file) => file.startsWith(`${dir ? `${dir}/` : ''}src/`)))
    if (withSrc !== undefined) frontendRoot = withSrc || '.'
    if (withSrc) notes.push('未检测到 OpenAPI 生成器依赖（Kubb/Orval/openapi-typescript），按手写 API 层处理')
  }
  if (frontendRoot !== undefined) {
    const candidates = [generatorConfig?.output && `${frontendRoot}/${generatorConfig.output}`, `${frontendRoot}/src/gen`, `${frontendRoot}/src/api`, `${frontendRoot}/src/generated`].filter(Boolean)
    apiLayer = candidates.map((candidate) => toPosix(candidate)).find((candidate) => existsSync(join(root, candidate)))
    if (generator && !apiLayer) notes.push(`检测到 ${generator}，但没有找到生成目录；请确认已运行生成命令`)
  }

  let spec
  if (existing?.spec?.source) spec = existing.spec.source
  else if (generatorConfig?.input) spec = toPosix(join(frontendRoot, generatorConfig.input))
  else {
    const specFile = files.find((file) => /^(openapi|swagger)\.(yaml|yml|json)$/.test(basename(file)))
    if (specFile) spec = specFile
  }
  if (spec && !existsSync(join(root, spec))) notes.push(`OpenAPI 文档 ${spec} 不存在，请先导出`)

  let backendRoot = existing?.backend?.root ?? undefined
  if (!backendRoot) {
    for (const manifestFile of manifests) {
      const deps = depsOf(readJson(join(root, manifestFile)))
      if ([...deps].some((dep) => /^(hono|express|koa|fastify|@nestjs\/core)$/.test(dep))) {
        backendRoot = toPosix(dirname(manifestFile)) || '.'
        break
      }
    }
  }
  let backendRoutes
  if (backendRoot !== undefined) {
    for (const candidate of ['src/routes', 'src/controllers', 'src/api', 'app/Http/Controllers', 'routes']) {
      if (existsSync(join(root, backendRoot, candidate))) {
        backendRoutes = `${backendRoot}/${candidate}`
        break
      }
    }
  }

  let router
  if (existing?.frontend?.router) router = existing.frontend.router
  else if (frontendRoot !== undefined) {
    const found = findConfigFile(join(root, frontendRoot), ROUTER_CANDIDATES)
    if (found) router = toPosix(relative(root, found))
    else if (existsSync(join(root, frontendRoot, 'pages'))) router = 'pages/'
  }

  let auth = existing?.auth ?? {}
  if (frontendRoot !== undefined) {
    const client = findConfigFile(join(root, frontendRoot), AUTH_CLIENT_CANDIDATES)
    if (client) {
      const text = readFileSync(client, 'utf8')
      const headerName = text.match(/['"]([A-Za-z-]*Authorization)['"]/i)?.[1]
      const scheme = /Bearer\s/.test(text) ? 'Bearer' : undefined
      auth = { ...auth, client: toPosix(relative(root, client)), ...(headerName ? { headerName } : {}), ...(scheme ? { scheme } : {}) }
    }
  }

  const profile = {
    spec: { source: spec ?? existing?.spec?.source ?? null },
    frontend: {
      root: frontendRoot ?? existing?.frontend?.root ?? null,
      generator: generator ?? existing?.frontend?.generator ?? 'handwritten',
      apiLayer: apiLayer ?? existing?.frontend?.apiLayer ?? null,
      router: router ?? null,
      ...(auth.client ? { authInterceptor: auth.client } : {}),
    },
    backend: {
      root: backendRoot ?? existing?.backend?.root ?? null,
      routes: backendRoutes ?? existing?.backend?.routes ?? null,
    },
    auth: {
      loginOperation: existing?.auth?.loginOperation ?? null,
      headerName: auth.headerName ?? 'Authorization',
      scheme: auth.scheme ?? 'Bearer',
      tokenPointer: existing?.auth?.tokenPointer ?? null,
      // 运行前登录声明是用户/插件维护的配置，detectProfile 不得覆盖或丢弃。
      ...(existing?.auth?.loginPath ? { loginPath: existing.auth.loginPath } : {}),
      ...(existing?.auth?.loginBody ? { loginBody: existing.auth.loginBody } : {}),
    },
    envs: existing?.envs ?? { test: { baseUrl: null } },
    apifox: existing?.apifox ?? { projectId: null },
  }
  return { profile, existing: existing !== undefined, notes }
}

export function profileYaml(profile) {
  return stringifyYaml(profile)
}

/** Parse `path:` and lazy `import()` pairs from a router file; returns routes with the view file they load. */
export function parseRoutes(root, routerFile) {
  const full = join(root, routerFile)
  if (!existsSync(full)) return []
  const text = readFileSync(full, 'utf8')
  const routes = []
  const pathRegex = /\bpath:\s*['"]([^'"]*)['"]/g
  const importRegex = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g
  const imports = [...text.matchAll(importRegex)].map((match) => ({ index: match.index, target: match[1] }))
  // Nested routes are written relative to their parent; remember the last absolute path to prefix them.
  let parent = ''
  for (const match of text.matchAll(pathRegex)) {
    const next = imports.find((item) => item.index > match.index)
    if (!next) continue
    const routePath = match[1].startsWith('/') ? match[1] : `${parent.replace(/\/$/, '')}/${match[1]}`
    if (match[1].startsWith('/')) parent = match[1]
    // `@/` and `~/` are the usual `src/` aliases; anything else is resolved relative to the router file.
    const alias = next.target.match(/^([@~])\/(.*)$/)
    const target = alias ? `src/${alias[2]}` : /^[./]/.test(next.target) ? toPosix(join(dirname(routerFile), next.target)) : next.target
    routes.push({ path: routePath, file: toPosix(target).replace(/\.(js|ts|tsx|jsx|vue)$/, '') })
  }
  return routes
}

function fileMatchesRoute(routes, file) {
  const stem = file.replace(/\.(vue|tsx|jsx|ts|js)$/, '')
  return routes.find((route) => file === route.file || stem === route.file)?.path
}

/**
 * Map every operation to its generated file and call sites.
 * @returns {Array<{ operationId: string|null, generatedFile: string|null, callSites: Array<{file: string, line: number, route?: string}> }>}
 */
export function mapUsage(root, profile, operations) {
  const frontendRoot = profile.frontend.root
  if (frontendRoot === null) return []
  const apiLayer = profile.frontend.apiLayer
  // Walked paths are relative to the frontend root; make the API layer prefix comparable.
  const layerPrefix = apiLayer && apiLayer.startsWith(`${frontendRoot}/`) ? apiLayer.slice(frontendRoot.length + 1) : apiLayer
  const routes = profile.frontend.router && profile.frontend.router !== 'pages/' ? parseRoutes(root, profile.frontend.router) : []
  const files = walkFiles(join(root, frontendRoot)).filter((file) => !layerPrefix || !file.startsWith(`${layerPrefix}/`))
  const texts = new Map(files.map((file) => [file, readFileSync(join(root, frontendRoot, file), 'utf8')]))
  const generatedFiles = layerPrefix ? walkFiles(join(root, frontendRoot)).filter((file) => file.startsWith(`${layerPrefix}/`)) : []
  return operations.map((operation) => {
    if (!operation.operationId) return { operationId: null, generatedFile: null, callSites: [] }
    const hookName = `use${operation.operationId[0].toUpperCase()}${operation.operationId.slice(1)}`
    const generatedFile = generatedFiles.find((file) => basename(file).replace(/\.[^.]+$/, '') === operation.operationId)
      ?? generatedFiles.find((file) => new RegExp(`export (?:const|function) (?:${operation.operationId}|${hookName})\\b`).test(readFileSync(join(root, frontendRoot, file), 'utf8')))
      ?? null
    const callPattern = new RegExp(`\\b(?:${operation.operationId}|${hookName})\\s*\\(`, 'g')
    const callSites = []
    for (const [file, text] of texts) {
      const lines = text.split('\n')
      lines.forEach((line, index) => {
        callPattern.lastIndex = 0
        if (!callPattern.test(line)) return
        // Tool output is serialized losslessly: omit route when no route declaration matched the file.
        const route = fileMatchesRoute(routes, file)
        const callSite = { file: toPosix(join(frontendRoot, file)), line: index + 1 }
        if (route !== undefined) callSite.route = route
        callSites.push(callSite)
      })
    }
    return {
      operationId: operation.operationId,
      generatedFile: generatedFile ? toPosix(join(frontendRoot, generatedFile)) : null,
      callSites: callSites.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line),
    }
  })
}

/** Resolve `root` and make sure it exists. */
export function resolveRoot(root) {
  const full = resolve(root)
  if (!existsSync(full) || !statSync(full).isDirectory()) throw new Error(`项目根目录不存在：${full}`)
  return full
}
