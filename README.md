# Impacto e Cia — sistema da oficina (online)

Sistema de gestão da **Impacto e Cia - Lanternagem e Pintura** (Governador Valadares - MG):
veículos/OS, estoque, financeiro, clientes, equipe, RH, recibos e relatórios.

- **Endereço:** https://gustavo181006.github.io/impacto-e-cia/sistema/
- **Telas:** pasta `site/`, publicada de graça no GitHub Pages a cada alteração (workflow "Publicar o site").
- **Banco, login e regras de acesso:** Supabase (projeto `impacto-e-cia`, São Paulo, plano gratuito).
- **Backups:** diários e automáticos no repositório **privado** `impacto-e-cia-backups`.

## Logins e papéis
Cada colaborador entra com **o próprio usuário** (ex.: `rafael.souza`) e senha. Há dois papéis:

| Papel | Acesso |
|---|---|
| **Administrador geral** | Tudo: OS, clientes, estoque, financeiro, RH, recibos, relatórios, usuários e registro de atividades |
| **Pátio** | Só os dados técnicos dos carros (placa, modelo, cor, etapa, prazo, serviços e peças) e as tarefas. Nunca vê cliente, telefone, valores, custos, estoque nem finanças |

Cada funcionário do pátio tem uma ou mais **funções** (Funileiro, Preparador, Pintor, Polidor, Montador,
Eletricista, Lavador; o administrador cria outras). Na ficha da OS, o administrador divide o serviço em
**partes** e escolhe a função e o **responsável** de cada uma (ou deixa livre: o primeiro da função que pegar vira
o responsável). O funcionário toca em **Iniciar** e **Concluir** (com observação e fotos). Fica salvo para sempre
quem fez cada parte, quando começou e quando terminou. Sem internet, o registro fica guardado no celular e é
enviado quando a conexão voltar (fotos precisam de internet).

As permissões são garantidas **no banco** (regras RLS e funções do Supabase), não só escondendo botões:
mesmo chamando a API direto, o pátio não recebe nada além do que está acima.

### Cadastro e primeiro acesso
1. Administrador → **Usuários e acesso → + Novo usuário**: nome, usuário, papel e funções.
2. O sistema mostra uma **senha provisória** (12 caracteres, vale 72 horas) uma única vez. Entregue pessoalmente.
3. No primeiro acesso o colaborador só vê a tela **Crie sua senha** (12+ caracteres, 3 de: minúscula, maiúscula,
   número, símbolo; sem o próprio usuário). Até trocar, o banco não entrega nenhum dado.
4. Esqueceu a senha: o administrador gera outra senha provisória. Saiu da oficina: **Desativar** (o acesso para na
   hora, o nome continua no histórico). 5 senhas erradas seguidas bloqueiam aquele usuário por 15 minutos.

## Orçamento do Cilia e peças
- **Importar orçamento (PDF):** em Veículos/OS ou na ficha da OS. O PDF exportado pelo Cilia é lido no próprio
  navegador (não é enviado a ninguém). O sistema cria a OS (ou junta à OS aberta com a mesma placa), lista as peças com
  o fornecimento de cada uma e confere a soma das peças com o "Total Peças" do PDF antes de salvar. Itens só de reparo
  e pintura viram solicitações da OS (o pátio vê). Reimportar o mesmo orçamento não duplica peças.
- **Peças da OS:** contagem por fornecimento (oficina, seguradora, cliente), "Chegou?" com a data de chegada e alerta no
  painel enquanto faltar peça. O pátio vê nome, fornecimento e se chegou; preços ficam só com o administrador.
- Só o PDF original do Cilia é aceito (foto ou digitalização não tem o texto para ler).

## Recibos
- **3 por folha A4:** cada recibo ocupa 1/3 da folha (21 × 9,9 cm), com linha tracejada para recortar.
  Nome e descrição muito longos usam uma letra um pouco menor para caber.
- **Recibos do dia:** escolha a data e clique em **Imprimir / salvar PDF**. Para um único arquivo PDF, escolha
  **Salvar como PDF** como impressora, com margens em **Padrão** e escala em **100%**.
- **Corrigir:** abre o recibo no formulário já preenchido. O número continua o mesmo e a versão anterior fica
  guardada no próprio recibo (`hist`).

## Demonstração (para avaliação externa)
`https://gustavo181006.github.io/impacto-e-cia/demo/` abre a MESMA tela do sistema com um banco simulado que vive só
no navegador de quem abre (dados fictícios criados na primeira visita, com datas relativas ao dia). Não conversa com o
Supabase de produção nem com nenhum servidor: não vê dados reais, não altera usuários reais e não envia nada.
- Entrar: `demo.admin` (administrador geral) ou `demo.patio` (pátio, pintor). Nesses usuários qualquer senha serve;
  usuários criados dentro da demonstração recebem senha provisória sorteada na hora.
- "Restaurar dados" (no topo) apaga o que foi feito e volta aos dados iniciais.
- A tela `site/demo/sistema/index.html` é GERADA: depois de mudar `site/sistema/index.html`, rode
  `python3 demo/gerar_demo.py` e `python3 testes/teste_demo.py`.
- Remover a demonstração: apagar `site/demo/`, `demo/` e `testes/teste_demo.py` e enviar (push). A produção não muda.

## Primeira configuração (instalação nova)
1. No painel do Supabase: **Edge Functions → Secrets → `CODIGO_INSTALACAO`** com um código só seu.
2. Abra o endereço do sistema: ele leva à tela de configuração inicial. Digite o código e crie o
   **administrador geral** (nome, usuário e senha forte). Os demais são cadastrados dentro do sistema.
3. Em **Authentication → Sign In / Providers**, desligue **"Allow new users to sign up"**.

## Instalar como app (celular e computador)
Abra o endereço no Chrome (Android/PC) ou Safari (iPhone) → **Instalar app** / **Adicionar à tela inicial**.

## Esqueceu a senha do administrador
Se houver outro administrador, ele gera uma senha provisória. Se for o único: painel do Supabase →
**Authentication → Users** → `<usuario>@impacto-e-cia.example.com` → **"…" → Update password**.

## Estrutura
```
site/                      telas (HTML/JS puro) + supabase-js em vendor/ + config.js (URL e chave PÚBLICA)
supabase/migrations/       tabelas, regras de acesso (RLS) e funções do banco
supabase/functions/admin/  função de servidor: instalação, login por usuário, senhas e cadastro (usa a chave secreta)
testes/                    teste das telas com um Supabase falso (python3 testes/teste_telas.py)
```
A chave em `site/config.js` é a **publishable** (feita para o navegador). A chave secreta nunca fica no código.

## WhatsApp
Desligado nesta versão. O módulo completo (Cloud API oficial) está no projeto original e pode ser
ligado depois com Edge Functions do Supabase.

---
Desenvolvido por Gustavo Ferreira
