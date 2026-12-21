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
4. Aplicar (depois da homologação) `supabase/pendentes/20261222090000_impedimentos_patio.sql`: o banco passa a recusar
   iniciar/concluir tarefa impedida. Ainda não implementado: o pátio informar problema pelo próprio login.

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

## Implantação gradual (quando autorizada)
O que precisa de banco e o que não precisa:

| Recurso | Banco | Observação |
|---|---|---|
| Levantamento inicial, entrada desconhecida, Central de Produção, Quadro, Aguardando resolução, indicadores básicos | **nenhuma mudança** | fase 1, sempre ligados |
| Planejamento do dia, terminal, cabine, qualidade, peças, seguradoras, parceiros, encerramento, indicadores completos | nenhuma mudança | ligar em Configurações → Módulos (padrão: desligados) |
| Pátio ver "Aguardando resolução" e o banco recusar iniciar/concluir tarefa impedida | `supabase/pendentes/20261222090000_impedimentos_patio.sql` | sem ela o pátio funciona como hoje (sem bloqueio) |
| Escritório registrar tarefas do pátio em nome do funcionário; fila offline sem sobrescrever | `supabase/pendentes/20261223090000_registro_escritorio.sql` | depois da anterior; sem ela, atividades só do escritório funcionam |
| Versão antiga ou aba antiga não apagar os dados da 2.0 | `supabase/pendentes/20261224090000_preservar_v2.sql` | **aplicar primeiro**, antes de publicar o site |
| Login próprio da TV | `supabase/pendentes/20261221090000_painel_oficina.sql` + publicar a função `admin` | sem ela, só a pré-visualização no escritório |

Passos:
1. **Backup** (antes de tudo): no SQL Editor do Supabase, `select chave, versao, valor from public.sistema_doc;` e
   `select * from public.os_tarefas;` `select * from public.os_tarefa_eventos;` → exportar em CSV/JSON e guardar fora do Supabase.
2. **Homologação** (plano completo em `HOMOLOGACAO.md`): criar um projeto Supabase de teste (gratuito), aplicar `supabase/migrations/` + `supabase/pendentes/`, apontar
   uma cópia local do site para ele e repetir os testes da seção "O que depende de banco de homologação".
   Em produção, aplicar `20261224090000_preservar_v2.sql` antes do passo 3.
3. **Fase 1**: merge em `main` (publica o site). Os módulos da fase 2 ficam desligados. Fazer o levantamento dos carros.
4. **Fase 1b** (recomendado logo depois): aplicar a migração de impedimentos do pátio, já validada na homologação.
5. **Fase 2**: ligar os módulos aos poucos em Configurações → Módulos (primeiro Planejamento, depois Cabine/Peças, etc.).
6. **TV** quando quiser: migração do painel, função `admin`, login com papel Painel.

Validação depois de cada passo: abrir com o administrador e com um login do pátio; conferir uma OS com pendência total
(pátio não consegue iniciar), uma com pendência parcial (só a atividade ligada fica parada) e os números da Central.

## Reversão
- **Atenção:** a versão antiga, ao gravar, descarta `V2`, `V2R` e os campos novos das peças. A migração
  `20261224090000_preservar_v2.sql` impede isso no banco: aplicá-la **antes** de publicar a 2.0 e revertê-la por último.
  Mesmo assim o backup do passo 1 é obrigatório. Detalhes em `HOMOLOGACAO.md`, seções 6 e 9.
- Código: `git revert` do merge em `main` (o GitHub Actions publica a versão anterior).
- Banco, na ordem inversa: `20261223090000_registro_escritorio_reverter.sql`, `20261222090000_impedimentos_patio_reverter.sql`, depois `20261221090000_painel_oficina_reverter.sql`.
- Para voltar à 2.0 depois de uma reversão: restaurar `V2`/`V2R` do backup com `jsonb_set` no `valor` de `sistema_doc`
  (fazer na homologação primeiro).

## Estabilização após a avaliação externa (20/12/2026)
| # | Problema | Causa | Correção |
|---|---|---|---|
| 1 | OS 1009 (impedimento total) com Iniciar/Concluir no pátio, e as ações funcionavam | o pátio não recebia nenhuma informação de pendência; `iniciar_tarefa`/`concluir_tarefa` não consultavam impedimentos; no escritório só havia um "confirme" | o escritório grava em cada OS o que está impedido (`o.bloq`, só motivo da lista fechada); `os_patio` ganha `impedimento`/`tarefas_impedidas`; o banco recusa iniciar/concluir (erro P0423); pátio mostra "Aguardando resolução", sem botões, impedidas por último; escritório, terminal e planejamento usam a mesma regra; exceção justificada do administrador libera a tarefa |
| 2 | Hilux: "Lanternagem — Lanternagem caçamba; Troca de lanterna" | três causas: (a) "lanterna" (peça) classificada como lanternagem (palavra-chave "lantern"); (b) serviços do mesmo tipo agrupados numa atividade; (c) a pendência da peça só afetava o "tipo" montagem. Na semente, além disso, a lanterna estava marcada como já chegada | "lanterna/farol/retrovisor/para-brisa" = montagem; uma atividade por serviço; pendência pode apontar atividades específicas; peça citada no serviço liga a atividade à peça (palavra inteira); peça comprada pela oficina e não chegada conta como faltando |
| 2b | Polimento/lavagem final sugeridos cedo | dependências só valiam se a atividade anterior existisse e não contavam tarefas do pátio | polimento e lavagem final dependem de todo o serviço de produção (inclusive tarefas do pátio); sem serviço anterior registrado, decide pela etapa; "Lavagem intermediária" separada de "Lavagem final e higienização" |
| 3 | "3,5 h restantes" com uma atividade sem estimativa | atividade sem duração somava zero | painel separa teórica, disponível antes, planejado com estimativa, sem estimativa, saldo provisório (incerto) e disponibilidade confirmada (só aprovado e sem incerteza); depois de uma atividade sem estimativa a pessoa só recebe alternativas; horas do dia nunca passam do saldo (o resto vai para o próximo dia) |
| 4 | TV: "Aguardando a primeira publicação…" | o login do painel lê o que o escritório publica; na demonstração ninguém tinha publicado | demonstração: publicação ligada e, se o painel for aberto primeiro, publicação simulada (avisada no rodapé); queda de conexão avisada e recuperada sozinha; Sair limpa a tela |
| 5 | Carro sem atividades aparecia como "disponível" | situação padrão era "disponível" | nova situação "Aguardando avaliação" (fora de "Podem receber serviço") |
| 6 | Escritório "concluía" atividade registrada pelo celular do pátio sem efeito | a situação segue a tarefa do pátio | o escritório/terminal mostram "registro pelo pátio" e não fingem concluir |
| 7 | Implantação de uma vez | — | módulos ativáveis; sem configuração só a fase 1 aparece |

Data de implantação: padrão 21/12/2026 (Configurações). Carros do levantamento não contam como entrada.

Cenário de equipe reduzida (no teste, nomes fictícios): lanterneiro que prepara e pinta, pintor que prepara, montador/
desmontador, ajudante (lavagem e lixamento), polidor externo sob demanda, dois administrativos, sem segundo pintor, 8h30/dia.
Resultado: sem dupla alocação; o lanterneiro fica na lanternagem; aviso "Sobrecarga por setor: Pintura 20 h para 8,5 h";
administrativos fora do planejamento.

### Testes (20/12/2026)
- `teste_telas.py` 57/0 · `teste_demo.py` 37/0 · `teste_v2.py` 51/0 · `teste_estabilizacao.py` 59/0 · `teste_registro_escritorio.py` 82/0.
- Em `teste_v2.py`, a conferência de impedimento parcial passou a considerar também pendência ligada a uma atividade
  (o modelo novo) e foi corrigida (comparava um campo inexistente, então um dos lados sempre passava).
- SQL novo validado com o analisador do PostgreSQL (pglast). **Não executado em banco.**

## Gestão completa pelo escritório (20/12/2026)
A produção não depende do celular pessoal dos funcionários. O administrador pode, pela ficha da OS, pelo planejamento
ou pelo terminal: iniciar em nome do responsável, registrar conclusão, conclusão parcial (%), corrigir um registro
concluído, reatribuir, informar pendência e atualizar tarefas iniciadas pelo pátio (inclusive tarefas sem atividade
planejada). Impedimentos, autorizações e dependências continuam valendo.

Cada registro guarda: quem **executou** (funcionário ou executor externo, como polidor parceiro), **quando executou**,
quem **registrou**, **quando registrou**, a **origem** (escritório, terminal, celular, celular enviado depois) e a
**justificativa** — obrigatória para correção, hora passada (mais de 30 min) ou execução por outra pessoa. A
justificativa fica numa tabela que o pátio não lê.

Fila offline: o celular guarda a hora da ação; se o escritório mexeu na tarefa depois dessa hora, o banco recusa o
registro antigo (P0410) e ele sai da fila com aviso, sem sobrescrever nada.

Banco: `supabase/pendentes/20261223090000_registro_escritorio.sql` (depois de 20261222090000), com reversão sem perda.
Sem essa migração, o botão de registro em tarefas do pátio avisa que precisa da atualização do banco; a fila do
celular volta a enviar sem a hora (compatível com o banco atual).

Demonstração: seletor de cenário ("Oficina completa" / "Equipe reduzida": lanterneiro que prepara e pinta, pintor que
prepara, montador e desmontador, ajudante geral, dois administrativos, polidores parceiros sob agendamento, sem
segundo pintor, 8h30 por dia). "Restaurar dados" mantém o cenário.

Testes: `teste_registro_escritorio.py` (82 verificações).

### O que dependia de banco de homologação (testado em 21/12/2026; ver `HOMOLOGACAO.md`)
- A migração `20261222090000_impedimentos_patio.sql` rodando num PostgreSQL/Supabase real (sintaxe validada, execução não).
- `iniciar_tarefa`/`concluir_tarefa` recusando com P0423 via API real e o texto chegando ao celular.
- Regras de acesso (RLS) de `os_patio` com as colunas novas para os papéis `patio`, `painel` e anônimo.
- A fila offline do pátio recebendo P0423 (o registro guardado é descartado com aviso, como já acontece com outros erros).
- `registrar_tarefa_escritorio`, `iniciar_tarefa`/`concluir_tarefa` com `p_quando` e a recusa P0410 em PostgreSQL real
  (inclusive dois aparelhos ao mesmo tempo: o `for update` serializa, mas precisa ser exercitado).
- A troca da assinatura de `iniciar_tarefa`/`concluir_tarefa` (drop + create) com celulares abertos na versão antiga.
- Painel da TV com login real (migração do painel + função `admin`).

## Abertura incompleta e testes em paralelo (21/12/2026)
- Se um módulo da 2.0 não carrega (internet falhou), o sistema mostra "não carregou por completo" com o botão Recarregar, em vez
  de abrir pela metade.
- As suítes podem rodar ao mesmo tempo. Falhas intermitentes de `teste_telas.py` vinham da fila de 5 conexões do servidor
  de teste (arquivos com ERR_CONNECTION_RESET); a fila agora é 128.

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
