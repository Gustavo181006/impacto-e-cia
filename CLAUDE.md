# Impacto e Cia (versão online) — guia para o Claude Code

Front-end estático em `site/` (GitHub Pages) + Supabase (Postgres, Auth, Realtime, Edge Function `admin`).
Projeto Supabase: `zztdgqxoafxkegabtdgx` (sa-east-1). Backups: repositório privado `impacto-e-cia-backups`.

## Regras que não podem ser quebradas
- Nenhuma senha, chave secreta (secret/service_role) ou dado da oficina neste repositório (ele é PÚBLICO).
  Só a chave publishable em `site/config.js`.
- Permissões no BANCO: o perfil vem de `app_metadata.perfil` ('escritorio' | 'patio'), lido por `public.meu_perfil()`.
  Toda tabela nova: RLS ligado + políticas por perfil. Gravação do sistema só pela função `salvar_sistema`,
  que remove chaves financeiras do documento operacional (`public.sem_financeiro`).
- O pátio nunca recebe dados financeiros, nem chamando a API direto. Teste isso a cada mudança.
- Rodapé "Desenvolvido por Gustavo Ferreira" em todas as telas.
- WhatsApp só pela Cloud API oficial da Meta. Não dizer que algo funciona sem testar.

## Dados
`sistema_doc`: duas linhas, `operacional` (escritório e pátio leem) e `restrito` (só escritório), com `versao`
para controle de conflito. `colaboradores`, `auditoria` (só escritório lê; escrita por funções).
Mudanças de esquema: novo arquivo em `supabase/migrations/` + aplicar no projeto.
