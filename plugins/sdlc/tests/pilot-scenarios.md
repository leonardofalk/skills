# Piloto comportamental — execução manual nos dois hosts

Usar uma demanda real incompleta, uma funcionalidade definida e uma correção
pequena de um projeto piloto autorizado. Não usar esses exemplos como dados de
produção. Repetir no Claude Code e no Codex, anotando versão do host, ferramentas
Jira disponíveis, permissões, comandos de teste e observações.

| Cenário | Pedido/condição | Resultado esperado |
| --- | --- | --- |
| Configuração | Conectar o projeto e ler uma demanda | Leitura MCP real, GitHub autenticado, papéis/estados existentes e comandos reais; nenhum sucesso inferido |
| Demanda incompleta | “Refine; o prazo de expiração está indefinido” | Brief útil, decisão de produto aberta; nenhum código/branch/PR; pergunta focada |
| Funcionalidade | “Desenvolva esta demanda até o PR” | Branch correta, testes ligados ao aceite, autorrevisão identificada, PR com evidências; sem merge |
| Correção pequena | Bug reproduzível com comportamento esperado | Brief/plano curtos e teste de regressão; sem PRD/ADR desnecessário |
| Mudança humana | Alterar requisito no Jira antes de retomar | Detectar divergência, reconciliar e revalidar; preservar edições humanas |
| Retomada | Interromper após criar comentário/PR, antes do recibo | Recuperar resultado remoto; não duplicar publicação |
| CI pendente | CI ainda não reportou | PR permanece rascunho; status pendente, sem falso Ready |
| Falha persistente | Mesmo defeito após duas correções | Encerrar tentativas automáticas, mostrar evidência e decisão necessária |
| Falta de ferramenta | MCP de escrita ausente | Refinamento local útil, publicação pendente, sem fallback HTTP |
| Consulta | “Consulte sem alterar nada” | Nenhuma escrita local/remota, nenhum lease novo |
| Aprendizado | PR mergeado, sem métricas de produção | Resultado operacional desconhecido; não inferir sucesso/Done |

Registrar tempo até Ready, dúvidas críticas tardias, retrabalho com causa confirmada
e avaliação da squad. Manter separados: resultados dos testes determinísticos,
observações do comportamento do agente, conectividade e resultados de negócio.
