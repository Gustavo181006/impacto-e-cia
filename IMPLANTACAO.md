# Primeira implantação da 2.0

Entram: proteção de V2/V2R, impedimentos e registro pelo escritório (banco) e o site 2.0. **Fica para depois:** televisão
(migração `20261221`, papel "Painel" e a nova versão da função `admin`, que **não** deve ser publicada agora).

## Estrutura da produção × homologação (21/12/2026, só metadados)
255 itens de catálogo comparados: 250 idênticos, inclusive todas as tabelas, colunas, funções, políticas, permissões, índices e o
balde de fotos. A função `admin` no ar é idêntica à da `main`. Diferenças:

| Divergência | Risco | O que fazer |
|---|---|---|
| Postgres 17.12 na produção, 17.11 na homologação | muito baixo: correção da mesma versão principal | nada |
| `supabase_vault` 0.3.2 × 0.3.1 | nenhum: o sistema não usa | nada |
| Três gatilhos internos em `storage.buckets` só na produção | nenhum: são da Supabase e agem na configuração do balde, que não muda | nada |
| Histórico de migrações: mesmos 5 nomes, números diferentes dos arquivos | **médio se alguém usar `supabase db push`**, que tentaria aplicar tudo de novo | não usar `db push`; aplicar só o arquivo abaixo |

## Antes do dia
1. Backup real feito, **conferido na segunda cópia** (`backup/LEIA-ME.md`).
2. Comparação de estrutura repetida no próprio dia. `aplicar.sql` também para sozinho se as funções não forem as conferidas.
3. Avisar a equipe: celulares com registro pendente precisam abrir o sistema com internet antes.

## No dia (oficina fechada; reservar 1 hora)
| # | Passo | Tempo | Se der errado |
|---|---|---|---|
| 1 | Todos saem; backup final e conferência | 10 min | não começar |
| 2 | Aplicar `supabase/pendentes/fase1/aplicar.sql`, inteiro, de uma vez | menos de 1 s | desfaz sozinho; o sistema atual continua igual |
| 3 | Comparar com `homologacao/estrutura_fase1.json` | 2 min | reverter |
| 4 | Com o site **antigo**: entrar, abrir uma OS, salvar uma observação | 3 min | reverter |
| 5 | Levar a 2.0 para a `main` (publica sozinho) | 1 min + até 10 min de cache | `git revert` |
| 6 | Na 2.0: login do escritório e do pátio, totais, uma tarefa de teste pelo celular e pelo escritório | 15 min | reverter o site |
| 7 | Todos recarregam a página; módulos novos desligados | 5 min | |
| 8 | Mover as três migrações de `pendentes/` para `migrations/` | depois | |

**Parada prevista: nenhuma obrigatória.** A migração trava as tabelas por menos de 1 segundo (se estiverem em uso, desiste em 5 s sem mudar
nada), e o site troca sem sair do ar. Por segurança, ninguém deve usar o sistema por cerca de 30 minutos (passos 1 a 6).

Nos primeiros dias: olhar `dados_2_0_preservados` na auditoria (indica aba antiga aberta) e ligar os módulos aos poucos.

## Reverter
1. **Só o site** (primeira opção): `git revert` do merge na `main`; no ar em 1 min, mais até 10 min de cache. O banco pode ficar como está: a
   versão antiga funciona com as três migrações e os dados da 2.0 ficam guardados.
2. **Banco**, só se o problema for nele: `supabase/pendentes/fase1/reverter.sql`, depois de voltar o site. A proteção de V2 fica de propósito;
   tarefas, eventos e justificativas permanecem.
3. **Dados errados:** `backup.mjs extrair` e corrigir só a parte afetada. Restauração total é o último recurso, num projeto vazio.

Voltar à 2.0 depois: `aplicar.sql` de novo e publicar.

Reverter se: alguém não consegue entrar, os totais não batem, o pátio vê valores ou uma gravação some.
