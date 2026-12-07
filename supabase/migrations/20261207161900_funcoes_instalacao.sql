create or replace function public.sistema_configurado() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users where raw_app_meta_data ->> 'perfil' in ('escritorio','patio'))
$$;
revoke execute on function public.sistema_configurado() from public;
grant execute on function public.sistema_configurado() to anon, authenticated, service_role;

create or replace function public.instalacao_falhas_recentes() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from privado.tentativas_instalacao where criado_em > now() - interval '15 minutes'
$$;
create or replace function public.instalacao_registrar_falha() returns void
language sql security definer set search_path = '' as $$
  delete from privado.tentativas_instalacao where criado_em < now() - interval '1 day';
  insert into privado.tentativas_instalacao default values;
$$;
create or replace function public.auditoria_servidor(p_usuario uuid, p_perfil text, p_acao text, p_alvo text)
returns void language sql security definer set search_path = '' as $$
  insert into public.auditoria (usuario, perfil, acao, alvo) values (p_usuario, p_perfil, left(p_acao, 60), left(p_alvo, 200));
$$;
revoke execute on function public.instalacao_falhas_recentes() from public, anon, authenticated;
revoke execute on function public.instalacao_registrar_falha() from public, anon, authenticated;
revoke execute on function public.auditoria_servidor(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.instalacao_falhas_recentes() to service_role;
grant execute on function public.instalacao_registrar_falha() to service_role;
grant execute on function public.auditoria_servidor(uuid, text, text, text) to service_role;

revoke execute on function public.sem_financeiro(jsonb) from public, anon;
grant execute on function public.sem_financeiro(jsonb) to authenticated, service_role;
