# Impacto e Cia — sistema da oficina (online)

Sistema de gestão da **Impacto e Cia - Lanternagem e Pintura** (Governador Valadares - MG):
veículos/OS, estoque, financeiro, clientes, equipe, RH, recibos e relatórios.

- **Endereço:** https://gustavo181006.github.io/impacto-e-cia/sistema/
- **Telas:** pasta `site/`, publicada de graça no GitHub Pages a cada alteração (workflow "Publicar o site").
- **Banco, login e regras de acesso:** Supabase (projeto `impacto-e-cia`, São Paulo, plano gratuito).
- **Backups:** diários e automáticos no repositório **privado** `impacto-e-cia-backups`.

## Logins
| Login | Acesso |
|---|---|
| `escritorio` | Tudo, inclusive financeiro, relatórios, senhas e registro de atividades |
| `patio` | Veículos/OS, estoque, clientes e dashboard, **só consulta**, sem nenhum dado financeiro |

As permissões são garantidas **no banco** (regras RLS e funções do Supabase), não só escondendo botões:
mesmo chamando a API direto, o pátio não recebe dados financeiros e não consegue gravar.

## Primeira configuração
1. No painel do Supabase: **Edge Functions → Secrets → `CODIGO_INSTALACAO`** com um código só seu.
2. Abra o endereço do sistema: ele leva à tela de configuração inicial. Digite o código e crie as
   senhas do `escritorio` e do `patio` (12+ caracteres, com 3 de: minúscula, maiúscula, número, símbolo).
3. Em **Authentication → Sign In / Providers**, desligue **"Allow new users to sign up"**.

## Instalar como app (celular e computador)
Abra o endereço no Chrome (Android/PC) ou Safari (iPhone) → **Instalar app** / **Adicionar à tela inicial**.

## Esqueceu a senha
- do `patio`: entre como `escritorio` → **Acesso e equipe** → Trocar senhas.
- do `escritorio`: painel do Supabase → **Authentication → Users** → `escritorio@impacto-e-cia.example.com`
  → **Reset password** não envia e-mail para esse endereço técnico; use **"…" → Update password** (ou peça ao responsável técnico).

## Estrutura
```
site/                      telas (HTML/JS puro) + supabase-js em vendor/ + config.js (URL e chave PÚBLICA)
supabase/migrations/       tabelas, regras de acesso (RLS) e funções do banco
supabase/functions/admin/  função de servidor: instalação e troca de senhas (usa a chave secreta do Supabase)
```
A chave em `site/config.js` é a **publishable** (feita para o navegador). A chave secreta nunca fica no código.

## WhatsApp
Desligado nesta versão. O módulo completo (Cloud API oficial) está no projeto original e pode ser
ligado depois com Edge Functions do Supabase.

---
Desenvolvido por Gustavo Ferreira
