/** OpenAPI/Swagger reading: load YAML or JSON, inline local `$ref`s, index operations by operationId and `METHOD /path`. */
import { readFileSync } from 'node:fs'
import { isAbsolute, relative } from 'node:path'
import { parse as parseYaml } from 'yaml'

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']
const MAX_REF_DEPTH = 32

/** Parse an OpenAPI document from YAML or JSON text. */
export function parseSpec(text) {
  const trimmed = text.trimStart()
  return trimmed.startsWith('{') ? JSON.parse(text) : parseYaml(text)
}

/** Read an OpenAPI document from a file path or URL. */
export async function loadSpec(source) {
  if (/^https?:\/\//.test(source)) {
    const response = await fetch(source)
    if (!response.ok) throw new Error(`无法获取 OpenAPI 文档 ${source}：HTTP ${response.status}`)
    return parseSpec(await response.text())
  }
  return parseSpec(readFileSync(source, 'utf8'))
}

/** Resolve `#/...` JSON pointers inside one document; external refs are left untouched and reported. */
function resolveRef(ref, root, depth, external) {
  if (!ref.startsWith('#/')) {
    external.add(ref)
    return undefined
  }
  let node = root
  for (const segment of ref.slice(2).split('/')) {
    const key = segment.replace(/~1/g, '/').replace(/~0/g, '~')
    if (node == null || typeof node !== 'object' || !(key in node)) throw new Error(`OpenAPI $ref 无法解析：${ref}`)
    node = node[key]
  }
  return inlineRefs(node, root, depth + 1, external)
}

/** Return a copy of `node` with local references replaced by their targets (guarded against cycles). */
export function inlineRefs(node, root = node, depth = 0, external = new Set()) {
  if (depth > MAX_REF_DEPTH) throw new Error('OpenAPI `$ref` 嵌套过深或存在循环引用')
  if (Array.isArray(node)) return node.map((item) => inlineRefs(item, root, depth, external))
  if (node == null || typeof node !== 'object') return node
  if (typeof node.$ref === 'string') return resolveRef(node.$ref, root, depth, external)
  const out = {}
  for (const [key, value] of Object.entries(node)) out[key] = inlineRefs(value, root, depth, external)
  return out
}

function upperMethod(method) {
  return method.toUpperCase()
}

/**
 * Index every operation of a document.
 * @returns {{ byOperationId: Map<string, Operation>, byKey: Map<string, Operation>, components: string[], securitySchemes: Record<string, unknown>, externalRefs: string[] }}
 */
export function indexOperations(doc) {
  const external = new Set()
  const resolved = inlineRefs(doc, doc, 0, external)
  const byOperationId = new Map()
  const byKey = new Map()
  const paths = resolved.paths ?? {}
  for (const [path, pathItem] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!HTTP_METHODS.includes(method) || operation == null || typeof operation !== 'object') continue
      const record = {
        operationId: operation.operationId ?? null,
        method: upperMethod(method),
        path,
        summary: operation.summary ?? '',
        description: operation.description ?? '',
        tags: operation.tags ?? [],
        parameters: [...(pathItem.parameters ?? []), ...(operation.parameters ?? [])],
        requestBody: operation.requestBody,
        responses: operation.responses ?? {},
        security: operation.security ?? resolved.security ?? [],
        raw: operation,
      }
      if (record.operationId) byOperationId.set(record.operationId, record)
      byKey.set(`${record.method} ${path}`, record)
    }
  }
  const components = Object.keys(resolved.components?.schemas ?? {})
  const securitySchemes = resolved.components?.securitySchemes ?? {}
  return { byOperationId, byKey, components, securitySchemes, externalRefs: [...external], info: resolved.info ?? {}, servers: resolved.servers ?? [] }
}

/** The `application/json` schema of an operation's first 2xx response, if any. */
export function successSchema(operation) {
  for (const [status, response] of Object.entries(operation.responses)) {
    if (!/^2/.test(status) || !response?.content) continue
    const media = response.content['application/json'] ?? Object.values(response.content)[0]
    return { status: Number(status), schema: media?.schema }
  }
  return undefined
}

/** Find the operation that looks like the login endpoint (path contains login/signin/token). */
export function findLoginOperation(index) {
  for (const operation of index.byKey.values()) {
    if (/\/(auth\/)?(login|signin|sign-in|token)/i.test(operation.path) && operation.method === 'POST') return operation
  }
  return undefined
}

/** Format a file path relative to a root for display. */
export function displayPath(root, file) {
  const rel = isAbsolute(file) ? relative(root, file) : file
  return rel.replaceAll('\\', '/')
}

/** Human-readable overview used by the discover tool. */
export function describeOperation(operation) {
  const ok = successSchema(operation)
  const body = operation.requestBody?.content?.['application/json']
  // Tool output is serialized losslessly: omit absent facets instead of writing undefined-valued properties.
  const overview = {
    operationId: operation.operationId,
    method: operation.method,
    path: operation.path,
    summary: operation.summary,
    tags: operation.tags,
    parameters: operation.parameters.map((parameter) => `${parameter.in}:${parameter.name}${parameter.required ? '*' : ''}`),
    errorStatuses: Object.keys(operation.responses).filter((status) => /^[45]/.test(status)),
  }
  if (body?.schema) overview.requestBody = { schema: body.schema.$ref ?? body.schema.title ?? 'inline' }
  if (ok) overview.success = { status: ok.status, schema: ok.schema?.$ref ?? ok.schema?.title ?? 'inline' }
  return overview
}
