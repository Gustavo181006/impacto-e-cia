-- Peças da OS para o pátio: inclui fornecimento (Oficina/Seguradora/Cliente) e chegada (sim/não e data).
-- Continua sendo uma lista FECHADA: preço, custo e valores do orçamento nunca entram em os_patio.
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

select privado.sincronizar_os_patio((select valor from public.sistema_doc where chave = 'operacional'));
