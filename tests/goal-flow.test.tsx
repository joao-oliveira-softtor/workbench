import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { GOAL_TOOL } from '../hooks/goal'

// A ferramenta goal_fill pelo engine: registro no session.start, a chamada pelo tool.call sem filtro do mod, e o timer de
// 3 s que escreve no campo com o turno parado. Os stubs copiam os do plan-flow.test.tsx.
type Over = { typed?: string; isFilled?: boolean }

async function boot($: Engine, on: On, over: Over = {}) {
  const clock = mock.clock(on)
  mock.store(on)
  // `typeAfterRead`: o usuário digita logo depois da próxima leitura do campo, antes da escrita do mod.
  const box = { text: over.typed ?? '', typeAfterRead: null as string | null }
  const log = { fills: [] as string[], toasts: [] as string[], logs: [] as string[], tools: [] as string[] }
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('agent.register', (_$, e) => ({ value: { agent: e.name } }))
  on('tool.register', (_$, e) => {
    log.tools.push(e.name)
    return { value: { tool: `mcp__workbench__${e.name}` } }
  })
  on('ui.log', (_$, e) => {
    log.logs.push(e.text)
    return { value: undefined }
  })
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', (_$, e) => {
    log.toasts.push(e.text)
    return { value: undefined }
  })
  on('prompt.read', () => {
    const value = { text: box.text, cursor: box.text.length }
    if (box.typeAfterRead !== null) {
      box.text = box.typeAfterRead
      box.typeAfterRead = null
    }
    return { value }
  })
  on('prompt.fill', (_$, e) => {
    log.fills.push(e.text)
    const isFilled = over.isFilled !== false
    if (isFilled) box.text = e.mode === 'append' ? box.text + e.text : e.text
    return { isFilled }
  })
  on('turn.start', (_$, e) => ({ turnId: e.turnId, kind: 'engine' as const, ref: 1 }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  await $.session.start({ cwd: '/repo', surface: null, isInteractive: true })
  return { clock, log, box }
}

const tick = (t: { clock: { advance: (ms: number) => unknown } }) => t.clock.advance(3_100)

// Com uma ferramenta MCP o tipo de `$.tool.call` estoura o tsc: a chamada vai pelo Reflect.get, como no qa-flow.test.tsx.
async function callTool($: Engine, args: object): Promise<string> {
  const tool: object = $.tool
  const call = Reflect.get(tool, 'call')
  return JSON.stringify(await call.call(tool, { tool_use_id: 'u1', ...args }))
}
const fill = ($: Engine, text: string, extra: object = {}) => callTool($, { tool: GOAL_TOOL, text, ...extra })
const mainStart = ($: Engine) => $.turn.start({ text: 'pedido', turnId: 't1' })
const mainEnd = ($: Engine) => $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })

describe('goal_fill', () => {
  test('o session.start registra a ferramenta goal_fill', async ($, on) => {
    const t = await boot($, on)
    expect(t.log.tools).toContain('goal_fill')
  })

  test('aceita, responde em texto com os bytes e escreve o /goal no campo vazio no tique seguinte', async ($, on) => {
    const t = await boot($, on)
    const reply = await fill($, 'fechar as PRs')
    expect(JSON.parse(reply).result).toBe('Fica no campo de digitação quando o turno acabar (19 bytes com o /goal).')
    expect(t.log.fills).toEqual([])
    await tick(t)
    expect(t.log.fills).toEqual(['/goal fechar as PRs'])
  })

  test('com o turno rodando espera o fim do turno para escrever', async ($, on) => {
    const t = await boot($, on)
    await mainStart($)
    await fill($, 'x')
    await tick(t)
    expect(t.log.fills).toEqual([])
    await mainEnd($)
    await tick(t)
    expect(t.log.fills).toEqual(['/goal x'])
  })

  test('escreve uma vez só, mesmo com o timer girando de novo', async ($, on) => {
    const t = await boot($, on)
    await fill($, 'x')
    await tick(t)
    t.box.text = ''
    await tick(t)
    expect(t.log.fills).toHaveLength(1)
  })

  test('recusada: devolve deny com o motivo e não escreve nada', async ($, on) => {
    const t = await boot($, on)
    expect(await fill($, '/goal x')).toContain('mande o texto sem o /goal')
    expect(await fill($, 'x', { agentId: 'a1' })).toContain('só a conversa principal')
    await tick(t)
    expect(t.log.fills).toEqual([])
  })

  test('campo ocupado: não sobrescreve, avisa uma vez e escreve quando o campo esvazia', async ($, on) => {
    const t = await boot($, on, { typed: 'o que eu estava escrevendo' })
    await fill($, 'x')
    await tick(t)
    await tick(t)
    expect(t.log.fills).toEqual([])
    expect(t.box.text).toBe('o que eu estava escrevendo')
    expect(t.log.toasts.filter(m => m.includes('espera o campo'))).toHaveLength(1)
    t.box.text = ''
    await tick(t)
    expect(t.log.fills).toEqual(['/goal x'])
  })

  test('o que o usuário digita entre a leitura e a escrita não é apagado', async ($, on) => {
    const t = await boot($, on)
    await fill($, 'x')
    t.box.typeAfterRead = 'abc'
    await tick(t)
    expect(t.box.text).toBe('abc/goal x')
  })

  test('duas chamadas antes do tique: vale a última', async ($, on) => {
    const t = await boot($, on)
    await fill($, 'primeiro')
    await fill($, 'segundo')
    await tick(t)
    expect(t.log.fills).toEqual(['/goal segundo'])
  })

  test('campo que não aceita o texto (diálogo aberto): avisa e loga', async ($, on) => {
    const t = await boot($, on, { isFilled: false })
    await fill($, 'x')
    await tick(t)
    expect(t.log.toasts.some(m => m.includes('não coube no campo'))).toBe(true)
    expect(t.log.logs).toContain('workbench: /goal\n/goal x')
  })

  test('o qa_auth (sem QA ligado) e outra ferramenta continuam passando pelo mesmo hook', async ($, on) => {
    on('tool.call', (_$, e, next) => {
      const call: object = e
      return Reflect.get(call, 'tool') === 'mcp__outro__x' ? { result: 'r', text: 'resposta-x' } : next(e)
    })
    await boot($, on)
    expect(await callTool($, { tool: 'mcp__outro__x', a: 1 })).toContain('resposta-x')
    expect(await callTool($, { tool: 'mcp__workbench__qa_auth', profile: 'admin' })).toContain('não está num repositório git')
  })
})
