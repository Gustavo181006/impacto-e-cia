-- Impacto e Cia — anexos do financeiro (boletos e comprovantes)
-- PREPARADA PARA ANÁLISE. NÃO APLICAR SEM AUTORIZAÇÃO. Reversão: supabase/pendentes/20261230090000_anexos_financeiro_reverter.sql
--
-- O que faz: cria o balde PRIVADO "financeiro" no armazenamento e três permissões, todas só do administrador
-- (ver, enviar e remover). Pátio e televisão não têm acesso. Limite de 10 MB; só PDF, JPG, PNG e WebP.
-- Não toca em nenhuma tabela, função ou registro existente. Sem ela o financeiro funciona; só os anexos ficam indisponíveis.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('financeiro', 'financeiro', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "administrador vê os anexos do financeiro" on storage.objects;
create policy "administrador vê os anexos do financeiro" on storage.objects for select to authenticated
  using (bucket_id = 'financeiro' and (select public.meu_papel()) = 'admin');
drop policy if exists "administrador envia anexos do financeiro" on storage.objects;
create policy "administrador envia anexos do financeiro" on storage.objects for insert to authenticated
  with check (bucket_id = 'financeiro' and (select public.meu_papel()) = 'admin' and (storage.foldername(name))[1] = 'despesa');
drop policy if exists "administrador remove anexos do financeiro" on storage.objects;
create policy "administrador remove anexos do financeiro" on storage.objects for delete to authenticated
  using (bucket_id = 'financeiro' and (select public.meu_papel()) = 'admin');

commit;
