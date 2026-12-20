# Impacto e Cia 2.0 — acompanhamento do desenvolvimento

Branch: `dev/impacto-2.0` (nada publicado; `main` continua sendo a produção).
Ambiente de desenvolvimento: a DEMONSTRAÇÃO (`site/demo/`, banco simulado no navegador, dados fictícios).
Sem nomes, salários ou dados reais neste arquivo nem em nenhum arquivo do repositório (ele é público).

## Objetivo
Transformar o sistema em uma plataforma de gestão operacional (produção, pendências, planejamento,
cabine, qualidade, seguradoras, peças, indicadores, painel de TV), com o mínimo de preenchimento manual,
funcionando principalmente por atualizações da administração.

## Fase 1 — Auditoria (diagnóstico do sistema anterior)

Arquitetura: página única `site/sistema/index.html` (≈180 KB, JS puro, sem framework) + Supabase.
Tudo da oficina fica em DOIS documentos JSON (`sistema_doc`: `operacional` e `restrito`), gravados inteiros a cada
alteração por `salvar_sistema` com controle de versão (erro P0409 em conflito). Tarefas do pátio ficam em tabelas
próprias (`os_tarefas`, `os_tarefa_eventos`), alteradas só por funções do banco. O pátio lê uma cópia técnica das OS
(`os_patio`, lista fechada de campos). Fotos no Storage privado. Usuários pela Edge Function `admin`.

Pontos investigados:
1. **Percentual de produtividade da equipe** — NÃO é calculado. É um número gravado no cadastro (`FUNC.prod`):
   todo funcionário novo nasce com 70 % e nada o altera depois. Aparece no Dashboard, na Equipe, na ficha e no
   relatório. "Tarefas concluídas" (`FUNC.tarefas`) soma +1 para o *primeiro funcionário ativo com o cargo da etapa*
   quando a OS avança (não para quem fez). Problema da APLICAÇÃO (e a demonstração ainda gerava números aleatórios).
2. **Iniciar/concluir antes da liberação** — possível. `iniciar_tarefa`/`concluir_tarefa` só conferem responsável e
   situação; não há dependência entre tarefas nem relação com a etapa ou com pendências. APLICAÇÃO + BANCO.
3. **Descrição × tarefa na demonstração** — erro da GERAÇÃO dos dados fictícios: a descrição de cada tarefa pegava
   o serviço pedido de mesma posição na lista (ex.: "Montagem — pintura do capô"). A aplicação não tem esse erro.
4. **Tempo na etapa × tempo trabalhado** — o sistema só conhece dias corridos na etapa (`desdeEtapa`) e o intervalo
   início→fim da tarefa (sem pausas, sem jornada). Nenhum dos dois é tempo trabalhado. `tempos[]` guarda dias por
   posição e quebra se a OS volta etapas ou pula. APLICAÇÃO.
5. **Progresso da OS × tarefas** — progresso = etapa ÷ 10, sem relação com as tarefas (uma OS "Em pintura" mostra
   50 % mesmo com todas as tarefas feitas). APLICAÇÃO.
6. **Documentos concentrados** — cada salvamento regrava o documento inteiro (todas as OS, histórico, financeiro).
   Consequências: conflito entre dois administradores ao mesmo tempo (o segundo recarrega e perde a edição em curso),
   tráfego crescente, histórico das OS cresce sem limite. Hoje é adequado ao porte (poucas centenas de OS); vira
   problema por volta de alguns MB. Recomendação registrada (não feita agora): mover OS para tabela própria.
7. **Cartões do Dashboard cortando valores** — `.kv` com fonte fixa grande dentro de grade de 5 colunas; em 1280–1440 px
   valores como "R$ 55.670,00" passam da largura. APLICAÇÃO (afeta a produção igualmente).
Outros achados:
- Entrada do veículo é sempre "hoje" ao cadastrar; não existe data desconhecida.
- Dashboard: "Lucro estimado" = faturamento por *data de entrada* − despesas por *vencimento* (bases diferentes);
  um custo lançado na OS entra também como conta a pagar (contado duas vezes se somado aos custos das OS).
- Orçamento recusado não existe; a demonstração o representava como "Entregue" (distorce entregas).
- Fotos da ficha da OS ficam só na memória da aba.

## Decisões técnicas
- Manter a arquitetura (página única + Supabase + documentos). Nada de framework novo nem dependência externa.
- Módulos novos em arquivos separados (`site/modulos/*.js`, `site/modulos/v2.css`), carregados depois do script
  principal; o início do sistema passou para um script no fim da página (ordem garantida).
- Dados novos ficam nos documentos existentes (sem migração para funcionar no escritório):
  `operacional.V2` (configuração, calendário, profissionais/competências, cabine, planejamento, qualidade,
  retrabalhos sem valores) e `restrito.V2R` (custos de retrabalho, parceiros e valores combinados).
  Campos novos da OS vão no próprio objeto da OS (o salvamento já copia todos os campos não financeiros).
- Etapas: os números antigos (0–10) foram mantidos para não quebrar histórico; entraram 11 = Desmontagem e
  12 = Conferência final. A ordem do quadro é uma lista de exibição. Exige migração para o pátio ver 11/12.
- Situação operacional (Disponível, Na fila, Em execução, Aguardando resolução, Espera técnica, Aguardando
  conferência, Concluído) é CALCULADA das atividades, pendências, cabine e qualidade — não é digitada.
- Planejamento: motor de regras determinístico, sem IA, explicável.
- Painel de TV: projeção mínima (sem cliente, telefone, valores) gravada pelo administrador em `painel_estado`
  e lida por um papel novo `painel` (migração preparada, não aplicada).

## Progresso
- [x] Fase 1 — auditoria concluída (acima). Branch criada. Nenhum código alterado ainda.
- [ ] Fases 2 a 9 — não iniciadas (sessão interrompida por limite de uso em 20/12/2026).

## Funcionalidades concluídas
- (nenhuma da 2.0 ainda)

## Pendentes / decisões externas
- Aplicar no Supabase (só depois de avaliação): papel `painel`, tabela `painel_estado` + `publicar_painel`,
  tipos de evento `problema`/`fechamento`, `informar_problema`, `admin_situacao_tarefa`, bloqueio de início de
  tarefa impedida, etapas 11/12 em `os_patio` (`least(...,12)`), `PAPEIS` com `painel` na função `admin`.

## Problemas encontrados
- Etapas novas (11, 12): o código usa `etapa<10` em 8 lugares para "está na oficina", `etapa>=3&&etapa<=8`
  para "em execução", `etapa===9/10` etc. Antes de criar 11/12, trocar essas comparações por funções
  (`naOficina(o)`, `emExecucao(o)`, `pronto(o)`, `entregue(o)`) — inclusive no pátio (`atrasadoP`, `PG.osp`).

## Testes realizados
- Linha de base antes de qualquer mudança: `testes/teste_telas.py` 57 ok / 0 falhas; `testes/teste_demo.py` 37 ok / 0 falhas.
  (Playwright 1.60 num venv temporário: `python3 -m venv venv && venv/bin/pip install playwright==1.60.0`.)

## Próximas etapas (ordem para continuar em outra sessão)
1. Fase 2: helpers de etapa/entrada desconhecida em `index.html` (`diasOS`, `atrasado`, `naOficina`…);
   campos `entradaDesconhecida`, `cadastro`, `acompIni`, `preImpl` na OS; tela "Levantamento inicial da oficina";
   pendências (`o.pend[]`, parcial/total, afeta tipos de atividade) e central "Aguardando resolução".
2. Separar o script "Início" do `index.html` num `<script>` final e carregar `site/modulos/*.js` antes dele;
   atualizar `demo/gerar_demo.py` para reescrever `"../modulos/` → `"../../modulos/`.
3. `separar()`/`aplicar()`: incluir `V2` (operacional), `V2R` (restrito) e os campos novos das peças.
4. Seguir as fases 3–9 conforme o pedido; atualizar a demonstração (corrigir descrição das tarefas e o
   percentual de produtividade aleatório) e criar `testes/teste_v2.py`.
