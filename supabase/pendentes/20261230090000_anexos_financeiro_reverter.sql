-- Reverte 20261230090000_anexos_financeiro.sql: retira as permissões. O balde e os arquivos já enviados são MANTIDOS
-- (ficam guardados e inacessíveis pelo sistema); reaplicar a migração devolve o acesso.
begin;
drop policy if exists "administrador vê os anexos do financeiro" on storage.objects;
drop policy if exists "administrador envia anexos do financeiro" on storage.objects;
drop policy if exists "administrador remove anexos do financeiro" on storage.objects;
commit;
