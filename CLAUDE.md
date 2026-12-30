# Impacto e Cia (versão online) — guia para o Claude Code

Front-end estático em `site/` (GitHub Pages) + Supabase (Postgres, Auth, Realtime, Edge Function `admin`).
Projeto Supabase: `zztdgqxoafxkegabtdgx` (sa-east-1). Backups: repositório privado `impacto-e-cia-backups`.

## Regras que não podem ser quebradas
- Nenhuma senha, chave secreta (secret/service_role) ou dado da oficina neste repositório (ele é PÚBLICO).
  Só a chave publishable em `site/config.js`.
- Permissões no BANCO: o papel ('admin' | 'patio'; 'painel' só depois da migração em `supabase/pendentes/`) vem da tabela `public.usuarios`, lido por `public.meu_papel()`
  (nulo se o usuário estiver desativado ou ainda não trocou a senha provisória). Toda tabela nova: RLS ligado +
  políticas por papel. Escrita do pátio só por funções (`pegar_tarefa`, `iniciar_tarefa`, `concluir_tarefa`).
- O pátio nunca recebe cliente, telefone, sinistro, valores, custos, estoque ou finanças, nem chamando a API direto.
  Ele só lê `os_patio` (lista FECHADA de campos copiada por `privado.sincronizar_os_patio` dentro de `salvar_sistema`),
  `os_tarefas`, `os_tarefa_eventos`, `funcoes` e `equipe()`. Teste isso a cada mudança.
- Usuários só pela Edge Function `admin` (criar_usuario, redefinir_senha, alterar_usuario); login por `entrar`
  (bloqueio após 5 erros). Sempre deve existir um administrador ativo.
- Rodapé "Desenvolvido por Gustavo Ferreira" em todas as telas.
- WhatsApp só pela Cloud API oficial da Meta. Não dizer que algo funciona sem testar.

## Dados
`sistema_doc`: duas linhas, `operacional` e `restrito`, só o administrador lê; `versao` para controle de conflito.
`usuarios`, `funcoes`, `usuario_funcoes`; `os_patio` (visão técnica das OS); `os_tarefas` + `os_tarefa_eventos`
(quem fez cada parte, só acrescenta); fotos no Storage privado `fotos-os/<os>/<tarefa>/`; `auditoria` (só admin lê).
Peças da OS: `origem` (Oficina|Seguradora|Cliente), `orc`, `chegou`, `chegouEm` no operacional; `preco` e o resumo
`orc` do orçamento só no restrito (`osFin.pecasPreco`, `osFin.orc`). Leitor do PDF do Cilia: `site/shared/orcamento-cilia.js`
(pdf.js em `site/vendor/pdfjs`). Nunca versionar orçamentos reais nem dados deles em testes (têm dados de clientes).
Mudanças de esquema: novo arquivo em `supabase/migrations/` + aplicar no projeto.

## Demonstração
`site/demo/` é uma cópia GERADA da tela (`python3 demo/gerar_demo.py`) que usa `site/demo/demo-supabase.js`, um banco
simulado só no navegador (localStorage `icdemo-*`), sem rede e sem dados reais. Ao mudar `site/sistema/index.html`,
gere de novo e rode `testes/teste_demo.py`. Nunca apontar a demonstração para o Supabase de produção.

## Versão 2.0 (branch `dev/impacto-2.0`)
Módulos em `site/modulos/` (ver `DESENVOLVIMENTO.md`). Dados novos em `operacional.V2` e `restrito.V2R`; `o.etapa` fica
sempre 0–10 (etapas 11/12 em `o.etapaX`). Migrações ainda não aplicadas ficam em `supabase/pendentes/`.
Testes: `testes/teste_telas.py`, `testes/teste_demo.py`, `testes/teste_v2.py`, `testes/teste_estabilizacao.py`, `testes/teste_registro_escritorio.py` `testes/teste_financeiro.py` e `testes/teste_sessao.py` devem passar.
Financeiro (`site/modulos/v2-financeiro.js`): valores totais por OS em `V2R.fin.os`; campo null = não informado e NUNCA vale zero (o lucro fica “a apurar”). Livro único `FIN`:
despesa, folha (`func`,`nat`) e conta de veículo (`os`) são o mesmo registro. Conta com OS é pagamento de custo direto: entra no caixa, nunca nas despesas gerais. Receita no
faturamento (por padrão na entrega; `fat`/`fatDt` mudam), separado da etapa do pátio. Aporte, retirada, devolução e transferência ficam em `CAIXA` e nunca no lucro; repetidas têm chave (`rec`,`comp`). Orçado nunca vira aprovado sozinho. Anexos: balde `financeiro` (migração pendente `20261230090000`).
Sessão: "Permanecer conectado" guarda os tokens no localStorage; desmarcado, no sessionStorage. A senha nunca é guardada. Só recusa explícita do
servidor (RE_FIM) apaga a sessão; queda, pausa ou limite do servidor nunca apagam. Sair encerra só a sessão do aparelho.
O escritório registra tarefas do pátio por `registrar_tarefa_escritorio` (migração pendente `20261223090000`): nunca exigir o celular do funcionário.
Impedimentos: a regra fica em `V2N.impedimentos`; `o.bloq` é a projeção para o pátio (só motivo da lista fechada) e o banco recusa
iniciar/concluir tarefa impedida (migração pendente `20261222090000`). A versão antiga descarta `V2` ao salvar: backup antes de reverter.
