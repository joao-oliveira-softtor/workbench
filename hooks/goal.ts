// Estruturador de goals: a ferramenta goal_fill confere o texto que a skill workbench:goal montou e o mod o põe no campo
// de digitação como `/goal <texto>`. Puro: sem `$`.

export const GOAL_PREFIX = '/goal '
// A doc do /goal diz "até 4.000 caracteres" sem dizer a unidade, e um texto de 3.495 caracteres (3.543 bytes) foi recusado
// em 29/11/2026. Por isso o teto é em bytes UTF-8, a unidade mais apertada, contando o prefixo.
export const GOAL_MAX_BYTES = 3500

const GOAL_TOOL_NAME = 'goal_fill'
export const GOAL_TOOL = `mcp__workbench__${GOAL_TOOL_NAME}`
export const GOAL_TOOL_DEF = {
  name: GOAL_TOOL_NAME,
  description: `Põe o /goal no campo de digitação quando o turno acabar. Recebe o texto do goal, sem o /goal, até ${GOAL_MAX_BYTES} bytes com o prefixo.`,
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
