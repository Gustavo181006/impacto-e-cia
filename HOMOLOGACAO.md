# Plano de homologação da 2.0

Situação: **etapa 1 executada e aprovada em 21/12/2026** (opção A, GitHub Actions em repositório privado, dados fictícios).
Produção não foi alterada. Ver também `IMPLANTACAO.md` (comparação com a produção e plano) e `backup/LEIA-ME.md`.

## Resultado (última execução, commit `cf39f41`; suítes de tela no `8862f5d`)
| Bloco | Verificações | Falhas |
|---|---|---|
| `homologacao/teste_banco.py`: quatro migrações, permissões, concorrência, fila, impedimentos, TV, V2/V2R, backup, reversão, reaplicação | 96 | 0 |
| `homologacao/teste_navegador.py`: telas reais no banco real, celular offline, fotos, TV, página antiga, estado da fase 1 | 36 | 0 |
| Cinco suítes de tela (57 + 37 + 51 + 59 + 82) | 286 | 0 |

Consumo: 5 execuções, 22 minutos da franquia; nenhum artefato nem cache guardado.

Encontrado e corrigido:
- **Defeito:** a reversão de `20261223` deixava duas funções internas no banco (sem perda de dados). Agora remove tudo.
- Testes: três expectativas erradas ou ambiente do próprio teste (leitura do próprio cadastro pela TV, peça com nome repetido e página
  antiga injetada, que o Chrome tratava como externa).

Limites desta etapa: não prova sinal ruim em celular de verdade, a TV física, nem que a estrutura da produção seja igual às migrações do
repositório. O backup foi restaurado com dados fictícios; o da produção ainda não existe.

Na fase 1 só com `20261224`, tudo funciona, mas o escritório **não** consegue registrar tarefas do pátio (a tela avisa). Como isso é um requisito,
recomenda-se aplicar `20261222` e `20261223` na mesma janela, logo depois de conferir o site.

A junção com `main` já foi feita nesta branch: o único conflito era `site/demo/sistema/index.html`, que é gerado.

## 1. Ambiente (reavaliado em 21/12/2026, sem Docker no Mac)
| Opção | Peso no Mac | Custo | Situação |
|---|---|---|---|
| **A. GitHub Actions em repositório privado** | nenhum | R$ 0 (cota de US$ 12/mês, cerca de 2.000 min) | **recomendada**; roteiro pronto |
| B. Projeto Supabase gratuito separado | nenhum | R$ 0 | sem vaga hoje: o limite é de 2 projetos ativos por pessoa, somando todas as organizações, e os 2 estão em uso |
| C. Runtime nativo da CLI, sem Docker | download de uns 230 MB + CLI de 115 MB; estimativa de 1 a 1,5 GB em disco e 0,5 a 1 GB de RAM | R$ 0 | compatível (Apple Silicon, macOS 14+), mas em *alpha* público |
| D. Docker | vários GB em disco; a documentação pede 7 GB de RAM para o Docker num dos guias | R$ 0 | descartada |

As estimativas de C em disco e RAM são nossas; a Supabase não publica esses números. Nem B nem uma pausa de projeto devem ser
feitos sem decisão expressa. Branch do Supabase é recurso pago e fica ligado à produção: não usar.

**Por que A.** `.github/workflows/homologacao.yml` sobe, na máquina do GitHub, o Supabase completo e vazio (mesmo Postgres 17), roda
`homologacao/teste_banco.py` e as cinco suítes de tela, e a máquina é apagada no fim. Não usa segredo nem dado real, é repetível a
cada mudança e não ocupa vaga no Supabase. Só roda por clique e só em repositório privado.

| O que testar | A | B |
|---|---|---|
| Quatro migrações, permissões, atualizações administrativas, V2/V2R, reversão e reaplicação | sim | sim |
| Acessos simultâneos | sim | sim, com atraso real de rede |
| Fila offline: regras do banco | sim | sim |
| Fila offline: celular de verdade perdendo sinal | não | sim |
| Login da televisão | sim, pela API | sim, na TV de verdade |
| Aba antiga | gravação no formato antigo no banco + página antiga real no banco simulado | página antiga real no banco real |
| Backup e restauração | sim (`pg_dump` e `pg_restore`) | parcial: não há backup automático; exige `pg_dump` fora do Mac, por exemplo no GitHub |
| Tempo real e envio de fotos | não | sim |

Sequência: A primeiro; B depois, só para o que falta (celular, TV, tempo real e fotos), quando houver vaga.

Para ligar A: criar um repositório **privado** vazio e enviar para ele somente esta branch (nunca `main`, para o fluxo de publicação
do site não rodar lá). O repositório público e a produção não são tocados.

Proteções do roteiro: para se o endereço for o da produção (lido de `site/config.js`) e para se o banco já tiver usuários.

## 2. Reproduzir o banco sem dados reais
1. `supabase/migrations/`, na ordem dos nomes (5 arquivos: tabelas, funções, papéis, balde de fotos, tempo real).
2. Função `admin` (`supabase/functions/admin`) com `CODIGO_INSTALACAO` criado só para esse ambiente.
3. Usuários fictícios criados pela própria função: 1 administrador, 4 do pátio, depois 1 painel (exige a migração do painel).
4. Carga fictícia: os dois cenários da demonstração, enviados por `salvar_sistema` e `criar_tarefa` (exercita as regras; não
   inserir direto nas tabelas).
5. **Um documento no formato antigo** (sem `V2`, `V2R`, `etapaX`, nem `situ` nas peças), para a prova de compatibilidade.
6. Comparar a estrutura com a produção apenas por leitura de catálogo (tabelas, colunas, políticas, funções, concessões),
   com autorização sua e sem consultar linhas. Divergência = alguém alterou a produção fora das migrações; resolver antes.

## 3. Migrações
Ordem dos arquivos: `20261221` painel → `20261222` impedimentos → `20261223` registro do escritório → `20261224` preservar V2.
`20261223` depende de `20261222`; `20261221` e `20261224` são independentes. **Na produção, `20261224` vai primeiro**,
então essa ordem também precisa ser ensaiada.

Para cada uma: tirar retrato da estrutura e contagens → aplicar em transação → conferir → reverter → comparar → reaplicar.
Aprovada se as contagens não mudam, a reversão devolve as funções anteriores e a reaplicação funciona.

## 4. Regras de acesso
Testar pela API (não pelo editor SQL, que ignora o RLS), com o login de cada papel:

| Tentativa | anônimo | pátio | painel | admin |
|---|---|---|---|---|
| Ler `sistema_doc` (`operacional` e `restrito`) | não | não | não | sim |
| Chamar `salvar_sistema` | não | não | não | sim |
| Ler `os_patio` / tarefas | não | sim | não | sim |
| `iniciar_tarefa` / `concluir_tarefa` da própria tarefa | não | sim | não | não |
| ... de tarefa de outra pessoa | não | não | não | não |
| `registrar_tarefa_escritorio`, designar, reabrir | não | não | não | sim |
| Ler `os_tarefa_justificativas` | não | não | não | sim |
| Alterar ou apagar evento/justificativa direto na tabela | não | não | não | não |
| Ler a publicação da TV | não | não | sim | sim |

E ainda: funções de `privado` não podem ser chamadas pela API; usuário desativado perde o acesso; nenhuma resposta ao pátio
contém preço, custo ou justificativa; rodar o verificador de segurança do Supabase (*advisors*) sem alerta novo.

## 5. Concorrência e fila offline
| # | Cenário | Esperado |
|---|---|---|
| 1 | Dois administradores salvam a mesma versão | um grava; o outro recebe P0409, recarrega e nada some |
| 2 | Pátio conclui e escritório conclui no mesmo instante (repetir 50×) | um só evento de conclusão |
| 3 | Celular offline conclui; escritório corrige depois; celular volta | P0410; a correção permanece; o celular avisa |
| 4 | Celular offline conclui; ninguém mexeu | grava com a hora real e origem "celular, enviado depois" |
| 5 | A mesma ação da fila enviada duas vezes (resposta perdida) | sem evento duplicado |
| 6 | Impedimento criado enquanto o celular está offline | P0423; o item sai da fila com aviso |
| 7 | Escritório reatribui a tarefa enquanto o celular está offline | recusado: não é mais o responsável |
| 8 | Relógio do celular errado (adiantado e atrasado 1 h) | hora futura limitada; anotar o efeito do atraso na P0410 |
| 9 | Celular com a página antiga depois da migração | iniciar/concluir sem `p_quando` continuam funcionando |
| 10 | Página nova com banco ainda sem a migração | a fila reenvia sem a hora; o escritório vê aviso claro |

O caso 8 é um limite conhecido: a hora da ação vem do celular. Se o relógio estiver muito atrasado, um registro legítimo pode ser
recusado; se estiver adiantado, um antigo pode passar. O histórico guarda as duas horas, então a correção é sempre possível.

## 6. Versão antiga e abas antigas (V2/V2R)
**O que foi confirmado no código.** A versão em produção regrava o documento inteiro só com o que conhece. Uma aba antiga
recebe a versão nova pelo tempo real e fica com o número atual; por isso a trava P0409 **não** a impede de salvar. Perdas:

| Dado | O que acontecia | Proteção |
|---|---|---|
| `V2` e `V2R` (atividades, pendências, planos, cabine, custos) | apagados | `20261224`: o banco mantém a chave omitida |
| Situação, fornecedor, previsão, responsável e histórico das **peças** | apagados | `20261224`: recolocados na mesma peça, **mesmo renomeada** |
| Etapa mudada na aba antiga | a 2.0 seguia mostrando a etapa anterior (até carro entregue) | `et()` usa a etapa gravada quando as duas divergem |
| Resumo de funcionários no documento operacional | perde campos | sem perda: a lista completa fica no `restrito`, que os mantém |

Cada preservação gera `dados_2_0_preservados` na auditoria; enquanto aparecer, ainda há aba antiga em uso.

**Peças renomeadas: risco eliminado.** As seis versões já publicadas de `site/sistema/index.html` foram conferidas: nenhuma renomeia,
remove ou reordena peças, nem exclui OS; só alteram no lugar ou acrescentam no fim. A posição identifica a peça, e é ela que
a migração usa agora. Se mesmo assim uma peça ficar sem par, os dados vão para `V2.pecasSemPar` e aparecem em Peças → "Dados de
peças a conferir". Provado com a página antiga real (commit `b047083`) em 20 gravações alternadas com a nova, no banco simulado.

O que continua valendo: o que se faz na aba antiga não atualiza pendências nem planos. Quando ela muda a chegada de uma peça, a situação
anterior (ex.: "pedida") sai de propósito, pois a informação mais nova é a chegada; o histórico da peça fica.

Como atualizar, então:
1. Aplicar `20261224` **antes** de publicar a 2.0. Com a versão antiga no ar ela não muda nada.
2. Publicar com a oficina fechada e pedir que todos recarreguem a página.
3. Acompanhar a auditoria por alguns dias.
4. Próxima melhoria (não implementada): o banco informar a versão mínima do sistema e a página nova mostrar "Há uma versão
   nova, recarregue". Só vale para atualizações futuras, pois as abas atuais não têm esse código. Recusar gravação de aba
   antiga seria mais rígido, mas a pessoa perderia o que acabou de digitar; por isso a escolha foi preservar.

Provas: página antiga e nova abertas juntas salvando alternadamente 20 vezes, com peças repetidas, removidas e recebidas,
carro entregue na antiga e reversão completa do site; no fim, `V2`, `V2R` e peças comparados campo a campo.

## 7. Compatibilidade com dados da versão anterior
Abrir o documento antigo (item 2.5) na 2.0: todas as OS, financeiro, estoque, recibos, equipe e RH com os mesmos totais; nada
gravado só por abrir; módulos da fase 2 desligados; primeira gravação cria `V2` vazio. Depois abrir na versão antiga e
conferir os mesmos totais.

## 8. Backup e restauração
Não presumir backup automático: o plano gratuito não oferece. Antes de cada etapa em produção:
- estrutura e dados com `pg_dump` (a CLI o executa num contêiner, então não serve no Mac sem Docker), mais uma cópia legível de `sistema_doc`, `os_tarefas`,
  `os_tarefa_eventos`, `usuarios`, `funcoes` e `auditoria`;
- as fotos do balde `fotos-os` à parte: **não** entram no dump;
- guardar fora do Supabase e fora do Git (o repositório é público), com a data e a contagem de linhas.

O backup só conta depois de **restaurado** num ambiente vazio. Na homologação, com dados fictícios: apagar tudo, restaurar, entrar com
os três papéis e comparar contagens e totais; anotar o tempo gasto. A cópia real, se for ensaiada, só com sua autorização
expressa, nunca no GitHub, e apagada ao final.

## 9. Reversão sem perda
1. Site: `git revert` do merge em `main`. Com `20261224` aplicada, a versão antiga trabalha sem apagar a 2.0.
2. Banco, só se necessário e na ordem inversa: `20261223` → `20261222` → `20261221`. Colunas, eventos e justificativas ficam.
3. **`20261224` é a última a sair**, e só com um backup recente: sem ela, o primeiro salvamento da versão antiga apaga `V2`.
4. Voltar à 2.0: publicar de novo; os dados continuam lá. Se `V2` se perdeu, restaurar do backup com `jsonb_set`.

Ensaio: percorrer 2.0 → antiga (com um dia de uso) → 2.0 e comparar tudo.

## 10. Etapas e critério de aprovação
| Etapa | Entrega | Depende de você |
|---|---|---|
| 1. GitHub Actions privado | migrações, permissões, concorrência, backup, reversão | autorizar o repositório privado e o envio da branch |
| 2. Projeto gratuito | celulares, TV, tempo real, fotos | haver vaga; criar o projeto e digitar as senhas |
| 3. Ensaio geral | backup, atualização, aba antiga, reversão, cronometrados | acompanhar e aprovar |
| 4. Produção | `20261224` → site → impedimentos → registro → painel | autorização expressa para cada passo |

Aprova quando: suítes e tabelas acima passam sem exceção, nenhum dado se perde em ida e volta, a restauração foi comprovada
e não existe alerta novo de segurança. Qualquer perda de dado ou acesso indevido interrompe o processo.
