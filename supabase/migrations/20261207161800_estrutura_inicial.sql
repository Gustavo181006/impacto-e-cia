-- Impacto e Cia: estrutura do sistema da oficina.
-- Perfis: 'escritorio' (tudo) e 'patio' (operacional, sem financeiro). O perfil fica em app_metadata
-- do usuário (só o servidor altera) e é checado AQUI no banco, por RLS e pelas funções.

create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;

create or replace function public.meu_perfil() returns text
language sql stable set search_path = '' as $$
  select case when auth.jwt() -> 'app_metadata' ->> 'perfil' in ('escritorio','patio')
              then auth.jwt() -> 'app_metadata' ->> 'perfil' end
$$;

create or replace function public.sem_financeiro(j jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  chaves constant text[] := array['cobrado','recebido','mo','custos','custo','salario','valor','valores','bruto',
    'liquido','desconto','FIN','CAIXA','RECIBOS','OCORR','DOCS','ATIV','osFin','estoqueCusto','salarios','lucro','margem'];
  r jsonb; k text; v jsonb;
begin
  if j is null then return null; end if;
  if jsonb_typeof(j) = 'object' then
    r := '{}'::jsonb;
    for k, v in select * from jsonb_each(j) loop
      if not (k = any(chaves)) then r := r || jsonb_build_object(k, public.sem_financeiro(v)); end if;
    end loop;
    return r;
  elsif jsonb_typeof(j) = 'array' then
    return coalesce((select jsonb_agg(public.sem_financeiro(e) order by n) from jsonb_array_elements(j) with ordinality as t(e, n)), '[]'::jsonb);
  end if;
  return j;
end $$;

create table public.sistema_doc (
  chave text primary key check (chave in ('operacional','restrito')),
  valor jsonb not null default '{}'::jsonb check (jsonb_typeof(valor) = 'object'),
  versao integer not null default 0,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
insert into public.sistema_doc (chave) values ('operacional'), ('restrito');
alter table public.sistema_doc enable row level security;
create policy "ler documentos conforme o perfil" on public.sistema_doc for select to authenticated
  using ((chave = 'operacional' and (select public.meu_perfil()) in ('escritorio','patio'))
      or (chave = 'restrito' and (select public.meu_perfil()) = 'escritorio'));

create table public.colaboradores (
  id bigint generated always as identity primary key,
  nome text not null check (char_length(btrim(nome)) between 2 and 80),
  funcao text check (funcao is null or char_length(funcao) <= 60),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table public.colaboradores enable row level security;
create policy "equipe lê colaboradores" on public.colaboradores for select to authenticated
  using ((select public.meu_perfil()) in ('escritorio','patio'));
create policy "escritório cadastra" on public.colaboradores for insert to authenticated
  with check ((select public.meu_perfil()) = 'escritorio');
create policy "escritório altera" on public.colaboradores for update to authenticated
  using ((select public.meu_perfil()) = 'escritorio') with check ((select public.meu_perfil()) = 'escritorio');

create table public.auditoria (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  usuario uuid,
  perfil text,
  acao text not null check (char_length(acao) <= 60),
  alvo text check (alvo is null or char_length(alvo) <= 200),
  detalhe text check (detalhe is null or char_length(detalhe) <= 500)
);
create index auditoria_criado_em on public.auditoria (criado_em desc);
alter table public.auditoria enable row level security;
create policy "escritório lê a auditoria" on public.auditoria for select to authenticated
  using ((select public.meu_perfil()) = 'escritorio');

create or replace function public.registrar_evento(p_acao text, p_alvo text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.meu_perfil() is null then raise exception 'sem permissão' using errcode = '42501'; end if;
  if p_acao not in ('login','sair') then raise exception 'evento inválido' using errcode = '22023'; end if;
  insert into public.auditoria (usuario, perfil, acao, alvo) values (auth.uid(), public.meu_perfil(), p_acao, left(p_alvo, 200));
end $$;

create or replace function public.salvar_sistema(p_versao integer, p_operacional jsonb, p_restrito jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare atual integer; nova integer;
begin
  if public.meu_perfil() is distinct from 'escritorio' then
    raise exception 'Somente o escritório pode alterar os dados.' using errcode = '42501';
  end if;
  if p_operacional is null or jsonb_typeof(p_operacional) <> 'object' then raise exception 'Documento operacional inválido.' using errcode = '22023'; end if;
  if p_restrito is null or jsonb_typeof(p_restrito) <> 'object' then raise exception 'Documento restrito inválido.' using errcode = '22023'; end if;
  select versao into atual from public.sistema_doc where chave = 'operacional' for update;
  if p_versao is distinct from atual then
    raise exception 'Os dados foram alterados em outro aparelho. Recarregue para ver a versão mais recente.' using errcode = 'P0409';
  end if;
  nova := atual + 1;
  update public.sistema_doc set valor = public.sem_financeiro(p_operacional), versao = nova, atualizado_em = now(), atualizado_por = auth.uid() where chave = 'operacional';
  update public.sistema_doc set valor = p_restrito, versao = nova, atualizado_em = now(), atualizado_por = auth.uid() where chave = 'restrito';
  insert into public.auditoria (usuario, perfil, acao, alvo) values (auth.uid(), 'escritorio', 'sistema_salvo', 'versao:' || nova);
  return nova;
end $$;

revoke execute on function public.salvar_sistema(integer, jsonb, jsonb) from public, anon;
revoke execute on function public.registrar_evento(text, text) from public, anon;
grant execute on function public.salvar_sistema(integer, jsonb, jsonb) to authenticated;
grant execute on function public.registrar_evento(text, text) to authenticated;
revoke all on table public.sistema_doc, public.colaboradores, public.auditoria from anon;

create table privado.tentativas_instalacao (id bigint generated always as identity primary key, criado_em timestamptz not null default now());

alter publication supabase_realtime add table public.sistema_doc;
