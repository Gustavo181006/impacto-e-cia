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
