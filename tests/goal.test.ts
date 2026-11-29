import { describe, expect, test } from 'claude-code/testing'

import { GOAL_MAX_BYTES, GOAL_PREFIX, goalCommandOf, goalFillOf } from '../hooks/goal'

// O evento do tool.call é plano: o nome da ferramenta, o id e os argumentos lado a lado.
const call = (extra: object) => ({ tool: 'mcp__workbench__goal_fill', tool_use_id: 'u1', ...extra })
const ascii = (n: number) => 'a'.repeat(n)

describe('goalFillOf', () => {
  test('aceita o texto, põe o /goal na frente e conta os bytes com o prefixo', () => {
    expect(goalFillOf(call({ text: 'fechar as PRs' }))).toEqual({ kind: 'ok', text: '/goal fechar as PRs', bytes: 19 })
  })

  test('tira os espaços das pontas antes de contar e de checar a barra', () => {
    expect(goalFillOf(call({ text: '  \n fechar ' }))).toEqual({ kind: 'ok', text: '/goal fechar', bytes: 12 })
    expect(goalFillOf(call({ text: '  /goal x' })).kind).toBe('refused')
  })

  test('acento conta 2 bytes', () => {
    expect(goalFillOf(call({ text: 'ç' }))).toEqual({ kind: 'ok', text: '/goal ç', bytes: 8 })
  })

  test('o teto é de 3.500 bytes com o prefixo', () => {
    const fits = GOAL_MAX_BYTES - GOAL_PREFIX.length
    expect(goalFillOf(call({ text: ascii(fits) })).kind).toBe('ok')
    expect(goalFillOf(call({ text: ascii(fits + 1) }))).toEqual({
      kind: 'refused',
      reason: 'goal_fill: 3501 bytes com o /goal; o teto é 3500, corte 1',
    })
  })

  // O texto que o /goal recusou em 29/11/2026: 3.495 caracteres, 3.543 bytes.
  test('recusa o texto de 3.495 caracteres que o /goal recusou', () => {
    const text = 'ç'.repeat(48) + ascii(3447)
    expect([...text]).toHaveLength(3495)
    expect(goalFillOf(call({ text }))).toEqual({ kind: 'refused', reason: 'goal_fill: 3549 bytes com o /goal; o teto é 3500, corte 49' })
  })

  test('só a conversa principal: chamada de subagente é recusada', () => {
    expect(goalFillOf(call({ text: 'x', agentId: 'a1' }))).toEqual({ kind: 'refused', reason: 'goal_fill: só a conversa principal pode escrever no campo' })
  })

  test('recusa texto ausente, que não é texto, vazio e começando com barra', () => {
    const reasons = [call({}), call({ text: 3 }), call({ text: '   ' }), call({ text: '/plan x' }), null, 'x'].map(c => goalFillOf(c))
    expect(reasons.map(r => r.kind)).toEqual(['refused', 'refused', 'refused', 'refused', 'refused', 'refused'])
    expect(goalFillOf(call({ text: '' }))).toEqual({ kind: 'refused', reason: 'goal_fill: o texto do goal está vazio' })
    expect(goalFillOf(call({ text: '/x' }))).toEqual({ kind: 'refused', reason: 'goal_fill: mande o texto sem o /goal' })
  })
})

describe('goalCommandOf (botão Goal)', () => {
  test('a intenção do campo vira /workbench:goal <intenção>, sem os espaços das pontas e com as quebras de linha do meio', () => {
    expect(goalCommandOf('  fechar as PRs\ne limpar  ')).toEqual({ kind: 'ok', text: '/workbench:goal fechar as PRs\ne limpar' })
  })

  test('clique duplo não duplica o comando', () => {
    expect(goalCommandOf('/workbench:goal fechar')).toEqual({ kind: 'ok', text: '/workbench:goal fechar' })
  })

  test('campo vazio, só espaços ou só o comando: falta a intenção', () => {
    expect(['', '   ', '/workbench:goal', '/workbench:goal   '].map(goalCommandOf)).toEqual([{ kind: 'empty' }, { kind: 'empty' }, { kind: 'empty' }, { kind: 'empty' }])
  })

  test('outro comando no campo não é embrulhado', () => {
    expect(['/goal x', '/plan x', '/workbench:goalx', ' /egm:egm-review y'].map(goalCommandOf)).toEqual([
      { kind: 'command' },
      { kind: 'command' },
      { kind: 'command' },
      { kind: 'command' },
    ])
  })
})
