import assert from 'node:assert/strict'
import { apply, name, normalizeConfig, parseFrontmatter, renderResult, resolvePython } from '../index.js'

/** 最小假 ctx：记录注册物，模拟 Cordis effect。 */
const registered = { tools: [], skills: [], routes: [] }
const effects = []
const warnings = []

const ctx = {
  effect(callback) {
    const disposer = callback()
    effects.push(disposer)
    return () => {}
  },
  tools: {
    register(definition) {
      registered.tools.push(definition)
      return () => {}
    },
  },
  skills: {
    register(skill) {
      registered.skills.push(skill)
      return () => {}
    },
  },
  webServer: {
    register(route) {
      registered.routes.push(route)
      return () => {}
    },
  },
  logger: { warn: (message) => warnings.push(String(message)) },
}

apply(ctx, {})

assert.equal(name, 'sprite-stack')
assert.equal(registered.tools.length, 1, 'one tool registered')
assert.equal(registered.tools[0].name, 'sprite_stack')
assert.ok(registered.tools[0].parameters.properties.sheet, 'tool has sheet parameter')
assert.ok(registered.tools[0].output.schema, 'tool has output schema')
assert.equal(registered.skills.length, 1, 'one skill registered')
assert.equal(registered.skills[0].name, 'sprite-stacking')
assert.ok(registered.skills[0].content.includes('Sprite stacking'), 'skill body carries SKILL.md content')
assert.equal(registered.routes.length, 3, 'three routes registered')
assert.ok(registered.routes.every((route) => typeof route.handler === 'function'), 'routes have handlers')

const config = normalizeConfig({ maxSlices: 9999, pythonPath: 42 })
assert.equal(config.maxSlices, 256)
assert.equal(config.pythonPath, '')

const parsed = parseFrontmatter('---\nname: demo\ndescription: hi\n---\nbody')
assert.equal(parsed.frontmatter.name, 'demo')
assert.equal(parsed.body, 'body')

const rendered = renderResult({ status: 'completed', sliceCount: 36, width: 49, height: 95, slicesPath: 'a.png' })
assert.ok(rendered.includes('36 slices'))

const python = resolvePython({ pythonPath: '' })
assert.ok(typeof python === 'string' && python.length > 0)

// 缺 sheet 的调用应返回 failed 而不是抛错。
const missing = await registered.tools[0].execute({ sheet: 'Z:/definitely/not/here.png' }, {})
assert.equal(missing.status, 'failed')

assert.equal(warnings.length, 0)
console.log('smoke ok')
