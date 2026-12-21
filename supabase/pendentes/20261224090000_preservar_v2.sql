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
