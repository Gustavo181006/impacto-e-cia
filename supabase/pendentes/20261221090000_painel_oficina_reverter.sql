-- Reverte 20261221090000_painel_oficina.sql.
-- Antes: em Usuários e acesso, mude o papel dos logins "Painel" para Pátio e desative-os (só desativar não basta). Se ainda existir algum,
-- este script para com erro e não muda nada.
begin;
do $$ begin
  if exists (select 1 from public.usuarios where papel = 'painel') then
    raise exception 'Existem logins com papel painel. Remova-os antes de reverter.';
  end if;
end $$;
drop function if exists public.publicar_painel(jsonb);
drop function if exists public.ler_painel();
drop function if exists privado.limpar_painel(jsonb);
drop table if exists public.painel_estado;
create or replace function public.equipe() returns table (id uuid, nome text, papel text, funcoes bigint[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.meu_papel() is null then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  return query select u.id, u.nome, u.papel,
    coalesce(array(select f.funcao_id from public.usuario_funcoes f where f.usuario_id = u.id order by 1), '{}')
  from public.usuarios u where u.ativo or public.meu_papel() = 'admin' order by u.nome;
end $$;
alter table public.usuarios drop constraint if exists usuarios_papel_check;
alter table public.usuarios add constraint usuarios_papel_check check (papel in ('admin','patio'));
commit;
