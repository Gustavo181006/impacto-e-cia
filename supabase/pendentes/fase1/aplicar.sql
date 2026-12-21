-- PRIMEIRA IMPLANTAÇÃO DA 2.0 NO BANCO: proteção de V2/V2R + impedimentos + registro pelo escritório, numa única transação.
-- GERADO por supabase/pendentes/fase1/gerar.py. NÃO APLICAR EM PRODUÇÃO SEM AUTORIZAÇÃO E SEM BACKUP CONFERIDO.
-- Não altera nem apaga registro algum. Reversão: reverter.sql
begin;
set local lock_timeout = '5s';        -- se alguém estiver usando as tabelas, desiste sem mudar nada, em vez de travar o sistema
set local statement_timeout = '60s';

-- 1. só continua se o banco estiver exatamente como foi conferido
do $conferir$
declare f record; v text;
begin
  for f in select * from (values ('public.salvar_sistema(integer,jsonb,jsonb)', 'd4982faeb64c7a120273c830d3f6fbe8 864536931bdc913a2d6b4407d9d9f76b'), ('public.iniciar_tarefa(bigint)', '591641e773eac9d69687d10e96b2275e'), ('public.concluir_tarefa(bigint,text,text[])', 'e3da35b9f54dc05d2aadbe391785e24c'), ('privado.sincronizar_os_patio(jsonb)', 'b780534973d21e30f56afd25395365c1')) x(nome, resumo) loop
    select md5(regexp_replace(prosrc, '\s+', ' ', 'g')) into v from pg_catalog.pg_proc where oid = pg_catalog.to_regprocedure(f.nome);
    if v is null or not v = any(string_to_array(f.resumo, ' ')) then
      raise exception 'PARADO, nada foi alterado: a função % não é a versão conferida (já aplicada ou modificada).', f.nome;
    end if;
  end loop;
end $conferir$;

-- ==================== 20261224090000_preservar_v2 ====================
-- Impacto e Cia 2.0 — a versão anterior do sistema não apaga os dados da 2.0 ao salvar
-- (PENDENTE: NÃO aplicada; revisar e testar em homologação). Independe das outras migrações pendentes.
-- Problema: a versão anterior grava só as chaves que conhece; ao salvar, o documento operacional perderia V2
-- (atividades, pendências, planos, cabine, qualidade…) e o restrito perderia V2R. Isso vale para uma reversão do site
-- e para uma ABA ANTIGA aberta durante a atualização (ela recebe a versão nova em tempo real e salva sem V2).
-- Solução no servidor: se o documento recebido não traz V2/V2R e o gravado traz, mantém o gravado e registra na auditoria.
-- Para apagar V2 de propósito, o cliente precisa enviar a chave (por exemplo, V2 vazio), nunca omiti-la.
-- As peças de cada OS também têm campos da 2.0 (situ, forn, prev, resp, obs, pid, hist) que a versão anterior deixa de fora.
-- Nenhuma versão publicada renomeia, remove ou reordena peças: só altera no lugar ou acrescenta no fim. Por isso a peça é
-- reconhecida pela POSIÇÃO, mesmo com nome ou código diferentes. Se a lista vier deslocada (não deveria), vale código + nome.
-- O que ainda assim não encontrar par NÃO é descartado: vai para V2.pecasSemPar, e a tela de peças mostra ao administrador.
-- Se a versão anterior mudou a chegada, a situação guardada fica de fora (a 2.0 volta a deduzi-la pela chegada).
-- Aplicar ANTES de publicar a 2.0. Reversão: 20261224090000_preservar_v2_reverter.sql

create or replace function privado.manter_campos_pecas(p_novas jsonb, p_guardadas jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c_campos constant text[] := array['situ', 'forn', 'prev', 'resp', 'obs', 'pid', 'hist'];
  r record; v_novas jsonb; v_velhas jsonb; n1 int; n2 int; v_pos boolean; i int; j int; v_par int; v_usadas int[]; v_extra jsonb;
  v_pecas jsonb; v_os jsonb[] := '{}'; v_sobras jsonb := '[]'::jsonb;
begin
  for r in
    select n.e as os, g.e as antiga
    from jsonb_array_elements(privado.arr(p_novas)) with ordinality n(e, ord)
    left join (select distinct on (x ->> 'id') x as e from jsonb_array_elements(privado.arr(p_guardadas)) x
               where jsonb_typeof(x) = 'object' order by x ->> 'id') g on g.e ->> 'id' = n.e ->> 'id'
    order by n.ord
  loop
    v_novas := privado.arr(r.os -> 'pecas'); v_velhas := privado.arr(r.antiga -> 'pecas');
    n1 := jsonb_array_length(v_novas); n2 := jsonb_array_length(v_velhas);
    if n2 = 0 then v_os := array_append(v_os, r.os); continue; end if;
    -- lista na mesma ordem? (nome diferente numa posição só é deslocamento se esse nome já existia na lista guardada)
    v_pos := n1 >= n2 and not exists (
      select 1 from generate_series(0, n2 - 1) k
      where (v_novas -> k -> 'cod', v_novas -> k -> 'nome') is distinct from (v_velhas -> k -> 'cod', v_velhas -> k -> 'nome')
        and exists (select 1 from jsonb_array_elements(v_velhas) y
          where (y -> 'cod', y -> 'nome') is not distinct from (v_novas -> k -> 'cod', v_novas -> k -> 'nome')));
    v_usadas := '{}'; v_pecas := '[]'::jsonb;
    for i in 0 .. n1 - 1 loop
      v_par := null;
      if v_pos then
        if i < n2 then v_par := i; end if;
      else
        for j in 0 .. n2 - 1 loop
          if not (j = any (v_usadas)) and (v_velhas -> j -> 'cod', v_velhas -> j -> 'nome') is not distinct from (v_novas -> i -> 'cod', v_novas -> i -> 'nome') then
            v_par := j; exit;
          end if;
        end loop;
      end if;
      v_extra := null;
      if v_par is not null then
        v_usadas := array_append(v_usadas, v_par);
        select jsonb_object_agg(kv.key, kv.value) into v_extra from jsonb_each(v_velhas -> v_par) kv
          where kv.key = any (c_campos)
            and not (kv.key = 'situ' and (v_velhas -> v_par -> 'chegou') is distinct from (v_novas -> i -> 'chegou'));
      end if;
      v_pecas := v_pecas || jsonb_build_array(coalesce(v_extra, '{}'::jsonb) || (v_novas -> i));
    end loop;
    for j in 0 .. n2 - 1 loop
      if not (j = any (v_usadas)) and (v_velhas -> j) ?| c_campos then
        v_sobras := v_sobras || jsonb_build_array(jsonb_build_object('os', r.os -> 'id', 'peca', v_velhas -> j, 'em', to_jsonb(now())));
      end if;
    end loop;
    v_os := array_append(v_os, jsonb_set(r.os, '{pecas}', v_pecas));
  end loop;
  return jsonb_build_object('os', to_jsonb(v_os), 'sobras', v_sobras);
end $$;
revoke all on function privado.manter_campos_pecas(jsonb, jsonb) from public;

create or replace function public.salvar_sistema(p_versao integer, p_operacional jsonb, p_restrito jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare atual integer; nova integer; guardado_op jsonb; guardado_rs jsonb; preservou text := ''; mescla jsonb;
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
  -- versão anterior do sistema (ou aba antiga aberta durante a atualização) não conhece V2/V2R e as deixaria de fora:
  -- se o documento recebido não traz a chave e o gravado traz, a chave gravada é mantida.
  select valor into guardado_op from public.sistema_doc where chave = 'operacional';
  select valor into guardado_rs from public.sistema_doc where chave = 'restrito';
  if not (p_operacional ? 'V2') and coalesce(guardado_op ? 'V2', false) then
    p_operacional := p_operacional || jsonb_build_object('V2', guardado_op -> 'V2'); preservou := preservou || ' V2';
    if jsonb_typeof(p_operacional -> 'OS') = 'array' then
      mescla := privado.manter_campos_pecas(p_operacional -> 'OS', guardado_op -> 'OS');
      p_operacional := jsonb_set(p_operacional, '{OS}', mescla -> 'os');
      if jsonb_array_length(mescla -> 'sobras') > 0 and jsonb_typeof(p_operacional -> 'V2') = 'object' then
        p_operacional := jsonb_set(p_operacional, '{V2,pecasSemPar}', privado.arr(p_operacional -> 'V2' -> 'pecasSemPar') || (mescla -> 'sobras'));
        preservou := preservou || ' pecasSemPar';
      end if;
    end if;
  end if;
  if not (p_restrito ? 'V2R') and coalesce(guardado_rs ? 'V2R', false) then
    p_restrito := p_restrito || jsonb_build_object('V2R', guardado_rs -> 'V2R'); preservou := preservou || ' V2R';
  end if;
  nova := atual + 1;
  update public.sistema_doc set valor = p_operacional, versao = nova, atualizado_em = now(), atualizado_por = auth.uid() where chave = 'operacional';
  update public.sistema_doc set valor = p_restrito, versao = nova, atualizado_em = now(), atualizado_por = auth.uid() where chave = 'restrito';
  perform privado.sincronizar_os_patio(p_operacional);
  insert into public.auditoria (usuario, perfil, acao, alvo) values (auth.uid(), 'admin', 'sistema_salvo', 'versao:' || nova);
  if preservou <> '' then
    insert into public.auditoria (usuario, perfil, acao, alvo) values (auth.uid(), 'admin', 'dados_2_0_preservados', 'versao:' || nova || ' chaves:' || btrim(preservou));
  end if;
  return nova;
end $$;

-- ==================== 20261222090000_impedimentos_patio ====================
-- Impacto e Cia 2.0 — impedimentos respeitados pelo pátio  (PENDENTE: NÃO aplicada; revisar e testar em homologação)
-- O escritório calcula, a cada gravação, o que está aguardando resolução (o.bloq no documento operacional).
-- Esta migração:
--   1. copia para os_patio só o MOTIVO genérico (lista fechada; nunca a descrição livre, o cliente ou valores),
--      a lista de tarefas impedidas/liberadas por exceção e a etapa precisa (11 desmontagem, 12 conferência final);
--   2. faz iniciar_tarefa e concluir_tarefa recusarem tarefa impedida (erro P0423), mesmo chamando a API direto.
-- Tarefas já concluídas, eventos e fotos não são alterados. Sem o.bloq (versão antiga do sistema), nada fica bloqueado.
-- Reversão: 20261222090000_impedimentos_patio_reverter.sql

alter table public.os_patio add column if not exists etapa_x smallint check (etapa_x is null or etapa_x in (11, 12));
alter table public.os_patio add column if not exists impedimento text check (impedimento is null or char_length(impedimento) <= 60);
alter table public.os_patio add column if not exists tarefas_impedidas jsonb not null default '[]'::jsonb
  check (jsonb_typeof(tarefas_impedidas) = 'array');

create or replace function privado.motivo_patio(m text) returns text
language sql immutable set search_path = '' as $$
  select case when m = any (array['Aguardando peça', 'Aguardando seguradora', 'Autorização complementar', 'Aguardando cliente', 'Falta de material', 'Aguardando outro setor', 'Equipamento indisponível', 'Aguardando serviço terceirizado', 'Pendência de documentação', 'Necessidade de retrabalho', 'Outros', 'Aguardando autorização', 'Orçamento recusado']) then m else 'Outros' end
$$;
revoke all on function privado.motivo_patio(text) from public;

create or replace function privado.sincronizar_os_patio(p_operacional jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare lista jsonb := privado.arr(p_operacional -> 'OS');
begin
  delete from public.os_patio p where not exists (
    select 1 from jsonb_array_elements(lista) e where e ->> 'id' = p.id::text);
  insert into public.os_patio as p (id, veiculo, placa, cor, etapa, entrada, previsao, desde_etapa, entregue, servicos, pecas, etapa_x, impedimento, tarefas_impedidas, atualizado_em)
  select (e ->> 'id')::int, left(e ->> 'veiculo', 120), left(e ->> 'placa', 20), left(e ->> 'cor', 40),
    case when (e ->> 'etapa') ~ '^\d{1,2}$' then least((e ->> 'etapa')::int, 10) else 0 end,
    privado.ts(e ->> 'entrada'), privado.ts(e ->> 'previsao'), privado.ts(e ->> 'desdeEtapa'), privado.ts(e ->> 'entregue'),
    coalesce((select jsonb_agg(left(s #>> '{}', 200)) from jsonb_array_elements(privado.arr(e -> 'sol')) s where jsonb_typeof(s) = 'string'), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'nome', left(pc ->> 'nome', 120),
        'qtd', case when jsonb_typeof(pc -> 'qtd') = 'number' then pc -> 'qtd' else '0'::jsonb end,
        'origem', case when pc ->> 'origem' in ('Oficina','Seguradora','Cliente') then pc ->> 'origem' else 'Oficina' end,
        'orc', case when pc -> 'orc' = 'true'::jsonb then true end,
        'chegou', case when jsonb_typeof(pc -> 'chegou') = 'boolean' then pc -> 'chegou' end,
        'chegouEm', case when privado.ts(pc ->> 'chegouEm') is not null then to_jsonb(privado.ts(pc ->> 'chegouEm')) end)))
      from jsonb_array_elements(privado.arr(e -> 'pecas')) pc where jsonb_typeof(pc) = 'object'), '[]'::jsonb),
    case when (e ->> 'etapaX') in ('11', '12') then (e ->> 'etapaX')::smallint end,
    case when jsonb_typeof(e -> 'bloq' -> 'total') = 'string' then privado.motivo_patio(e -> 'bloq' ->> 'total') end,
    coalesce((select jsonb_agg(case when x -> 'livre' = 'true'::jsonb then jsonb_build_object('id', (x ->> 'id')::bigint, 'livre', true)
        else jsonb_build_object('id', (x ->> 'id')::bigint, 'motivo', privado.motivo_patio(x ->> 'motivo')) end)
      from (select x from jsonb_array_elements(privado.arr(e -> 'bloq' -> 'tarefas')) x
            where jsonb_typeof(x) = 'object' and (x ->> 'id') ~ '^\d{1,12}$' limit 200) s), '[]'::jsonb),
    now()
  from jsonb_array_elements(lista) e
  where jsonb_typeof(e) = 'object' and (e ->> 'id') ~ '^\d{1,9}$'
  on conflict (id) do update set veiculo = excluded.veiculo, placa = excluded.placa, cor = excluded.cor, etapa = excluded.etapa,
    entrada = excluded.entrada, previsao = excluded.previsao, desde_etapa = excluded.desde_etapa, entregue = excluded.entregue,
    servicos = excluded.servicos, pecas = excluded.pecas,
    etapa_x = excluded.etapa_x, impedimento = excluded.impedimento, tarefas_impedidas = excluded.tarefas_impedidas, atualizado_em = now()
  where (p.veiculo, p.placa, p.cor, p.etapa, p.entrada, p.previsao, p.desde_etapa, p.entregue, p.servicos, p.pecas, p.etapa_x, p.impedimento, p.tarefas_impedidas)
    is distinct from (excluded.veiculo, excluded.placa, excluded.cor, excluded.etapa, excluded.entrada, excluded.previsao,
    excluded.desde_etapa, excluded.entregue, excluded.servicos, excluded.pecas, excluded.etapa_x, excluded.impedimento, excluded.tarefas_impedidas);
end $$;
revoke all on function privado.sincronizar_os_patio(jsonb) from public;

-- motivo pelo qual a tarefa não pode andar (null = pode): exceção do escritório > impedimento total > impedimento da tarefa
create or replace function privado.impedimento_tarefa(p_tarefa bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from jsonb_array_elements(o.tarefas_impedidas) x where (x ->> 'id')::bigint = t.id and x -> 'livre' = 'true'::jsonb) then null
    when o.impedimento is not null then o.impedimento
    else (select x ->> 'motivo' from jsonb_array_elements(o.tarefas_impedidas) x where (x ->> 'id')::bigint = t.id and x ? 'motivo' limit 1)
  end
  from public.os_tarefas t join public.os_patio o on o.id = t.os_id
  where t.id = p_tarefa
$$;
revoke all on function privado.impedimento_tarefa(bigint) from public;

create or replace function public.iniciar_tarefa(p_tarefa bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; v_imp text;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if t.situacao = 'em_andamento' then return; end if;
  if t.situacao <> 'concluida' then
    v_imp := privado.impedimento_tarefa(t.id);
    if v_imp is not null then raise exception 'Aguardando resolução: %. Fale com o escritório.', v_imp using errcode = 'P0423'; end if;
  end if;
  if t.situacao <> 'pendente' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  update public.os_tarefas set situacao = 'em_andamento', iniciada_em = now() where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario) values (p_tarefa, t.os_id, 'iniciada', auth.uid());
end $$;

create or replace function public.concluir_tarefa(p_tarefa bigint, p_observacao text default null, p_fotos text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; f text; prefixo text; v_imp text;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if t.situacao = 'concluida' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  if t.situacao <> 'concluida' then
    v_imp := privado.impedimento_tarefa(t.id);
    if v_imp is not null then raise exception 'Aguardando resolução: %. Fale com o escritório.', v_imp using errcode = 'P0423'; end if;
  end if;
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

-- recalcula a cópia do pátio com o documento atual (sem o.bloq gravado, os impedimentos ficam vazios até a próxima gravação)
select privado.sincronizar_os_patio((select valor from public.sistema_doc where chave = 'operacional'));

-- ==================== 20261223090000_registro_escritorio ====================
-- Impacto e Cia 2.0 — o escritório gerencia toda a produção, sem depender do celular dos funcionários
-- (PENDENTE: NÃO aplicada; revisar e testar em homologação). Requer 20261222090000_impedimentos_patio.sql antes.
--
-- 1. registrar_tarefa_escritorio (só administrador): iniciar, registrar conclusão, conclusão parcial e corrigir
--    um registro, em nome do funcionário responsável (ou de um executor externo, como polidor parceiro).
--    Cada evento separa: quem EXECUTOU (executado_por / executor_externo), quando executou (executado_em),
--    quem REGISTROU (usuario), quando registrou (criado_em), a origem (escritorio, terminal, patio, fila_offline)
--    e a justificativa (tabela própria, só o administrador lê). Impedimentos continuam valendo (P0423).
-- 2. iniciar_tarefa / concluir_tarefa (pátio) aceitam p_quando: a hora em que a ação aconteceu no celular
--    (fila offline). Se outra pessoa (o escritório) mexeu na tarefa depois dessa hora, o registro antigo é
--    recusado (P0410) e não sobrescreve nada.
-- Nada é apagado: só colunas e tabela novas; tarefas, eventos e fotos existentes ficam como estão.
-- Reversão (sem perda de dados): 20261223090000_registro_escritorio_reverter.sql

alter table public.os_tarefas
  add column if not exists executor_externo text check (executor_externo is null or char_length(executor_externo) between 2 and 80),
  add column if not exists progresso smallint check (progresso is null or progresso between 0 and 100),
  add column if not exists registrada_por uuid references public.usuarios(id),
  add column if not exists origem text check (origem is null or origem in ('patio', 'fila_offline', 'escritorio', 'terminal')),
  add column if not exists atualizada_em timestamptz;
create index if not exists os_tarefas_registrada_por on public.os_tarefas (registrada_por);

alter table public.os_tarefa_eventos
  add column if not exists executado_por uuid references public.usuarios(id),
  add column if not exists executor_externo text check (executor_externo is null or char_length(executor_externo) between 2 and 80),
  add column if not exists executado_em timestamptz,
  add column if not exists origem text check (origem is null or origem in ('patio', 'fila_offline', 'escritorio', 'terminal'));
create index if not exists os_tarefa_eventos_executado_por on public.os_tarefa_eventos (executado_por);
alter table public.os_tarefa_eventos drop constraint if exists os_tarefa_eventos_tipo_check;
alter table public.os_tarefa_eventos add constraint os_tarefa_eventos_tipo_check
  check (tipo in ('criada', 'designada', 'trocada', 'liberada', 'pegou', 'iniciada', 'concluida', 'reaberta', 'parcial', 'corrigida'));

-- justificativas: texto livre do escritório, fora do alcance do pátio
create table if not exists public.os_tarefa_justificativas (
  evento_id bigint primary key references public.os_tarefa_eventos(id) on delete cascade,
  os_id integer not null,
  texto text not null check (char_length(btrim(texto)) between 3 and 300),
  criado_em timestamptz not null default now()
);
create index if not exists os_tarefa_justificativas_os on public.os_tarefa_justificativas (os_id);
alter table public.os_tarefa_justificativas enable row level security;
drop policy if exists "administrador lê as justificativas" on public.os_tarefa_justificativas;
create policy "administrador lê as justificativas" on public.os_tarefa_justificativas for select to authenticated
  using ((select public.meu_papel()) = 'admin');
revoke all on table public.os_tarefa_justificativas from anon;
grant select on table public.os_tarefa_justificativas to authenticated; -- explícito: projetos novos podem não conceder por padrão (o RLS limita ao administrador)
revoke insert, update, delete, truncate on table public.os_tarefa_justificativas from authenticated;

-- registro guardado no celular ficou para trás: alguém (o escritório) mexeu na tarefa depois da hora do registro
create or replace function privado.registro_superado(p_tarefa bigint, p_quando timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_quando is not null and exists (select 1 from public.os_tarefa_eventos e
    where e.tarefa_id = p_tarefa and e.usuario is distinct from auth.uid() and e.criado_em > p_quando)
$$;
revoke all on function privado.registro_superado(bigint, timestamptz) from public;

create or replace function privado.hora_execucao(p_quando timestamptz, p_minimo timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select greatest(least(coalesce(p_quando, now()), now()), coalesce(p_minimo, '-infinity'::timestamptz))
$$;
revoke all on function privado.hora_execucao(timestamptz, timestamptz) from public;

-- ---------- pátio: mesmas regras, agora com a hora da ação e a recusa de registro antigo ----------
drop function if exists public.iniciar_tarefa(bigint);
create function public.iniciar_tarefa(p_tarefa bigint, p_quando timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; v_imp text; v_quando timestamptz; v_origem text;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if privado.registro_superado(t.id, p_quando) then
    raise exception 'O escritório atualizou esta tarefa depois deste registro guardado no celular. Ele foi descartado; confira a situação atual.' using errcode = 'P0410';
  end if;
  if t.situacao = 'em_andamento' then return; end if;
  if t.situacao <> 'concluida' then
    v_imp := privado.impedimento_tarefa(t.id);
    if v_imp is not null then raise exception 'Aguardando resolução: %. Fale com o escritório.', v_imp using errcode = 'P0423'; end if;
  end if;
  if t.situacao <> 'pendente' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  v_quando := privado.hora_execucao(p_quando, t.criado_em);
  v_origem := case when p_quando is not null and p_quando < now() - interval '2 minutes' then 'fila_offline' else 'patio' end;
  update public.os_tarefas set situacao = 'em_andamento', iniciada_em = v_quando, registrada_por = auth.uid(), origem = v_origem, atualizada_em = now()
    where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, executado_por, executado_em, origem)
    values (p_tarefa, t.os_id, 'iniciada', auth.uid(), auth.uid(), v_quando, v_origem);
end $$;

drop function if exists public.concluir_tarefa(bigint, text, text[]);
create function public.concluir_tarefa(p_tarefa bigint, p_observacao text default null, p_fotos text[] default '{}', p_quando timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; f text; prefixo text; v_imp text; v_quando timestamptz; v_origem text;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if privado.registro_superado(t.id, p_quando) then
    raise exception 'O escritório atualizou esta tarefa depois deste registro guardado no celular. Ele foi descartado; confira a situação atual.' using errcode = 'P0410';
  end if;
  if t.situacao = 'concluida' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  v_imp := privado.impedimento_tarefa(t.id);
  if v_imp is not null then raise exception 'Aguardando resolução: %. Fale com o escritório.', v_imp using errcode = 'P0423'; end if;
  if char_length(coalesce(p_observacao, '')) > 500 then raise exception 'Observação muito longa (máximo 500 caracteres).' using errcode = '22023'; end if;
  if coalesce(array_length(p_fotos, 1), 0) > 6 then raise exception 'No máximo 6 fotos por tarefa.' using errcode = '22023'; end if;
  prefixo := t.os_id || '/' || t.id || '/';
  foreach f in array coalesce(p_fotos, '{}') loop
    if left(f, char_length(prefixo)) <> prefixo or not exists (
        select 1 from storage.objects o where o.bucket_id = 'fotos-os' and o.name = f and o.owner_id = auth.uid()::text) then
      raise exception 'Foto inválida.' using errcode = '22023';
    end if;
  end loop;
  v_quando := privado.hora_execucao(p_quando, coalesce(t.iniciada_em, t.criado_em));
  v_origem := case when p_quando is not null and p_quando < now() - interval '2 minutes' then 'fila_offline' else 'patio' end;
  update public.os_tarefas set situacao = 'concluida', iniciada_em = coalesce(iniciada_em, v_quando), concluida_em = v_quando,
    concluida_por = auth.uid(), executor_externo = null, progresso = 100, observacao = nullif(btrim(coalesce(p_observacao, '')), ''), fotos = coalesce(p_fotos, '{}'),
    registrada_por = auth.uid(), origem = v_origem, atualizada_em = now()
    where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, detalhe, executado_por, executado_em, origem)
    values (p_tarefa, t.os_id, 'concluida', auth.uid(), left(nullif(btrim(coalesce(p_observacao, '')), ''), 300), auth.uid(), v_quando, v_origem);
end $$;

-- ---------- escritório: registro em nome do funcionário ----------
create or replace function public.registrar_tarefa_escritorio(
  p_tarefa bigint, p_acao text, p_executor uuid default null, p_externo text default null, p_quando timestamptz default null,
  p_justificativa text default null, p_observacao text default null, p_progresso integer default null, p_origem text default 'escritorio')
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; v_quando timestamptz; v_exe uuid; v_ext text; v_just text; v_obs text; v_imp text; v_tipo text; v_det text; v_ev bigint;
begin
  perform privado.exigir_admin();
  if p_acao is null or p_acao not in ('iniciar', 'concluir', 'parcial', 'corrigir') then raise exception 'Ação inválida.' using errcode = '22023'; end if;
  if p_origem is null or p_origem not in ('escritorio', 'terminal') then raise exception 'Origem inválida.' using errcode = '22023'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  v_just := nullif(btrim(coalesce(p_justificativa, '')), '');
  v_obs := nullif(btrim(coalesce(p_observacao, '')), '');
  v_ext := nullif(btrim(coalesce(p_externo, '')), '');
  if v_just is not null and char_length(v_just) not between 3 and 300 then raise exception 'Justificativa entre 3 e 300 caracteres.' using errcode = '22023'; end if;
  if char_length(coalesce(v_obs, '')) > 500 then raise exception 'Observação muito longa (máximo 500 caracteres).' using errcode = '22023'; end if;
  if v_ext is not null and char_length(v_ext) not between 2 and 80 then raise exception 'Nome do executor externo entre 2 e 80 caracteres.' using errcode = '22023'; end if;
  if p_executor is not null and v_ext is not null then raise exception 'Informe o funcionário ou o executor externo, não os dois.' using errcode = '22023'; end if;
  v_exe := case when v_ext is null then coalesce(p_executor, t.responsavel) end;
  if v_exe is null and v_ext is null then raise exception 'Informe quem executou o serviço.' using errcode = '22023'; end if;
  if v_exe is not null and not privado.responsavel_valido(v_exe, t.funcao_id) then
    raise exception 'Este funcionário não está ativo ou não tem essa função.' using errcode = '22023'; end if;
  v_quando := coalesce(p_quando, now());
  if v_quando > now() + interval '5 minutes' then raise exception 'A hora da execução não pode estar no futuro.' using errcode = '22023'; end if;
  if v_quando < t.criado_em then raise exception 'A execução não pode ser anterior à criação da tarefa.' using errcode = '22023'; end if;
  -- correção, registro com hora passada ou execução por outra pessoa exigem justificativa
  if v_just is null and (p_acao = 'corrigir' or v_quando < now() - interval '30 minutes' or v_ext is not null
      or (t.responsavel is not null and v_exe is distinct from t.responsavel)) then
    raise exception 'Informe a justificativa (correção, hora passada ou execução por outra pessoa).' using errcode = '22023';
  end if;
  if p_acao <> 'corrigir' then
    if t.situacao = 'concluida' then raise exception 'Esta tarefa já foi concluída. Use “Corrigir registro”.' using errcode = '22023'; end if;
    v_imp := privado.impedimento_tarefa(t.id);
    if v_imp is not null then raise exception 'Aguardando resolução: %. Resolva a pendência ou registre uma exceção.', v_imp using errcode = 'P0423'; end if;
  end if;
  if p_acao = 'iniciar' then
    if t.situacao = 'em_andamento' then raise exception 'Esta tarefa já está em andamento.' using errcode = '22023'; end if;
    update public.os_tarefas set situacao = 'em_andamento', iniciada_em = v_quando, responsavel = coalesce(v_exe, responsavel), executor_externo = v_ext,
      registrada_por = auth.uid(), origem = p_origem, atualizada_em = now() where id = t.id;
    v_tipo := 'iniciada';
  elsif p_acao = 'parcial' then
    if p_progresso is null or p_progresso not between 1 and 99 then raise exception 'Informe quanto foi feito (1 a 99%%).' using errcode = '22023'; end if;
    update public.os_tarefas set situacao = 'em_andamento', iniciada_em = coalesce(iniciada_em, v_quando), progresso = p_progresso,
      responsavel = coalesce(v_exe, responsavel), executor_externo = v_ext, registrada_por = auth.uid(), origem = p_origem, atualizada_em = now() where id = t.id;
    v_tipo := 'parcial'; v_det := p_progresso || '% feito';
  elsif p_acao = 'concluir' then
    update public.os_tarefas set situacao = 'concluida', iniciada_em = coalesce(iniciada_em, v_quando), concluida_em = v_quando, concluida_por = v_exe,
      executor_externo = v_ext, progresso = 100, observacao = coalesce(v_obs, observacao), responsavel = coalesce(v_exe, responsavel),
      registrada_por = auth.uid(), origem = p_origem, atualizada_em = now() where id = t.id;
    v_tipo := 'concluida';
  else
    if t.situacao <> 'concluida' then raise exception 'Só um registro de conclusão pode ser corrigido.' using errcode = '22023'; end if;
    v_det := 'Antes: ' || coalesce((select nome from public.usuarios where id = t.concluida_por), t.executor_externo, '—') || ', ' ||
      coalesce(to_char(t.concluida_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'), '—');
    update public.os_tarefas set concluida_em = v_quando, iniciada_em = least(coalesce(iniciada_em, v_quando), v_quando), concluida_por = v_exe,
      executor_externo = v_ext, responsavel = coalesce(v_exe, responsavel), registrada_por = auth.uid(), origem = p_origem, atualizada_em = now() where id = t.id;
    v_tipo := 'corrigida';
  end if;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, detalhe, executado_por, executor_externo, executado_em, origem)
    values (t.id, t.os_id, v_tipo, auth.uid(), left(coalesce(v_det, v_obs), 300), v_exe, v_ext, v_quando, p_origem)
    returning id into v_ev;
  if v_just is not null then insert into public.os_tarefa_justificativas (evento_id, os_id, texto) values (v_ev, t.os_id, v_just); end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.iniciar_tarefa(bigint,timestamptz)', 'public.concluir_tarefa(bigint,text,text[],timestamptz)',
    'public.registrar_tarefa_escritorio(bigint,text,uuid,text,timestamptz,text,text,integer,text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- a API passa a conhecer as funções novas
notify pgrst, 'reload schema';
commit;
