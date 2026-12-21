-- Impacto e Cia 2.0 — a versão anterior do sistema não apaga os dados da 2.0 ao salvar
-- (PENDENTE: NÃO aplicada; revisar e testar em homologação). Independe das outras migrações pendentes.
-- Problema: a versão anterior grava só as chaves que conhece; ao salvar, o documento operacional perderia V2
-- (atividades, pendências, planos, cabine, qualidade…) e o restrito perderia V2R. Isso vale para uma reversão do site
-- e para uma ABA ANTIGA aberta durante a atualização (ela recebe a versão nova em tempo real e salva sem V2).
-- Solução no servidor: se o documento recebido não traz V2/V2R e o gravado traz, mantém o gravado e registra na auditoria.
-- Para apagar V2 de propósito, o cliente precisa enviar a chave (por exemplo, V2 vazio), nunca omiti-la.
-- As peças de cada OS também têm campos da 2.0 (situ, forn, prev, resp, obs, pid, hist) que a versão anterior deixa de fora:
-- quando quem salva é a versão anterior, eles são recolocados na mesma peça (mesma OS, código, nome e ordem de repetição).
-- Se ela mudou a chegada da peça, a situação guardada fica de fora (a 2.0 volta a deduzi-la pela chegada).
-- Aplicar ANTES de publicar a 2.0. Reversão: 20261224090000_preservar_v2_reverter.sql

create or replace function privado.manter_campos_pecas(p_novas jsonb, p_guardadas jsonb) returns jsonb
language sql immutable security definer set search_path = '' as $$
  with n as (
    select e as os, i from jsonb_array_elements(privado.arr(p_novas)) with ordinality x(e, i)
  ), g as (
    select distinct on (e ->> 'id') e ->> 'id' as id, e -> 'pecas' as pecas
    from jsonb_array_elements(privado.arr(p_guardadas)) e where jsonb_typeof(e) = 'object' order by e ->> 'id'
  )
  select coalesce(jsonb_agg(case when jsonb_typeof(n.os -> 'pecas') = 'array' and jsonb_typeof(g.pecas) = 'array' then
    jsonb_set(n.os, '{pecas}', coalesce((
      select jsonb_agg(coalesce(b.extra, '{}'::jsonb) || a.p order by a.i)
      from (select p, i, row_number() over (partition by p ->> 'cod', p ->> 'nome' order by i) as rep
            from jsonb_array_elements(n.os -> 'pecas') with ordinality y(p, i)) a
      left join lateral (
        select (select jsonb_object_agg(k, v) from jsonb_each(c.p) kv(k, v)
                where k in ('situ', 'forn', 'prev', 'resp', 'obs', 'pid', 'hist')
                  and not (k = 'situ' and c.p -> 'chegou' is distinct from a.p -> 'chegou')) as extra
        from (select p, row_number() over (partition by p ->> 'cod', p ->> 'nome' order by i) as rep
              from jsonb_array_elements(g.pecas) with ordinality z(p, i) where jsonb_typeof(p) = 'object') c
        where c.p ->> 'cod' is not distinct from a.p ->> 'cod' and c.p ->> 'nome' is not distinct from a.p ->> 'nome' and c.rep = a.rep
      ) b on true), '[]'::jsonb))
    else n.os end order by n.i), '[]'::jsonb)
  from n left join g on g.id = n.os ->> 'id'
$$;
revoke all on function privado.manter_campos_pecas(jsonb, jsonb) from public;

create or replace function public.salvar_sistema(p_versao integer, p_operacional jsonb, p_restrito jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare atual integer; nova integer; guardado_op jsonb; guardado_rs jsonb; preservou text := '';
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
      p_operacional := jsonb_set(p_operacional, '{OS}', privado.manter_campos_pecas(p_operacional -> 'OS', guardado_op -> 'OS'));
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
