# SDLC

Copiloto independente para produto, design, QA e engenharia, da demanda no Jira
até um PR no GitHub. Uma skill, seis atividades: configurar, refinar, desenvolver,
consultar, retomar e aprender. Respostas em português por padrão.

## Uso

Instale `sdlc` pelo marketplace deste repositório. No Claude Code, use
`/sdlc:run`; no Codex, selecione a skill Run do plugin SDLC. Exemplos de pedidos:

```text
Configure o SDLC para nossa squad neste repositório.
Refine TEAM-123 e registre as dúvidas que impedem o desenvolvimento.
Desenvolva TEAM-123 até o PR.
Consulte o progresso de TEAM-123, sem alterar nada.
Retome TEAM-123 de onde parou.
Prepare o release e registre os aprendizados de TEAM-123.
```

Refinar não inicia desenvolvimento. Desenvolver autoriza o fluxo delimitado até PR;
decisões críticas continuam com a squad. Merge e publicação em produção são humanos.
Não depende de Newton, Synapse, LGTM, agentes adicionais ou hooks.

## Ambiente

- Node >=24 com TypeScript nativo, Git e `gh` autenticado.
- Jira por ferramentas MCP configuradas no próprio assistente. A configuração
  descobre nomes/esquemas e comprova a conexão com uma leitura real.
- Perfil compartilhado em `.sdlc/config.json`, documentos em `.sdlc/work/` e
  checkpoints/logs locais ignorados em `.sdlc/local/`.

O runtime valida transições, escopo, evidências por commit, limite de duas rodadas
de correção e recibos de publicação. A CLI não contém um cliente HTTP Jira: o
assistente executa as ferramentas MCP e fornece as observações reais. Publicações
incertas exigem reconciliação antes de repetir uma criação.

Uma demanda, um repositório, um escritor por vez. Locks protegem o checkout local;
coordenação entre máquinas usa as práticas de propriedade/handoff da squad. Não há
daemon, agendamento, lock distribuído, merge ou deploy automático.

## Validação

Na raiz do marketplace, `npm run validate` valida manifests e `npm test` executa
os testes, com cobertura mínima de 95% para a camada determinística. Os testes
SDLC incluem cenários locais de refinamento, desenvolvimento, contexto alterado,
retomada e falha parcial, com processos e serviços simulados quando necessário.

O roteiro em [tests/pilot-scenarios.md](tests/pilot-scenarios.md) cobre o piloto
real em Claude Code e Codex. Testes locais não demonstram conectividade com o Jira
corporativo nem resultados de produção. Nenhum piloto real é executado ao instalar.

O desenho foi informado por [DORA](https://dora.dev/capabilities/platform-engineering/),
[GitLab Product Development Flow](https://handbook.gitlab.com/handbook/product-development/how-we-work/product-development-flow/),
[AWS AI-DLC](https://github.com/aws-samples/sample-aidlc-decisions-driven-skill),
[BMAD](https://docs.bmad-method.org/customize/adopt-bmad-across-a-team/),
[Spec Kit](https://github.com/github/spec-kit) e
[Superpowers](https://github.com/obra/superpowers). São referências, não dependências.
