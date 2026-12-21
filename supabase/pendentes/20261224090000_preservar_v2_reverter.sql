-- Reversão de 20261224090000_preservar_v2.sql: volta salvar_sistema à versão de 20261207233000 (nenhum dado é alterado).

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

drop function if exists privado.manter_campos_pecas(jsonb, jsonb);
