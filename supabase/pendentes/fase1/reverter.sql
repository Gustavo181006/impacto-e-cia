-- REVERSÃO DA PRIMEIRA IMPLANTAÇÃO NO BANCO: retira o registro pelo escritório e os impedimentos, numa única transação.
-- GERADO por supabase/pendentes/fase1/gerar.py. Tarefas, eventos, justificativas e colunas com histórico FICAM.
-- A proteção de V2/V2R continua DE PROPÓSITO: sem ela, a versão anterior apagaria os dados da 2.0 ao salvar.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ==================== 20261223090000_registro_escritorio ====================
-- Reversão de 20261223090000_registro_escritorio.sql (PENDENTE). Sem perda de dados:
-- volta iniciar_tarefa/concluir_tarefa às versões de 20261222090000 e retira registrar_tarefa_escritorio.
-- As colunas novas, os eventos "parcial"/"corrigida" e as justificativas FICAM guardados (a versão anterior os ignora).
-- Para voltar também antes de 20261222090000, rode depois 20261222090000_impedimentos_patio_reverter.sql.

drop function if exists public.registrar_tarefa_escritorio(bigint, text, uuid, text, timestamptz, text, text, integer, text);
drop function if exists public.iniciar_tarefa(bigint, timestamptz);
drop function if exists public.concluir_tarefa(bigint, text, text[], timestamptz);

create function public.iniciar_tarefa(p_tarefa bigint)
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

create function public.concluir_tarefa(p_tarefa bigint, p_observacao text default null, p_fotos text[] default '{}')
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

do $$ declare f text; begin
  foreach f in array array['public.iniciar_tarefa(bigint)', 'public.concluir_tarefa(bigint,text,text[])'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- auxiliares usadas só pelas funções retiradas acima
drop function if exists privado.registro_superado(bigint, timestamptz);
drop function if exists privado.hora_execucao(timestamptz, timestamptz);

-- ==================== 20261222090000_impedimentos_patio ====================
-- Reversão de 20261222090000_impedimentos_patio.sql  (PENDENTE: só se a migração tiver sido aplicada)
-- Volta iniciar_tarefa, concluir_tarefa e a sincronização do pátio às versões anteriores e remove as colunas novas
-- de os_patio (são cópia calculada do documento do escritório; nada de origem é perdido).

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
    coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'nome', left(pc ->> 'nome', 120),
        'qtd', case when jsonb_typeof(pc -> 'qtd') = 'number' then pc -> 'qtd' else '0'::jsonb end,
        'origem', case when pc ->> 'origem' in ('Oficina','Seguradora','Cliente') then pc ->> 'origem' else 'Oficina' end,
        'orc', case when pc -> 'orc' = 'true'::jsonb then true end,
        'chegou', case when jsonb_typeof(pc -> 'chegou') = 'boolean' then pc -> 'chegou' end,
        'chegouEm', case when privado.ts(pc ->> 'chegouEm') is not null then to_jsonb(privado.ts(pc ->> 'chegouEm')) end)))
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

drop function if exists privado.impedimento_tarefa(bigint);
drop function if exists privado.motivo_patio(text);
alter table public.os_patio drop column if exists tarefas_impedidas;
alter table public.os_patio drop column if exists impedimento;
alter table public.os_patio drop column if exists etapa_x;

notify pgrst, 'reload schema';
commit;
