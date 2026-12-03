/**
 * sprite-stack — DSH Host 插件（三合一：工具 + 运行时 skill + web 路由）。
 *
 * 工具 `sprite_stack`：把四张正交像素视图（顶/侧/前/后）雕刻成可旋转的
 * 伪 3D 切片条，调用包内 skill/scripts/views_to_slices.py（Python + Pillow + NumPy）。
 *
 * 运行时 skill `sprite-stacking`：注册包内 SKILL.md（若与用户目录同名则跳过，
 * 由用户目录的版本继续提供，插件不会因此激活失败）。
 *
 * web 路由 `/api/sprite-stack/*`：给设置页面板做雕刻与预览。
 *
 * 设计约束：
 * - 不 import @deepseek-ai/* 的运行时值；Host 服务通过 ctx 直接访问。
 * - 所有异常都收敛为失败结果或日志，插件 apply 不抛错（外部插件不能拖垮 GUI）。
 * - 子进程参数用数组传递（不经 shell），避免命令注入。
 */

import { spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

/** Cordis 插件名。 */
export const name = 'sprite-stack'

/** 依赖的 Host 服务。tools/skills 必须存在；webServer 缺失时跳过 UI 路由。 */
export const inject = ['tools', 'skills']

/** 包根目录。 */
const PKG_ROOT = dirname(fileURLToPath(import.meta.url))
/** 随包 skill 目录。 */
const SKILL_DIR = join(PKG_ROOT, 'skill')
/** 切片脚本。 */
const SLICER = join(SKILL_DIR, 'scripts', 'views_to_slices.py')

/** 单次子进程上限。 */
const PYTHON_TIMEOUT_MS = 120_000

/**
 * 把 cordis.patch.yml 的原始 config 归一化。
 * 未知字段忽略，类型错误回落到默认值，插件不会因配置写错而崩。
 *
 * @param {unknown} raw
 * @returns {{ pythonPath: string, tool: boolean, skill: boolean, ui: boolean, maxSlices: number }}
 */
export function normalizeConfig(raw) {
  const config = raw !== null && typeof raw === 'object' ? raw : {}
  return {
    pythonPath: typeof config.pythonPath === 'string' ? config.pythonPath.trim() : '',
    tool: config.tool !== false,
    skill: config.skill !== false,
    ui: config.ui !== false,
    maxSlices: clampInt(config.maxSlices, 96, 1, 256),
  }
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clampInt(value, fallback, min, max) {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback
  return Math.min(max, Math.max(min, number))
}

/**
 * 解析 SKILL.md 的简单 YAML frontmatter（只取顶层标量）。
 *
 * @param {string} raw
 * @returns {{ frontmatter: Record<string, string>, body: string }}
 */
export function parseFrontmatter(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw)
  if (match === null) return { frontmatter: {}, body: raw }
  const frontmatter = {}
  for (const line of match[1].split(/\r?\n/)) {
    const index = line.indexOf(':')
    if (index <= 0) continue
    const key = line.slice(0, index).trim()
    if (key === '') continue
    frontmatter[key] = line.slice(index + 1).trim()
  }
  return { frontmatter, body: match[2] }
}

/**
 * 选择 Python 解释器：显式配置 → DSH_PYTHON → DSH 自带运行时 → PATH 兜底。
 *
 * @param {{ pythonPath: string }} config
 * @returns {string}
 */
export function resolvePython(config) {
  const candidates = []
  if (config.pythonPath !== '') candidates.push(config.pythonPath)
  const fromEnv = process.env.DSH_PYTHON
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') candidates.push(fromEnv.trim())
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
  const runtimes = join(dshHome, 'dsh-runtimes')
  try {
    for (const entry of readdirSync(runtimes)) {
      const base = join(runtimes, entry, 'dependencies', 'python')
      if (process.platform === 'win32') {
        candidates.push(join(base, 'python.exe'))
      } else {
        candidates.push(join(base, 'bin', 'python3'))
        candidates.push(join(base, 'bin', 'python'))
      }
    }
  } catch {
    // 运行时目录不存在时静默跳过。
  }
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate !== '' && existsSync(candidate)) return candidate
  }
  return process.platform === 'win32' ? 'python' : 'python3'
}

/**
 * 执行一次 Python 脚本。
 *
 * @param {string} python
 * @param {string[]} argv
 * @param {string} cwd
 * @param {AbortSignal | undefined} signal
 * @returns {Promise<{ code: number, signal?: string, stdout: string, stderr: string, error?: string }>}
 */
export function spawnPython(python, argv, cwd, signal) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    /** @param {{ code: number, signal?: string, stdout: string, stderr: string, error?: string }} value */
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    let child
    try {
      child = spawn(python, argv, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      finish({ code: -1, error: String(error?.message ?? error), stdout, stderr })
      return
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* 已退出 */ }
      finish({ code: -1, error: `timed out after ${PYTHON_TIMEOUT_MS} ms`, stdout, stderr })
    }, PYTHON_TIMEOUT_MS)
    child.stdout?.on('data', (chunk) => { stdout += chunk })
    child.stderr?.on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => {
      clearTimeout(timer)
      finish({ code: -1, error: String(error?.message ?? error), stdout, stderr })
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      finish({ code: code ?? -1, signal: signal ?? undefined, stdout, stderr })
    })
    signal?.addEventListener?.('abort', () => {
      try { child.kill('SIGKILL') } catch { /* 已退出 */ }
      finish({ code: -1, error: 'cancelled', stdout, stderr })
    }, { once: true })
  })
}

/**
 * 雕刻一次切片（工具与 web 路由共用）。
 *
 * @param {{ sheet?: unknown, out?: unknown, slices?: unknown, round?: unknown, sideNose?: unknown,
 *   topNose?: unknown, shade?: unknown, colours?: unknown, preview?: unknown, html?: unknown,
 *   normals?: unknown, emissive?: unknown }} args
 * @param {{ pythonPath: string, maxSlices: number }} config
 * @param {AbortSignal | undefined} signal
 * @returns {Promise<object>} canonical tool value
 */
export async function carve(args, config, signal) {
  const input = args !== null && typeof args === 'object' ? args : {}
  const sheet = typeof input.sheet === 'string' ? input.sheet.trim() : ''
  if (sheet === '') return failed('sheet is required: pass the four-view PNG path')
  if (!existsSync(sheet)) return failed(`sheet not found: ${sheet}`)
  if (extname(sheet).toLowerCase() !== '.png') return failed('sheet must be a .png file')

  const slices = clampInt(input.slices, 36, 0, config.maxSlices)
  const out = typeof input.out === 'string' && input.out.trim() !== ''
    ? input.out.trim()
    : sheet.replace(/\.png$/i, '_slices.png')
  const checkPath = out.replace(/\.png$/i, '_check.png')
  const viewerPath = out.replace(/\.png$/i, '_viewer.html')

  const argv = [SLICER, sheet, out, '--slices', String(slices)]
  if (input.round === true) argv.push('--round')
  if (input.sideNose === 'right') argv.push('--side-nose', 'right')
  if (input.topNose === 'up' || input.topNose === 'down') argv.push('--top-nose', input.topNose)
  if (typeof input.shade === 'number' && Number.isFinite(input.shade)) argv.push('--shade', String(input.shade))
  if (typeof input.colours === 'number' && Number.isFinite(input.colours)) argv.push('--colours', String(Math.trunc(input.colours)))
  if (input.preview !== false) argv.push('--preview', checkPath)
  if (input.html !== false) argv.push('--html', viewerPath)
  if (typeof input.normals === 'string' && input.normals.trim() !== '') argv.push('--normals', input.normals.trim())
  if (typeof input.emissive === 'string' && input.emissive.trim() !== '') argv.push('--emissive', input.emissive.trim())

  const python = resolvePython(config)
  const result = await spawnPython(python, argv, PKG_ROOT, signal)
  const match = /(\d+)\s+slices of\s+(\d+)\s+x\s+(\d+)\s+px/.exec(result.stdout)
  const ok = result.code === 0 && existsSync(out)
  if (!ok) {
    return {
      status: 'failed',
      error: result.error ?? (result.stderr.trim() !== '' ? result.stderr.trim().slice(-2000) : `python exited with ${result.code}`),
      python,
      exitCode: result.code,
      stdout: result.stdout.slice(-4000),
      stderr: result.stderr.slice(-4000),
    }
  }
  return {
    status: 'completed',
    slicesPath: out,
    checkPath: input.preview !== false && existsSync(checkPath) ? checkPath : undefined,
    viewerPath: input.html !== false && existsSync(viewerPath) ? viewerPath : undefined,
    sliceCount: match !== null ? Number(match[1]) : undefined,
    width: match !== null ? Number(match[2]) : undefined,
    height: match !== null ? Number(match[3]) : undefined,
    python,
    exitCode: 0,
    stdout: result.stdout.slice(-4000),
    stderr: result.stderr.slice(-4000),
  }
}

/**
 * @param {string} error
 * @returns {{ status: 'failed', error: string }}
 */
function failed(error) {
  return { status: 'failed', error }
}

/** 工具输出 schema（与 carve() 的成功/失败字段一致）。 */
export const SPRITE_STACK_OUTPUT_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['status'],
  properties: {
    status: { type: 'string', enum: ['completed', 'failed'] },
    slicesPath: { type: 'string' },
    checkPath: { type: 'string' },
    viewerPath: { type: 'string' },
    sliceCount: { type: 'integer' },
    width: { type: 'integer' },
    height: { type: 'integer' },
    python: { type: 'string' },
    exitCode: { type: 'integer' },
    stdout: { type: 'string' },
    stderr: { type: 'string' },
    error: { type: 'string' },
  },
})

/**
 * 渲染工具结果的一行摘要。
 *
 * @param {Record<string, unknown>} value
 * @returns {string}
 */
export function renderResult(value) {
  if (value.status === 'failed') {
    return `sprite_stack failed: ${String(value.error ?? 'unknown error')}`
  }
  const size = value.width !== undefined && value.height !== undefined
    ? ` (${value.width}x${value.height})`
    : ''
  const parts = [`sprite_stack ok: ${String(value.sliceCount ?? '?')} slices${size}`]
  if (typeof value.slicesPath === 'string') parts.push(`slices: ${value.slicesPath}`)
  if (typeof value.checkPath === 'string') parts.push(`check: ${value.checkPath}`)
  if (typeof value.viewerPath === 'string') parts.push(`viewer: ${value.viewerPath}`)
  parts.push('Look at check.png and the 360° viewer before shipping; never ship a stack you have not rendered.')
  return parts.join('\n')
}

/**
 * 构造 sprite_stack 工具定义。
 *
 * @param {{ pythonPath: string, maxSlices: number }} config
 */
function makeTool(config) {
  return {
    name: 'sprite_stack',
    description:
      'Turn four orthographic pixel-art views (top, side, front, back) into a sprite-stacking slice strip you can spin. '
      + 'Runs the bundled views_to_slices.py: carves a visual hull, removes the background, quantizes to one shared palette, '
      + 'writes slices.png plus an optional check.png (4 views + 8-angle seam sweep + 1:1 delivery tiles) and a standalone '
      + 'viewer.html (turntable, scene, slice scan, exploded, play, 16-direction PNG export). '
      + 'Use when asked to make a rotatable pixel-art car/tree/prop, sprite stacking, fake 3D pixel art, or a pixel turntable. '
      + 'The sheet must follow the pixel contract: one shared projection, one base cell, one palette, zero anti-aliasing. '
      + 'Read the check.png and the 360° viewer before calling the result shippable.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        sheet: {
          type: 'string',
          description: 'Absolute path to the four-view PNG (1x4 row: TOP, SIDE, FRONT, BACK on flat background).',
        },
        out: {
          type: 'string',
          description: 'Output slice-strip PNG path. Defaults to <sheet>_slices.png next to the input.',
        },
        slices: {
          type: 'integer',
          description: 'Layer count: 15-20 chunky, 32-48 detailed, 0 keeps native height. Defaults to 36.',
        },
        round: {
          type: 'boolean',
          description: 'Clip each slice to an ellipse (towers, balloons, pots, bottles). Leave off for boxes, fins, wings.',
        },
        sideNose: {
          type: 'string',
          enum: ['left', 'right'],
          description: 'Which way the SIDE view faces. Defaults to left.',
        },
        topNose: {
          type: 'string',
          enum: ['auto', 'up', 'down'],
          description: 'TOP-view nose direction. Auto reads car cabins; pass down for non-vehicles.',
        },
        shade: {
          type: 'number',
          description: 'Per-slice shading amount (0-0.5). 0.12-0.15 richly shaded, 0.25 flat views, 0 none. Default 0.2.',
        },
        colours: {
          type: 'integer',
          description: 'Shared palette size; 0 keeps every colour. Default 24.',
        },
        preview: {
          type: 'boolean',
          description: 'Write check.png (default true). Keep it on: the 4-view gate is the acceptance test.',
        },
        html: {
          type: 'boolean',
          description: 'Write viewer.html (default true). Keep it on: the 360° sweep is the acceptance test.',
        },
        normals: {
          type: 'string',
          description: 'Optional path for a matching normal-map slice strip (real-time directional lighting).',
        },
        emissive: {
          type: 'string',
          description: 'Optional path for an auto-detected emissive mask strip (headlights, screens, neon).',
        },
      },
    },
    output: {
      schema: SPRITE_STACK_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: renderResult(value) }],
    },
    async execute(args, exec) {
      return carve(args, config, exec?.signal)
    },
  }
}

/**
 * 注册随包 skill。同名运行时 skill 已存在时跳过（用户目录的版本继续生效）。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ skill: boolean }} config
 */
function registerSkill(ctx, config) {
  if (!config.skill) return
  try {
    const raw = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8')
    const { frontmatter, body } = parseFrontmatter(raw)
    const skillName = frontmatter.name || 'sprite-stacking'
    ctx.effect(() => ctx.skills.register({
      name: skillName,
      description: frontmatter.description
        || 'Sprite stacking: carve four orthographic views into a rotatable fake-3D slice strip.',
      content: body,
      path: join(SKILL_DIR, 'SKILL.md'),
      resourceBase: { kind: 'directory', path: SKILL_DIR },
      invocation: { modelInvocable: true, userInvocable: true },
      source: 'runtime',
    }), 'sprite-stack: skill')
  } catch (error) {
    const logger = typeof ctx.get === 'function' ? ctx.get('logger') : undefined
    logger?.warn?.(`[sprite-stack] skill registration skipped: ${error?.message ?? error}`)
  }
}

/**
 * 读取 JSON 请求体。
 *
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<Record<string, unknown>>}
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 2_000_000) {
        reject(new Error('request body too large'))
        req.destroy()
      }
    })
    req.on('end', () => {
      try {
        const parsed = raw.trim() === '' ? {} : JSON.parse(raw)
        resolve(parsed !== null && typeof parsed === 'object' ? parsed : {})
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
function writeJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

/**
 * 请求是否来自本机回环。写路径会读用户文件，非回环一律拒绝。
 *
 * @param {import('node:http').IncomingMessage} req
 * @returns {boolean}
 */
function isLoopbackRequest(req) {
  const address = req.socket?.remoteAddress ?? ''
  return address === '127.0.0.1'
    || address === '::1'
    || address.startsWith('::ffff:127.')
}

/**
 * 注册 /api/sprite-stack 路由（仅当 webServer 服务存在）。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ pythonPath: string, maxSlices: number }} config
 */
function registerRoutes(ctx, config) {
  // webServer 是可选服务：用 ctx.get 探测，不写进 inject，避免没有 Web 面的
  // profile（headless/sdk）因硬依赖而无法激活。
  const webServer = typeof ctx.get === 'function' ? ctx.get('webServer') : undefined
  if (typeof webServer?.register !== 'function') return
  const routes = [
    {
      kind: 'exact',
      path: '/api/sprite-stack/health',
      handler: async (req, res) => {
        if (!isLoopbackRequest(req)) return writeJson(res, 403, { error: 'loopback only' })
        writeJson(res, 200, {
          ok: true,
          name,
          python: resolvePython(config),
          skillDir: SKILL_DIR,
        })
      },
    },
    {
      kind: 'exact',
      path: '/api/sprite-stack/carve',
      handler: async (req, res) => {
        if (!isLoopbackRequest(req)) return writeJson(res, 403, { error: 'loopback only' })
        try {
          const body = await readJsonBody(req)
          const value = await carve(body, config, undefined)
          writeJson(res, value.status === 'completed' ? 200 : 400, value)
        } catch (error) {
          writeJson(res, 500, { status: 'failed', error: String(error?.message ?? error) })
        }
      },
    },
    {
      kind: 'exact',
      path: '/api/sprite-stack/file',
      handler: async (req, res) => {
        if (!isLoopbackRequest(req)) return writeJson(res, 403, { error: 'loopback only' })
        try {
          const url = new URL(req.url ?? '/', 'http://x')
          const filePath = url.searchParams.get('path') ?? ''
          if (filePath === '' || !existsSync(filePath)) return writeJson(res, 404, { error: 'not found' })
          const extension = extname(filePath).toLowerCase()
          const types = {
            '.png': 'image/png',
            '.html': 'text/html; charset=utf-8',
            '.json': 'application/json; charset=utf-8',
          }
          const contentType = types[extension]
          if (contentType === undefined) return writeJson(res, 403, { error: 'unsupported file type' })
          const data = readFileSync(filePath)
          res.writeHead(200, {
            'content-type': contentType,
            'cache-control': 'no-store',
            'content-length': data.length,
          })
          res.end(data)
        } catch (error) {
          writeJson(res, 500, { error: String(error?.message ?? error) })
        }
      },
    },
  ]
  ctx.effect(() => {
    const disposers = routes.map((route) => webServer.register(route))
    return () => {
      for (const dispose of disposers) dispose()
    }
  }, 'sprite-stack: routes')
}

/**
 * 挂载工具、skill 与 UI 路由。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {object} [rawConfig]
 */
export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)
  if (config.tool) {
    ctx.effect(() => ctx.tools.register(makeTool(config)), 'sprite-stack: tool')
  }
  registerSkill(ctx, config)
  if (config.ui) registerRoutes(ctx, config)
}
