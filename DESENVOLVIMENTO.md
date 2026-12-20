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
- Módulos novos em arquivos separados, carregados depois do script principal e antes do script "Início" (no fim da página):
  `site/modulos/v2-nucleo.js` (regras comuns: tipos de atividade, situação calculada, calendário, cabine, pendências, menu),
  `v2-producao.js` (levantamento, atividades/pendências na ficha, Aguardando resolução, Central de Produção, Quadro),
  `v2-planejamento.js` (competências, Planejamento do dia, fechamento, terminal), `v2-gestao.js` (qualidade, cabine,
  seguradoras, parceiros, peças, indicadores, encerramento, configurações), `v2-painel.js` (TV) e `v2.css`.
- Dados novos nos documentos existentes, sem migração para o escritório funcionar: `operacional.V2`
  (cfg, ativ, pend, cabine, plano, qual, retrab, agParc, seq) e `restrito.V2R` (custo de retrabalho, valor de parceiros).
  Campos novos da OS (`etapaX`, `log`, `preImpl`, `cadastro`, `acompIni`, `seg`, `comercial`, `prioridade`) vão no próprio objeto.
- Etapas: 11 = Em desmontagem e 12 = Conferência final ficam em `o.etapaX`; `o.etapa` continua 0–10 (11→2, 12→8),
  então o pátio e a tabela `os_patio` funcionam sem migração. Ordem de exibição: `ORDEM`.
- Situação operacional é CALCULADA (atividades, pendências, autorização, peças, cabine, conferência), nunca digitada.
- Tarefas do pátio continuam em `os_tarefas`; uma atividade planejada se liga à tarefa do mesmo tipo e passa a seguir a situação dela.
- Planejamento: motor de regras determinístico e explicável (pesos configuráveis 30/20/15/15/10/10, normalizados de 0 a 1;
  "prazo confirmado" só pesa junto com risco, para não contar o prazo duas vezes).
- Painel de TV: projeção com lista fechada de campos, publicada pelo escritório em `painel_estado` e lida pelo papel `painel`
  (migração em `supabase/pendentes/`, NÃO aplicada). Até lá, o escritório usa a pré-visualização na própria tela.
- "Produtividade" fixa do cadastro foi substituída por contagem real (atividades concluídas e horas registradas em 30 dias).

## Progresso
- [x] Fase 1 — auditoria.
- [x] Fase 2 — levantamento inicial, datas desconhecidas, pendências (parcial/total), atividades na ficha da OS.
- [x] Fase 3 — Central de Produção (cartões clicáveis → lista filtrada) e Quadro Kanban (arrastar + "Mover…", avisos, filtros, compacto, limites).
- [x] Fase 4 — competências/disponibilidade, Planejamento do dia, simulação de transferência, fechamento do dia, terminal da oficina.
- [x] Fase 5 — qualidade (conferências configuráveis, retrabalho sem culpados) e agenda da cabine (dia/semana, conflitos, real × previsto).
- [x] Fase 6 — seguradoras (etapas e complementos), parceiros (agenda, valor só no escritório, sem duplicar), peças (11 situações, retirada por fornecedor), orçamento recusado.
- [x] Fase 7 — indicadores com fórmula/origem/registros/amostra pequena e relatório de encerramento (imprimir/PDF/copiar).
- [x] Fase 8 — visual (menu agrupado com ícones SVG, cartões, responsivo) e painel da TV.
- [x] Fase 9 — demonstração com dados coerentes, migração preparada, testes. Commit local; nada publicado.

## Pendentes / decisões externas (dependem de você)
1. Avaliar a demonstração local e decidir a publicação (merge em `main` = publica no GitHub Pages).
2. Aplicar no Supabase `supabase/pendentes/20261221090000_painel_oficina.sql` (papel `painel`, `painel_estado`,
   `publicar_painel`, `ler_painel`) e publicar a função `admin` (agora aceita o papel `painel`). Sem isso, tudo funciona,
   exceto o login próprio da TV (a pré-visualização no escritório funciona).
3. Cadastrar a equipe real (competências, jornada, ausências) pela tela Equipe — nada disso está no código.
4. Não implementado no banco (fica para depois, se quiser): o pátio informar problema pelo próprio login e o banco
   impedir o início de uma tarefa com pendência. Hoje isso é feito pela administração (terminal/planejamento).

## Problemas encontrados e corrigidos
- Valores longos cortados nos cartões (ex.: "-R$ 24.000,00" no Financeiro) → fonte proporcional ao cartão.
- Novo veículo recebia previsão inventada (+7 dias) → agora previsão vazia até ser informada; entrada física obrigatória.
- `FUNC.tarefas++` creditava a tarefa ao primeiro com o cargo da etapa → removido.
- Demonstração: descrição de tarefas trocada (pegava o serviço de mesmo índice) e mesma pessoa em dois carros ao mesmo tempo → corrigido.
- Conflito de nomes `dlgPeca`/`salvarPeca` (estoque × peças da OS) evitado (`dlgPecaAcomp`).

## Testes realizados (20/12/2026)
- `testes/teste_telas.py` 57 ok / 0 falhas (produção com Supabase simulado; mesmo resultado da linha de base).
- `testes/teste_demo.py` 37 ok / 0 falhas (2 contagens da semente atualizadas: +1 parceiro fictício, +1 login demo.painel).
- `testes/teste_v2.py` (novo) 51 ok / 0 falhas: todas as telas em 1280×720, 1366×768, 1440×900, 1920×1080, 768×1024 e
  375×812 sem erro e sem valor cortado; entrada desconhecida; duplicidade; recusa; impedimento parcial; quadro; regras do
  planejamento (sem alocação dupla, sem indisponível, sem competência, sem duração inventada, ajustes mantidos);
  TV sem campos sensíveis e placa parcial; login do painel sem acesso a tabelas; pátio sem telas do escritório; nada sai do computador.
- SQL da migração e da reversão validado com o analisador do PostgreSQL (pglast/libpg_query). Não executado em banco.
  (Playwright 1.60 num venv: `python3 -m venv venv && venv/bin/pip install playwright==1.60.0`.)

## Como avaliar localmente
```
cd impacto-e-cia-online && python3 demo/gerar_demo.py && python3 -m http.server 8080 -d site
```
Abrir http://localhost:8080/demo/ — logins `demo.admin`, `demo.patio`, `demo.painel` (qualquer senha). "Restaurar dados" volta ao início.

## Implantação (quando autorizada)
1. Revisar o diff da branch; `git merge dev/impacto-2.0` em `main`; push (o GitHub Actions publica `site/`).
2. Na primeira abertura, o escritório já vê os módulos; a data de implantação (Configurações) começa em 21/12/2026.
3. Fazer o levantamento inicial (menu Sistema → Levantamento inicial) dos carros que já estão na oficina.
4. Opcional (TV): aplicar a migração do painel, publicar a função `admin`, criar o login com papel Painel.
## Reversão
- Código: `git revert` do merge (ou voltar `main` ao commit anterior) — os dados antigos continuam válidos, porque
  `V2`/`V2R` e os campos novos são ignorados pela versão anterior e `o.etapa` nunca sai de 0–10.
- Banco: `supabase/pendentes/20261221090000_painel_oficina_reverter.sql` (exige remover antes os logins de painel).

## Manual rápido — administração
- Central de Produção: comece o dia aqui. Clique em qualquer número para ver os carros. Os números se sobrepõem.
- Planejamento do dia → "Sugerir planejamento" → ajuste (trocar, adicionar, adiar) → "Aprovar". No fim do dia, "Encerrar o dia".
- Ficha da OS: atividades (gerar dos serviços ou adicionar), pendências (parcial ou total), prioridade, recusa, "Mover para".
- Aguardando resolução: tudo que trava a produção, com responsável, previsão e próxima ação.
- Cabine, Qualidade, Peças, Seguradoras, Parceiros: cada um no menu Oficina/Comercial/Gestão.
- Indicadores: escolha o período; abra "Como é calculado" para ver fórmula e registros.
## Manual rápido — equipe
- No computador/tablet da oficina, tela "Terminal da oficina": toque em Iniciar, Concluir ou Informar problema.
- Quem tem login do pátio continua usando "Minhas tarefas" como antes.
## Painel da TV
- Escritório: menu Sistema → Painel da oficina → "Ligar publicação". TV: entrar com o login de papel Painel (depois da migração)
  e apertar F11. Atualiza a cada 30 s, troca de tela a cada 15 s e avisa "sem conexão" se a internet cair.
