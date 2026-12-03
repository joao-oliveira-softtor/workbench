// Estruturador de goals: a ferramenta goal_fill confere o texto que a skill workbench:goal montou e o mod o põe no campo
// de digitação como `/goal <texto>`. Puro: sem `$`.

import { settle } from './model'

export const GOAL_PREFIX = '/goal '
// A doc do /goal diz "até 4.000 caracteres" sem dizer a unidade, e um texto de 3.495 caracteres (3.543 bytes) foi recusado
// em 29/11/2026. Por isso o teto é em bytes UTF-8, a unidade mais apertada, contando o prefixo.
export const GOAL_MAX_BYTES = 3500

const GOAL_TOOL_NAME = 'goal_fill'
export const GOAL_TOOL = `mcp__workbench__${GOAL_TOOL_NAME}`
export const GOAL_TOOL_DEF = {
  name: GOAL_TOOL_NAME,
  description: `Entrega o /goal quando o turno acabar: o workbench pergunta ao usuário se o goal começa numa sessão limpa e, sem limpar, põe o /goal no campo de digitação. Recebe o texto do goal, sem o /goal, até ${GOAL_MAX_BYTES} bytes com o prefixo.`,
  inputSchema: {
    type: 'object',
    properties: { text: { type: 'string', description: 'Texto do goal, sem o /goal' } },
    required: ['text'],
    additionalProperties: false,
  },
  isDeferred: false as const,
}

export type GoalFill = { kind: 'ok'; text: string; bytes: number } | { kind: 'refused'; reason: string }

const refused = (why: string): GoalFill => ({ kind: 'refused', reason: `goal_fill: ${why}` })

// Lê só o `text` do evento plano do tool.call (`tool`, `tool_use_id` e os argumentos lado a lado). Subagente não escreve no
// campo: texto vindo de conteúdo lido por um agente não chega ao prompt do usuário por aqui.
export function goalFillOf(call: unknown): GoalFill {
  if (typeof call !== 'object' || call === null) return refused('chamada sem argumentos')
  if (Reflect.get(call, 'agentId') !== undefined) return refused('só a conversa principal pode escrever no campo')
  const raw: unknown = Reflect.get(call, 'text')
  if (typeof raw !== 'string') return refused('falta o texto do goal')
  const text = raw.trim()
  if (text === '') return refused('o texto do goal está vazio')
  if (text.startsWith('/')) return refused('mande o texto sem o /goal')
  const full = GOAL_PREFIX + text
  const bytes = new TextEncoder().encode(full).length
  if (bytes > GOAL_MAX_BYTES) return refused(`${bytes} bytes com o /goal; o teto é ${GOAL_MAX_BYTES}, corte ${bytes - GOAL_MAX_BYTES}`)
  return { kind: 'ok', text: full, bytes }
}

// Botão Goal: a intenção digitada no campo vira `/workbench:goal <intenção>`. Só um `/workbench:goal` no começo, seguido de
// espaço ou do fim, sai (clique duplo); qualquer outro texto que começa com `/` é um comando que o botão não embrulha.
export const GOAL_COMMAND = '/workbench:goal'
const GOAL_COMMAND_HEAD = /^\/workbench:goal(?=\s|$)/

export type GoalCommand = { kind: 'ok'; text: string } | { kind: 'empty' } | { kind: 'command' }

export function goalCommandOf(box: string): GoalCommand {
  const intent = box.trim().replace(GOAL_COMMAND_HEAD, '').trim()
  if (intent === '') return { kind: 'empty' }
  if (intent.startsWith('/')) return { kind: 'command' }
  return { kind: 'ok', text: `${GOAL_COMMAND} ${intent}` }
}

// Sessão limpa: antes de o /goal ir para o campo, o mod pergunta se o usuário quer limpar a conversa e começar o goal nela.
const GOAL_ASK_PREVIEW = 120

// A pergunta mostra o começo do goal: quem escolhe limpar e começar não revisa o texto no campo, então vê aqui o que roda.
export function goalCleanAskOf(full: string): string {
  const text = full.slice(GOAL_PREFIX.length).replace(/\s+/g, ' ')
  const shown = text.length > GOAL_ASK_PREVIEW ? `${text.slice(0, GOAL_ASK_PREVIEW)}…` : text
  return `Começar numa sessão limpa o goal "${shown}"?`
}
export const GOAL_CLEAN = 'Limpar e começar'
export const GOAL_KEEP = 'Manter a conversa'

// O que a sessão limpa precisa do engine; o register.tsx liga cada um ao `$`, os testes a um registro.
export type GoalCleanDeps = {
  ask: () => Promise<string>
  isTurnRunning: () => boolean
  clear: () => Promise<{ skip?: string }>
  run: (args: string) => Promise<unknown>
}

// null = a conversa foi limpa e o /goal rodou; '' = o usuário manteve a conversa; texto = o que falhou (quem chama põe o
// /goal no campo nos dois últimos). Pergunta dispensada, resposta livre e sessão sem terminal (o ask rejeita) valem como
// manter. `full` é o texto com o `/goal `; o comando recebe só o que vem depois.
export async function goalCleanStart(full: string, deps: GoalCleanDeps): Promise<string | null> {
  const answer = await settle(deps.ask)
  if (!answer.ok || answer.value !== GOAL_CLEAN) return ''
  if (deps.isTurnRunning()) return 'Um turno começou e a conversa não foi limpa'
  const cleared = await settle(deps.clear)
  const skip = cleared.ok ? cleared.value.skip : cleared.error
  if (skip !== undefined) return `A conversa não foi limpa (${skip})`
  const ran = await settle(() => deps.run(full.slice(GOAL_PREFIX.length)))
  return ran.ok ? null : `A conversa foi limpa, mas o /goal não rodou (${ran.error})`
}
