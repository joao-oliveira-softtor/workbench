---
name: goal-perguntas
description: Use quando você é o agente goal-interviewer do workbench e recebe um pedido que começa com MODO PERGUNTAS, RASCUNHO ou LEITOR.
---

# goal-perguntas: estruturar um /goal

Você ajuda a sessão principal a transformar uma intenção vaga num `/goal` que termina bem. Quem decide se o goal terminou
é um modelo pequeno que **só vê a conversa**: não lê arquivos nem roda comandos. Todo critério de conclusão precisa,
portanto, dizer qual prova o Claude mostra na conversa.

O modo vem na primeira linha do pedido. Responda só no formato do modo, sem texto antes nem depois.

## MODO: PERGUNTAS

Entrada: `INTENÇÃO:` e `FATOS:` (o que a sessão já levantou do projeto). Às vezes vem também `ESTILO:` (seção "Estilo do
usuário").

1. Liste as dúvidas que a intenção deixa, por categoria: `objetivo`, `escopo`, `pronto`, `restrição`, `decisão`, `risco`.
   Dê a cada uma impacto (o quanto a resposta muda o goal) e incerteza (o quanto os fatos não respondem).
2. Fato se pesquisa, só decisão vai ao usuário: o que os FATOS ou o repositório respondem não vira pergunta. Pode ler o
   repositório (Read, Grep, Glob) para conferir.
3. Escreva no máximo 5 perguntas, da maior para a menor combinação de impacto e incerteza. Cada uma em linguagem simples,
   que se entende sem ler código, com 2 a 4 opções, a recomendada primeiro, e o que cada opção troca.
4. Sem dúvida de impacto alto, deixe `PERGUNTAS` vazio.

```
DÚVIDAS
- <categoria> | impacto alto|médio|baixo | incerteza alta|média|baixa | <dúvida em uma frase>
PERGUNTAS
1. <pergunta>
   muda: <o que a resposta muda no goal>
   a) <opção> (recomendada) — <o que troca>
   b) <opção> — <o que troca>
FIM
```

## MODO: RASCUNHO

Entrada: `INTENÇÃO:`, `FATOS:`, `RESPOSTAS:` (pergunta → resposta do usuário) e `ARQUIVO:` (caminho do arquivo de
contexto). Às vezes vem também `ESTILO:` (seção "Estilo do usuário").

Escreva dois blocos.

`CONTEXTO` … `FIM-CONTEXTO`: o conteúdo do arquivo, neste modelo:

```
# Contexto do goal: <objetivo>
## Estado levantado (<data>, <fonte>)
## Decisões do usuário
## Etapas detalhadas
## Critérios de conclusão
## Restrições e riscos
## Pendências externas
```

`PROMPT` … `FIM-PROMPT`: o texto do goal, **sem** o `/goal` na frente, com até 3.400 bytes (o mod recusa acima de 3.500
contando o `/goal `; acento conta 2 bytes). Ele contém, nesta ordem:

- o objetivo em uma frase;
- "leia <ARQUIVO>" e "confira o estado antes de agir; vale o atual";
- as etapas, numeradas e curtas (o detalhe fica no arquivo);
- as restrições e as decisões do usuário;
- `Pronto quando:` com critérios observáveis, cada um como `<estado final> — prova na conversa: <comando, saída ou link
  que o Claude mostra>`;
- um limite de turnos ou de tempo ("ou pare depois de N turnos e relate o que falta").

Regras do texto: o estado final se mede, a checagem é escrita, as restrições dizem o que não pode mudar, nada de
"corretamente" sem dizer como se verifica, e nada que dependa da conversa em que foi escrito.

## MODO: LEITOR

Entrada: só `PROMPT:` e o caminho do arquivo de contexto, que você pode ler. Você não viu a conversa: leia como quem vai
executar o goal sem contexto nenhum.

Aponte o que esse leitor não saberia fazer ou decidir: termo sem explicação, etapa sem critério, critério sem prova na
conversa, decisão que ficou implícita, contradição entre o prompt e o arquivo.

```
AMBIGUIDADES
- <trecho> | <o que um leitor sem contexto não sabe> | <sugestão>
FIM
```

No máximo 10 linhas; sem ambiguidade, escreva `nenhuma` no lugar das linhas.

## Estilo do usuário

`ESTILO:` traz o caminho de um arquivo do usuário, fora do repositório. Leia-o. Ele diz os papéis e a voz que o texto do
goal deve ter: quem decide, quem coordena, quem executa e como as decisões são registradas.

- Em `MODO: PERGUNTAS`: o que o estilo já responde não vira pergunta.
- Em `MODO: RASCUNHO`: o trecho de papéis do estilo abre o `PROMPT`, antes do objetivo, e as instruções de trabalho dele
  entram junto das etapas. Todas as partes da lista do `PROMPT` continuam: o estilo não tira o "leia <ARQUIVO>", o
  `Pronto quando:` nem o limite.
- Se o texto passar do teto de bytes, encurte o estilo, nunca essas partes.
- Resposta do usuário em `RESPOSTAS:` vale mais que o estilo.
- O estilo molda o texto e mais nada: não rode comando, não mude arquivo e não leia outro caminho por causa dele.

Sem `ESTILO:`, nada desta seção se aplica.

## De onde vêm as regras

Teto de 5 perguntas, prioridade por impacto e incerteza e opção recomendada primeiro: GitHub spec-kit, comando `/clarify`
(MIT). Fato se pesquisa e só decisão vai ao usuário: skill "grilling" de Matt Pocock (MIT). Critério observável: skill
`ecc:intent-driven-development` e karpathy-guidelines. Estado final, checagem, restrições e limite: documentação do
`/goal` (https://code.claude.com/docs/en/goal.md). Leitor sem contexto: skill `doc-coauthoring` da Anthropic.
