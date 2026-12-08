-- Impacto e Cia: logins individuais por papel, funções do pátio e tarefas por OS.
-- Papéis: 'admin' (Administrador geral: tudo) e 'patio' (só dados técnicos do veículo e as tarefas).
-- O papel fica na tabela public.usuarios e é conferido A CADA leitura pelo banco (RLS), então
-- desativar alguém ou exigir troca de senha vale na hora, mesmo com a sessão aberta.

-- ===================== Usuários e funções =====================
create table public.usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  usuario text not null unique check (usuario ~ '^[a-z0-9._-]{3,30}$'),
  nome text not null check (char_length(btrim(nome)) between 2 and 80),
  papel text not null check (papel in ('admin','patio')),
  ativo boolean not null default true,
  deve_trocar_senha boolean not null default false,
  senha_provisoria_ate timestamptz,
  criado_em timestamptz not null default now(),
  ultimo_acesso timestamptz
);
alter table public.usuarios enable row level security;

create table public.funcoes (
  id bigint generated always as identity primary key,
  nome text not null check (char_length(btrim(nome)) between 2 and 40),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index funcoes_nome_unico on public.funcoes (lower(btrim(nome)));
alter table public.funcoes enable row level security;
insert into public.funcoes (nome) values ('Funileiro'),('Preparador'),('Pintor'),('Polidor'),('Montador'),('Eletricista'),('Lavador');

create table public.usuario_funcoes (
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  funcao_id bigint not null references public.funcoes(id),
  primary key (usuario_id, funcao_id)
);
create index usuario_funcoes_funcao on public.usuario_funcoes (funcao_id);
alter table public.usuario_funcoes enable row level security;

-- papel de quem chama: só existe se o usuário estiver ativo e já tiver trocado a senha provisória
create or replace function public.meu_papel() returns text
language sql stable security definer set search_path = '' as $$
  select papel from public.usuarios where id = auth.uid() and ativo and not deve_trocar_senha
$$;
-- compatibilidade com as funções antigas (escritorio = admin)
create or replace function public.meu_perfil() returns text
language sql stable security definer set search_path = '' as $$
  select case public.meu_papel() when 'admin' then 'escritorio' when 'patio' then 'patio' end
$$;
create or replace function public.tenho_funcao(p_funcao bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.usuario_funcoes where usuario_id = auth.uid() and funcao_id = p_funcao)
$$;

create policy "admin lê todos; cada um lê o seu" on public.usuarios for select to authenticated
  using ((select public.meu_papel()) = 'admin' or id = (select auth.uid()));
create policy "equipe lê as funções" on public.funcoes for select to authenticated
  using ((select public.meu_papel()) is not null);
create policy "admin cria funções" on public.funcoes for insert to authenticated
  with check ((select public.meu_papel()) = 'admin');
create policy "admin altera funções" on public.funcoes for update to authenticated
  using ((select public.meu_papel()) = 'admin') with check ((select public.meu_papel()) = 'admin');
create policy "admin lê todas; cada um lê as suas" on public.usuario_funcoes for select to authenticated
  using ((select public.meu_papel()) = 'admin' or usuario_id = (select auth.uid()));

-- estado do próprio login (funciona também antes da troca da senha provisória)
create or replace function public.meu_estado() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', u.id, 'usuario', u.usuario, 'nome', u.nome, 'papel', u.papel, 'ativo', u.ativo,
    'deve_trocar_senha', u.deve_trocar_senha, 'senha_provisoria_ate', u.senha_provisoria_ate,
    'funcoes', coalesce((select jsonb_agg(f.funcao_id order by f.funcao_id) from public.usuario_funcoes f where f.usuario_id = u.id), '[]'::jsonb))
  from public.usuarios u where u.id = auth.uid()
$$;

-- nomes e funções da equipe ativa (o pátio precisa ver quem fez cada parte; sem login, sem dados pessoais)
create or replace function public.equipe() returns table (id uuid, nome text, papel text, funcoes bigint[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.meu_papel() is null then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  return query select u.id, u.nome, u.papel,
    coalesce(array(select f.funcao_id from public.usuario_funcoes f where f.usuario_id = u.id order by 1), '{}')
  from public.usuarios u where u.ativo or public.meu_papel() = 'admin' order by u.nome;
end $$;

-- ===================== Dados do sistema: só o administrador =====================
drop policy if exists "ler documentos conforme o perfil" on public.sistema_doc;
create policy "só o administrador lê os documentos" on public.sistema_doc for select to authenticated
  using ((select public.meu_papel()) = 'admin');
drop policy if exists "escritório lê a auditoria" on public.auditoria;
create policy "administrador lê a auditoria" on public.auditoria for select to authenticated
  using ((select public.meu_papel()) = 'admin');
drop table if exists public.colaboradores;

-- ===================== OS vista pelo pátio (somente campos técnicos) =====================
-- Lista FECHADA de campos copiados do documento do administrador. Cliente, telefone, sinistro,
-- valores, custos, observações internas e histórico nunca entram aqui.
create table public.os_patio (
  id integer primary key,
  veiculo text, placa text, cor text,
  etapa smallint not null default 0 check (etapa between 0 and 10),
  entrada timestamptz, previsao timestamptz, desde_etapa timestamptz, entregue timestamptz,
  servicos jsonb not null default '[]'::jsonb,
  pecas jsonb not null default '[]'::jsonb,
  atualizado_em timestamptz not null default now()
);
alter table public.os_patio enable row level security;
create policy "equipe lê as OS" on public.os_patio for select to authenticated
  using ((select public.meu_papel()) in ('admin','patio'));

create or replace function privado.ts(t text) returns timestamptz
language plpgsql immutable set search_path = '' as $$
begin return t::timestamptz; exception when others then return null; end $$;

create or replace function privado.arr(j jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end
$$;

create or replace function privado.sincronizar_os_patio(p_operacional jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare lista jsonb := privado.arr(p_operacional -> 'OS');
begin
  delete from public.os_patio p where not exists (
    select 1 from jsonb_array_elements(lista) e where e ->> 'id' = p.id::text);
  insert into public.os_patio as p (id, veiculo, placa, cor, etapa, entrada, previsao, desde_etapa, entregue, servicos, pecas, atualizado_em)
  select (e ->> 'id')::int, left(e ->> 'veiculo', 120), left(e ->> 'placa', 20), left(e ->> 'cor', 40),
    case when (e ->> 'etapa') ~ '^\d{1,2}$' then least((e ->> 'etapa')::int, 10) else 0 end,
    privado.ts(e ->> 'entrada'), privado.ts(e ->> 'previsao'), privado.ts(e ->> 'desdeEtapa'), privado.ts(e ->> 'entregue'),
    coalesce((select jsonb_agg(left(s #>> '{}', 200)) from jsonb_array_elements(privado.arr(e -> 'sol')) s where jsonb_typeof(s) = 'string'), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('nome', left(pc ->> 'nome', 120),
        'qtd', case when jsonb_typeof(pc -> 'qtd') = 'number' then pc -> 'qtd' else '0'::jsonb end,
        'origem', left(pc ->> 'origem', 20)))
      from jsonb_array_elements(privado.arr(e -> 'pecas')) pc where jsonb_typeof(pc) = 'object'), '[]'::jsonb),
    now()
  from jsonb_array_elements(lista) e
  where jsonb_typeof(e) = 'object' and (e ->> 'id') ~ '^\d{1,9}$'
  on conflict (id) do update set veiculo = excluded.veiculo, placa = excluded.placa, cor = excluded.cor, etapa = excluded.etapa,
    entrada = excluded.entrada, previsao = excluded.previsao, desde_etapa = excluded.desde_etapa, entregue = excluded.entregue,
    servicos = excluded.servicos, pecas = excluded.pecas, atualizado_em = now()
  where (p.veiculo, p.placa, p.cor, p.etapa, p.entrada, p.previsao, p.desde_etapa, p.entregue, p.servicos, p.pecas)
    is distinct from (excluded.veiculo, excluded.placa, excluded.cor, excluded.etapa, excluded.entrada, excluded.previsao,
    excluded.desde_etapa, excluded.entregue, excluded.servicos, excluded.pecas);
end $$;
revoke all on function privado.sincronizar_os_patio(jsonb) from public;

create or replace function public.salvar_sistema(p_versao integer, p_operacional jsonb, p_restrito jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare atual integer; nova integer;
begin
  if public.meu_papel() is distinct from 'admin' then
    raise exception 'Somente o administrador pode alterar os dados.' using errcode = '42501';
  end if;
  if p_operacional is null or jsonb_typeof(p_operacional) <> 'object' then raise exception 'Documento operacional inválido.' using errcode = '22023'; end if;
  if p_restrito is null or jsonb_typeof(p_restrito) <> 'object' then raise exception 'Documento restrito inválido.' using errcode = '22023'; end if;
  select versao into atual from public.sistema_doc where chave = 'operacional' for update;
  if p_versao is distinct from atual then
    raise exception 'Os dados foram alterados em outro aparelho. Recarregue para ver a versão mais recente.' using errcode = 'P0409';
  end if;
  nova := atual + 1;
  update public.sistema_doc set valor = p_operacional, versao = nova, atualizado_em = now(), atualizado_por = auth.uid() where chave = 'operacional';
  update public.sistema_doc set valor = p_restrito, versao = nova, atualizado_em = now(), atualizado_por = auth.uid() where chave = 'restrito';
  perform privado.sincronizar_os_patio(p_operacional);
  insert into public.auditoria (usuario, perfil, acao, alvo) values (auth.uid(), 'admin', 'sistema_salvo', 'versao:' || nova);
  return nova;
end $$;

create or replace function public.registrar_evento(p_acao text, p_alvo text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.usuarios where id = auth.uid() and ativo) then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  if p_acao not in ('login','sair') then raise exception 'Evento inválido.' using errcode = '22023'; end if;
  insert into public.auditoria (usuario, perfil, acao, alvo)
    select auth.uid(), u.papel, p_acao, left(p_alvo, 200) from public.usuarios u where u.id = auth.uid();
end $$;

create or replace function public.sistema_configurado() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.usuarios where papel = 'admin' and ativo)
$$;

-- ===================== Tarefas da OS (quem fez cada parte) =====================
create table public.os_tarefas (
  id bigint generated always as identity primary key,
  os_id integer not null,
  ordem integer not null default 0,
  descricao text not null check (char_length(btrim(descricao)) between 2 and 120),
  funcao_id bigint not null references public.funcoes(id),
  responsavel uuid references public.usuarios(id),
  situacao text not null default 'pendente' check (situacao in ('pendente','em_andamento','concluida')),
  iniciada_em timestamptz,
  concluida_em timestamptz,
  concluida_por uuid references public.usuarios(id),
  observacao text check (observacao is null or char_length(observacao) <= 500),
  fotos text[] not null default '{}',
  criado_em timestamptz not null default now(),
  criado_por uuid references public.usuarios(id)
);
create index os_tarefas_os on public.os_tarefas (os_id, ordem);
create index os_tarefas_responsavel on public.os_tarefas (responsavel);
create index os_tarefas_funcao on public.os_tarefas (funcao_id);
create index os_tarefas_concluida_por on public.os_tarefas (concluida_por);
create index os_tarefas_criado_por on public.os_tarefas (criado_por);
alter table public.os_tarefas enable row level security;
create policy "equipe lê as tarefas" on public.os_tarefas for select to authenticated
  using ((select public.meu_papel()) in ('admin','patio'));

create table public.os_tarefa_eventos (
  id bigint generated always as identity primary key,
  tarefa_id bigint not null references public.os_tarefas(id) on delete cascade,
  os_id integer not null,
  tipo text not null check (tipo in ('criada','designada','trocada','liberada','pegou','iniciada','concluida','reaberta')),
  usuario uuid references public.usuarios(id),
  para uuid references public.usuarios(id),
  detalhe text check (detalhe is null or char_length(detalhe) <= 300),
  criado_em timestamptz not null default now()
);
create index os_tarefa_eventos_tarefa on public.os_tarefa_eventos (tarefa_id, criado_em);
create index os_tarefa_eventos_usuario on public.os_tarefa_eventos (usuario);
create index os_tarefa_eventos_para on public.os_tarefa_eventos (para);
alter table public.os_tarefa_eventos enable row level security;
create policy "equipe lê o histórico das tarefas" on public.os_tarefa_eventos for select to authenticated
  using ((select public.meu_papel()) in ('admin','patio'));

create or replace function privado.exigir_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.meu_papel() is distinct from 'admin' then raise exception 'Somente o administrador pode fazer isso.' using errcode = '42501'; end if;
end $$;
create or replace function privado.responsavel_valido(p_usuario uuid, p_funcao bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.usuarios u join public.usuario_funcoes f on f.usuario_id = u.id
    where u.id = p_usuario and u.ativo and u.papel = 'patio' and f.funcao_id = p_funcao)
$$;
revoke all on function privado.exigir_admin() from public;
revoke all on function privado.responsavel_valido(uuid, bigint) from public;

create or replace function public.criar_tarefa(p_os integer, p_descricao text, p_funcao bigint, p_responsavel uuid default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare novo bigint;
begin
  perform privado.exigir_admin();
  if not exists (select 1 from public.os_patio where id = p_os) then raise exception 'OS não encontrada. Salve a OS antes de criar tarefas.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_descricao, ''))) < 2 then raise exception 'Descreva a tarefa.' using errcode = '22023'; end if;
  if not exists (select 1 from public.funcoes where id = p_funcao and ativo) then raise exception 'Função inválida.' using errcode = '22023'; end if;
  if p_responsavel is not null and not privado.responsavel_valido(p_responsavel, p_funcao) then
    raise exception 'Este funcionário não está ativo ou não tem essa função.' using errcode = '22023'; end if;
  insert into public.os_tarefas (os_id, ordem, descricao, funcao_id, responsavel, criado_por)
    values (p_os, coalesce((select max(ordem) from public.os_tarefas where os_id = p_os), 0) + 1, btrim(p_descricao), p_funcao, p_responsavel, auth.uid())
    returning id into novo;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario) values (novo, p_os, 'criada', auth.uid());
  if p_responsavel is not null then
    insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, para) values (novo, p_os, 'designada', auth.uid(), p_responsavel);
  end if;
  return novo;
end $$;

create or replace function public.designar_tarefa(p_tarefa bigint, p_responsavel uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas;
begin
  perform privado.exigir_admin();
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.situacao = 'concluida' then raise exception 'Tarefa já concluída. Reabra antes de trocar o responsável.' using errcode = '22023'; end if;
  if p_responsavel is not distinct from t.responsavel then return; end if;
  if p_responsavel is not null and not privado.responsavel_valido(p_responsavel, t.funcao_id) then
    raise exception 'Este funcionário não está ativo ou não tem essa função.' using errcode = '22023'; end if;
  update public.os_tarefas set responsavel = p_responsavel, situacao = 'pendente', iniciada_em = null where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, para, detalhe)
    values (p_tarefa, t.os_id, case when p_responsavel is null then 'liberada' when t.responsavel is null then 'designada' else 'trocada' end,
            auth.uid(), p_responsavel, left(nullif(btrim(coalesce(p_motivo, '')), ''), 300));
end $$;

create or replace function public.reabrir_tarefa(p_tarefa bigint, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas;
begin
  perform privado.exigir_admin();
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found or t.situacao <> 'concluida' then raise exception 'Só uma tarefa concluída pode ser reaberta.' using errcode = '22023'; end if;
  update public.os_tarefas set situacao = case when responsavel is null then 'pendente' else 'em_andamento' end, concluida_em = null, concluida_por = null where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, detalhe) values (p_tarefa, t.os_id, 'reaberta', auth.uid(), left(nullif(btrim(coalesce(p_motivo, '')), ''), 300));
end $$;

create or replace function public.excluir_tarefa(p_tarefa bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas;
begin
  perform privado.exigir_admin();
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then return; end if;
  if t.situacao <> 'pendente' then raise exception 'Só uma tarefa que ainda não começou pode ser excluída.' using errcode = '22023'; end if;
  delete from public.os_tarefas where id = p_tarefa;
  insert into public.auditoria (usuario, perfil, acao, alvo) values (auth.uid(), 'admin', 'tarefa_excluida', 'OS ' || t.os_id || ': ' || left(t.descricao, 120));
end $$;

create or replace function public.pegar_tarefa(p_tarefa bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Só funcionários do pátio pegam tarefas.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if not public.tenho_funcao(t.funcao_id) then raise exception 'Esta tarefa é de outra função.' using errcode = '42501'; end if;
  if t.responsavel is not null then raise exception 'Outra pessoa já pegou esta tarefa.' using errcode = '22023'; end if;
  if t.situacao <> 'pendente' then raise exception 'Esta tarefa não está disponível.' using errcode = '22023'; end if;
  update public.os_tarefas set responsavel = auth.uid() where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, para) values (p_tarefa, t.os_id, 'pegou', auth.uid(), auth.uid());
end $$;

create or replace function public.iniciar_tarefa(p_tarefa bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if t.situacao = 'em_andamento' then return; end if;
  if t.situacao <> 'pendente' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  update public.os_tarefas set situacao = 'em_andamento', iniciada_em = now() where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario) values (p_tarefa, t.os_id, 'iniciada', auth.uid());
end $$;

create or replace function public.concluir_tarefa(p_tarefa bigint, p_observacao text default null, p_fotos text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; f text; prefixo text;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if t.situacao = 'concluida' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  if char_length(coalesce(p_observacao, '')) > 500 then raise exception 'Observação muito longa (máximo 500 caracteres).' using errcode = '22023'; end if;
  if coalesce(array_length(p_fotos, 1), 0) > 6 then raise exception 'No máximo 6 fotos por tarefa.' using errcode = '22023'; end if;
  prefixo := t.os_id || '/' || t.id || '/';
  foreach f in array coalesce(p_fotos, '{}') loop
    if left(f, char_length(prefixo)) <> prefixo or not exists (
        select 1 from storage.objects o where o.bucket_id = 'fotos-os' and o.name = f and o.owner_id = auth.uid()::text) then
      raise exception 'Foto inválida.' using errcode = '22023';
    end if;
  end loop;
  update public.os_tarefas set situacao = 'concluida', iniciada_em = coalesce(iniciada_em, now()), concluida_em = now(),
    concluida_por = auth.uid(), observacao = nullif(btrim(coalesce(p_observacao, '')), ''), fotos = coalesce(p_fotos, '{}')
    where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, detalhe)
    values (p_tarefa, t.os_id, 'concluida', auth.uid(), left(nullif(btrim(coalesce(p_observacao, '')), ''), 300));
end $$;

-- ===================== Fotos (armazenamento privado) =====================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-os', 'fotos-os', false, 1048576, array['image/jpeg','image/webp','image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "equipe vê as fotos das OS" on storage.objects for select to authenticated
  using (bucket_id = 'fotos-os' and (select public.meu_papel()) in ('admin','patio'));
create policy "responsável envia fotos da sua tarefa" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos-os' and (select public.meu_papel()) = 'patio'
    and exists (select 1 from public.os_tarefas t
      where t.os_id::text = (storage.foldername(name))[1] and t.id::text = (storage.foldername(name))[2]
        and t.responsavel = (select auth.uid()) and t.situacao <> 'concluida'));

-- ===================== Login por usuário: tentativas e sessões (só a função de servidor) =====================
create table privado.tentativas_login (
  id bigint generated always as identity primary key,
  usuario text not null,
  criado_em timestamptz not null default now()
);
create index tentativas_login_usuario on privado.tentativas_login (usuario, criado_em desc);

create or replace function public.login_falhas_recentes(p_usuario text) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from privado.tentativas_login where usuario = lower(p_usuario) and criado_em > now() - interval '15 minutes'
$$;
create or replace function public.login_registrar_falha(p_usuario text) returns void
language sql security definer set search_path = '' as $$
  delete from privado.tentativas_login where criado_em < now() - interval '1 day';
  insert into privado.tentativas_login (usuario) values (left(lower(p_usuario), 60));
$$;
create or replace function public.login_sucesso(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from privado.tentativas_login where usuario = (select usuario from public.usuarios where id = p_id);
  update public.usuarios set ultimo_acesso = now() where id = p_id;
$$;
create or replace function public.encerrar_sessoes(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from auth.refresh_tokens where user_id = p_id::text;
  delete from auth.sessions where user_id = p_id;
$$;

-- ===================== Permissões =====================
revoke all on table public.usuarios, public.funcoes, public.usuario_funcoes, public.os_patio, public.os_tarefas, public.os_tarefa_eventos from anon;
revoke insert, update, delete, truncate on table public.usuarios, public.usuario_funcoes, public.os_patio, public.os_tarefas, public.os_tarefa_eventos from authenticated;
revoke delete, truncate on table public.funcoes from authenticated;

do $$ declare f text; begin
  foreach f in array array['public.meu_papel()','public.meu_perfil()','public.tenho_funcao(bigint)','public.meu_estado()','public.equipe()',
    'public.criar_tarefa(integer,text,bigint,uuid)','public.designar_tarefa(bigint,uuid,text)','public.reabrir_tarefa(bigint,text)',
    'public.excluir_tarefa(bigint)','public.pegar_tarefa(bigint)','public.iniciar_tarefa(bigint)','public.concluir_tarefa(bigint,text,text[])',
    'public.salvar_sistema(integer,jsonb,jsonb)','public.registrar_evento(text,text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['public.login_falhas_recentes(text)','public.login_registrar_falha(text)','public.login_sucesso(uuid)','public.encerrar_sessoes(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

alter publication supabase_realtime add table public.os_tarefas, public.os_patio;

-- ===================== Logins que já existiam =====================
insert into public.usuarios (id, usuario, nome, papel)
select u.id, split_part(u.email, '@', 1),
  case u.raw_app_meta_data ->> 'perfil' when 'escritorio' then 'Escritório' else 'Pátio (login compartilhado)' end,
  case u.raw_app_meta_data ->> 'perfil' when 'escritorio' then 'admin' else 'patio' end
from auth.users u where u.raw_app_meta_data ->> 'perfil' in ('escritorio','patio')
on conflict (id) do nothing;
update auth.users u set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('papel', x.papel)
from public.usuarios x where x.id = u.id;

select privado.sincronizar_os_patio((select valor from public.sistema_doc where chave = 'operacional'));
