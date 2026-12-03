import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { GOAL_TOOL } from '../hooks/goal'

// A ferramenta goal_fill pelo engine: registro no session.start, a chamada pelo tool.call sem filtro do mod, e o timer de
// 3 s que escreve no campo com o turno parado. Os stubs copiam os do plan-flow.test.tsx.
// `ask`: a resposta à pergunta da sessão limpa (padrão: manter). `onAsk`: algo que acontece enquanto a pergunta está aberta.
type Over = { typed?: string; isFilled?: boolean; ask?: string; onAsk?: () => Promise<unknown> }

// A pergunta para o goal `x`, o texto dos testes da sessão limpa.
const ASK = 'Começar numa sessão limpa o goal "x"?'

async function boot($: Engine, on: On, over: Over = {}) {
  const clock = mock.clock(on)
  mock.store(on)
  // `typeAfterRead`: o usuário digita logo depois da próxima leitura do campo, antes da escrita do mod.
  const box = { text: over.typed ?? '', typeAfterRead: null as string | null }
  const log = { fills: [] as string[], toasts: [] as string[], logs: [] as string[], tools: [] as string[], asks: [] as string[], loads: [] as unknown[] }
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
  // Um hook só (o harness recusa dois): a pergunta do `$.ui.ask` chega como AskUserQuestion; `mcp__outro__x` é a ferramenta
  // de fora do teste do qa_auth.
  on('tool.call', async (_$, e, next) => {
    const call: object = e
    const tool: unknown = Reflect.get(call, 'tool')
    if (tool === 'mcp__outro__x') return { result: 'r', text: 'resposta-x' }
    if (tool !== 'AskUserQuestion') return next(e)
    const questions: unknown = Reflect.get(call, 'questions')
    const question = Array.isArray(questions) ? String(Reflect.get(questions[0], 'question')) : ''
    log.asks.push(question)
    await over.onAsk?.()
    const answer = over.ask ?? 'Manter a conversa'
    return { result: { questions, answers: { [question]: answer } }, text: answer }
  })
  // O harness não deixa o teste dizer que a troca deu certo (o `{ id }` é só do núcleo): aqui ela é sempre recusada, e o
  // caminho que limpa e roda o /goal está nos testes puros do goalCleanStart (goal.test.ts).
  on('session.load', (_$, e) => {
    log.loads.push(e.messages)
    return { skip: 'em espera' }
  })
  on('turn.start', (_$, e) => ({ turnId: e.turnId, kind: 'engine' as const, ref: 1 }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  await $.session.start({ cwd: '/repo', surface: null, isInteractive: true })
  return { clock, log, box }
}

const BAND = {
  plugin: 'workbench',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 5 }, view: {} },
} as const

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
    expect(JSON.parse(reply).result).toBe(
      'Aceito (19 bytes com o /goal). Quando o turno acabar, o workbench pergunta ao usuário se o goal começa numa sessão limpa; sem limpar, o /goal fica no campo de digitação.',
    )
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
    await boot($, on)
    expect(await callTool($, { tool: 'mcp__outro__x', a: 1 })).toContain('resposta-x')
    expect(await callTool($, { tool: 'mcp__workbench__qa_auth', profile: 'admin' })).toContain('não está num repositório git')
  })
})

describe('goal em sessão limpa', () => {
  const CLEAN = 'Limpar e começar'

  test('manter a conversa: pergunta uma vez e o /goal vai para o campo, sem limpar nem enviar', async ($, on) => {
    const t = await boot($, on)
    await fill($, 'x')
    await tick(t)
    await tick(t)
    expect(t.log.asks).toEqual([ASK])
    expect(t.log.fills).toEqual(['/goal x'])
    expect(t.log.loads).toEqual([])
  })

  test('resposta livre (Outro) vale como manter', async ($, on) => {
    const t = await boot($, on, { ask: 'talvez' })
    await fill($, 'x')
    await tick(t)
    expect(t.log.loads).toEqual([])
    expect(t.log.fills).toEqual(['/goal x'])
  })

  test('limpar e começar pede a conversa vazia; recusada, avisa o motivo e o /goal fica no campo', async ($, on) => {
    const t = await boot($, on, { ask: CLEAN })
    await fill($, 'x')
    await tick(t)
    await tick(t)
    expect(t.log.loads).toEqual([[]])
    expect(t.log.logs).toEqual(['workbench: /goal\n/goal x'])
    expect(t.log.fills).toEqual(['/goal x'])
    expect(t.log.toasts).toEqual(['A conversa não foi limpa (em espera): o /goal vai para o campo'])
  })

  test('um turno começa enquanto a pergunta está aberta: não limpa, e o /goal fica no campo', async ($, on) => {
    const t = await boot($, on, { ask: CLEAN, onAsk: () => mainStart($) })
    await fill($, 'x')
    await tick(t)
    expect(t.log.loads).toEqual([])
    expect(t.log.fills).toEqual(['/goal x'])
    expect(t.log.toasts).toEqual(['Um turno começou e a conversa não foi limpa: o /goal vai para o campo'])
  })

  test('campo ocupado: só pergunta quando o campo esvazia', async ($, on) => {
    const t = await boot($, on, { typed: 'rascunho', ask: CLEAN })
    await fill($, 'x')
    await tick(t)
    expect(t.log.asks).toEqual([])
    t.box.text = ''
    await tick(t)
    expect(t.log.asks).toEqual([ASK])
  })
})

describe('botão Goal na faixa', () => {
  const press = async ($: Engine) => (await $.ui.mount(BAND)).press({ key: 'goal' })

  test('aparece na faixa com o texto Goal', async ($, on) => {
    await boot($, on)
    const ui = await $.ui.mount(BAND)
    expect((await ui.find({ type: 'Button', key: 'goal' }))?.text).toBe('Goal')
  })

  test('o clique só enfileira; o tique troca a intenção por /workbench:goal <intenção>, uma vez só', async ($, on) => {
    const t = await boot($, on, { typed: 'fechar as PRs' })
    await press($)
    expect(t.log.fills).toEqual([])
    await tick(t)
    await tick(t)
    expect(t.log.fills).toEqual(['/workbench:goal fechar as PRs'])
  })

  test('escreve mesmo com o turno rodando', async ($, on) => {
    const t = await boot($, on, { typed: 'x' })
    await mainStart($)
    await press($)
    await tick(t)
    expect(t.log.fills).toEqual(['/workbench:goal x'])
  })

  test('campo vazio ou com outro comando: avisa e não escreve', async ($, on) => {
    const t = await boot($, on)
    await press($)
    await tick(t)
    t.box.text = '/plan y'
    await press($)
    await tick(t)
    expect(t.log.fills).toEqual([])
    expect(t.log.toasts.some(m => m.includes('Escreva a intenção'))).toBe(true)
    expect(t.log.toasts.some(m => m.includes('já tem um comando'))).toBe(true)
  })

  test('com um /goal do goal_fill esperando o campo, o botão não mexe nele', async ($, on) => {
    const t = await boot($, on, { typed: 'rascunho meu' })
    await fill($, 'g')
    await press($)
    await tick(t)
    expect(t.log.fills).toEqual([])
    expect(t.box.text).toBe('rascunho meu')
    expect(t.log.toasts.some(m => m.includes('Há um /goal esperando'))).toBe(true)
  })

  test('o usuário editou o campo entre a leitura e a escrita: desiste e avisa', async ($, on) => {
    const t = await boot($, on, { typed: 'x' })
    await press($)
    t.box.typeAfterRead = 'x e mais'
    await tick(t)
    expect(t.log.fills).toEqual([])
    expect(t.log.toasts.some(m => m.includes('Você editou o campo'))).toBe(true)
  })

  test('campo que não aceita o texto (diálogo aberto): avisa', async ($, on) => {
    const t = await boot($, on, { typed: 'x', isFilled: false })
    await press($)
    await tick(t)
    expect(t.log.toasts.some(m => m.includes('digite /workbench:goal'))).toBe(true)
  })
})
