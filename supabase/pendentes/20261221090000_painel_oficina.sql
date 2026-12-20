-- Impacto e Cia 2.0 — Painel da oficina (TV)
-- PREPARADA PARA ANÁLISE. NÃO APLICAR SEM AUTORIZAÇÃO. Reversão: supabase/pendentes/20261221090000_painel_oficina_reverter.sql
--
-- O que faz:
--   1. Novo papel 'painel' (login só leitura da TV). Ele NÃO lê nenhuma tabela: todas as políticas atuais
--      exigem meu_papel() = 'admin' ou in ('admin','patio'), então o painel continua sem acesso a OS, tarefas,
--      fotos, documentos, auditoria e usuários (exceto a própria linha).
--   2. Tabela public.painel_estado (uma linha) com a projeção publicada pelo escritório: lista fechada de campos
--      operacionais (sem cliente, telefone, sinistro, valores, salários ou RH). Sem políticas: só via RPC.
--   3. RPC publicar_painel (só admin) e ler_painel (painel ou admin).
--   4. equipe() passa a recusar o papel 'painel' (não precisa conhecer a equipe completa).
-- Nada aqui altera os documentos operacional/restrito nem os dados existentes.

begin;

alter table public.usuarios drop constraint if exists usuarios_papel_check;
alter table public.usuarios add constraint usuarios_papel_check check (papel in ('admin','patio','painel'));

create table if not exists public.painel_estado (
  id smallint primary key default 1 check (id = 1),
  dados jsonb not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references public.usuarios(id)
);
alter table public.painel_estado enable row level security;
revoke all on public.painel_estado from anon, authenticated;

-- remove do que for publicado qualquer chave fora da lista fechada (defesa caso a tela mande algo a mais)
create or replace function privado.limpar_painel(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'gerado', p->'gerado', 'empresa', p->'empresa',
    'pessoas', coalesce((select jsonb_agg(jsonb_build_object('nome', x->'nome',
        'agora', case when x->'agora' = 'null'::jsonb then null else jsonb_build_object('servico', x->'agora'->'servico', 'os', x->'agora'->'os', 'modelo', x->'agora'->'modelo', 'placa', x->'agora'->'placa') end,
        'proxima', case when x->'proxima' = 'null'::jsonb then null else jsonb_build_object('servico', x->'proxima'->'servico', 'os', x->'proxima'->'os', 'modelo', x->'proxima'->'modelo', 'placa', x->'proxima'->'placa') end))
      from jsonb_array_elements(case when jsonb_typeof(p->'pessoas') = 'array' then p->'pessoas' else '[]' end) x), '[]'),
    'veiculos', coalesce((select jsonb_agg(jsonb_build_object('os', x->'os', 'modelo', x->'modelo', 'placa', x->'placa', 'etapa', x->'etapa', 'situacao', x->'situacao', 'sk', x->'sk',
        'atrasado', x->'atrasado', 'prazo', x->'prazo', 'motivo', x->'motivo', 'prioridade', x->'prioridade'))
      from jsonb_array_elements(case when jsonb_typeof(p->'veiculos') = 'array' then p->'veiculos' else '[]' end) x), '[]'),
    'cabine', jsonb_build_object(
      'agora', case when p->'cabine'->'agora' is null or p->'cabine'->'agora' = 'null'::jsonb then null else jsonb_build_object('tipo', p->'cabine'->'agora'->'tipo', 'ini', p->'cabine'->'agora'->'ini', 'fim', p->'cabine'->'agora'->'fim', 'os', p->'cabine'->'agora'->'os', 'modelo', p->'cabine'->'agora'->'modelo') end,
      'proxima', case when p->'cabine'->'proxima' is null or p->'cabine'->'proxima' = 'null'::jsonb then null else jsonb_build_object('tipo', p->'cabine'->'proxima'->'tipo', 'ini', p->'cabine'->'proxima'->'ini', 'fim', p->'cabine'->'proxima'->'fim', 'os', p->'cabine'->'proxima'->'os', 'modelo', p->'cabine'->'proxima'->'modelo') end,
      'livreEm', p->'cabine'->'livreEm'),
    'prontos', coalesce((select jsonb_agg(jsonb_build_object('os', x->'os', 'modelo', x->'modelo', 'placa', x->'placa')) from jsonb_array_elements(case when jsonb_typeof(p->'prontos') = 'array' then p->'prontos' else '[]' end) x), '[]'),
    'entregasHoje', coalesce((select jsonb_agg(jsonb_build_object('os', x->'os', 'modelo', x->'modelo', 'placa', x->'placa')) from jsonb_array_elements(case when jsonb_typeof(p->'entregasHoje') = 'array' then p->'entregasHoje' else '[]' end) x), '[]'),
    'entregasAmanha', coalesce((select jsonb_agg(jsonb_build_object('os', x->'os', 'modelo', x->'modelo', 'placa', x->'placa')) from jsonb_array_elements(case when jsonb_typeof(p->'entregasAmanha') = 'array' then p->'entregasAmanha' else '[]' end) x), '[]')
  )
$$;
revoke all on function privado.limpar_painel(jsonb) from public;

create or replace function public.publicar_painel(p_dados jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_admin();
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then raise exception 'Dados do painel inválidos.' using errcode = '22023'; end if;
  if pg_column_size(p_dados) > 200000 then raise exception 'Dados do painel grandes demais.' using errcode = '22023'; end if;
  insert into public.painel_estado (id, dados, atualizado_em, atualizado_por) values (1, privado.limpar_painel(p_dados), now(), auth.uid())
  on conflict (id) do update set dados = excluded.dados, atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por;
end $$;

create or replace function public.ler_painel() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.meu_papel() is null or public.meu_papel() not in ('painel','admin') then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  return (select dados from public.painel_estado where id = 1);
end $$;

create or replace function public.equipe() returns table (id uuid, nome text, papel text, funcoes bigint[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.meu_papel() is null or public.meu_papel() = 'painel' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  return query select u.id, u.nome, u.papel,
    coalesce(array(select f.funcao_id from public.usuario_funcoes f where f.usuario_id = u.id order by 1), '{}')
  from public.usuarios u where u.ativo or public.meu_papel() = 'admin' order by u.nome;
end $$;

revoke all on function public.publicar_painel(jsonb) from public, anon;
revoke all on function public.ler_painel() from public, anon;
grant execute on function public.publicar_painel(jsonb) to authenticated;
grant execute on function public.ler_painel() to authenticated;

commit;
