-- Só metadados (catálogo do PostgreSQL). Não lê nenhuma linha das tabelas do sistema; corpo de função sai só como resumo (md5).
-- Usado igual na homologação e na produção, para comparar.
with s as (select oid, nspname from pg_namespace where nspname in ('public', 'privado')),
t as (select c.*, s.nspname from pg_class c join s on s.oid = c.relnamespace),
x(k, v) as (
  select 'esquema ' || nspname, coalesce((select string_agg(a::text, ' ' order by a::text) from unnest((select nspacl from pg_namespace n where n.oid = s.oid)) a), '-') from s
  union all select 'tabela ' || nspname || '.' || relname, relkind::text || ' rls=' || relrowsecurity || ' forcado=' || relforcerowsecurity || ' dono=' || relowner::regrole from t where relkind in ('r', 'v', 'm', 'p', 'f')
  union all select 'permissao tabela ' || nspname || '.' || relname, coalesce((select string_agg(a::text, ' ' order by a::text) from unnest(relacl) a), '-') from t where relkind in ('r', 'v', 'm', 'p', 'f')
  union all select 'permissao sequencia ' || nspname || '.' || relname, coalesce((select string_agg(a::text, ' ' order by a::text) from unnest(relacl) a), '-') from t where relkind = 'S'
  union all select 'coluna ' || nspname || '.' || relname || '.' || a.attname, format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end || ' identidade=' || a.attidentity::text || ' gerada=' || a.attgenerated::text || ' padrao=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ' acl=' || coalesce(a.attacl::text, '-')
    from t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where relkind in ('r', 'v', 'm', 'p', 'f')
  union all select 'indice ' || schemaname || '.' || indexname, indexdef from pg_indexes where schemaname in ('public', 'privado')
  union all select 'restricao ' || c.conrelid::regclass || '.' || c.conname, pg_get_constraintdef(c.oid) || ' validada=' || c.convalidated from pg_constraint c join s on s.oid = c.connamespace
  union all select 'funcao ' || p.oid::regprocedure, md5(regexp_replace(p.prosrc, '\s+', ' ', 'g')) || ' ' || l.lanname || ' retorna=' || pg_get_function_result(p.oid) || ' args=' || pg_get_function_arguments(p.oid) || ' definer=' || p.prosecdef || ' vol=' || p.provolatile::text || ' cfg=' || coalesce(p.proconfig::text, '-') || ' dono=' || p.proowner::regrole
    from pg_proc p join s on s.oid = p.pronamespace join pg_language l on l.oid = p.prolang
  union all select 'permissao funcao ' || p.oid::regprocedure, coalesce((select string_agg(a::text, ' ' order by a::text) from unnest(p.proacl) a), 'padrao') from pg_proc p join s on s.oid = p.pronamespace
  union all select 'gatilho ' || g.tgrelid::regclass || '.' || g.tgname, 'funcao=' || g.tgfoid::regproc || ' resumo=' || md5(pg_get_triggerdef(g.oid)) || ' ativo=' || g.tgenabled::text from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace n on n.oid = c.relnamespace where not g.tgisinternal and n.nspname in ('public', 'privado', 'auth', 'storage')
  union all select 'gatilho de evento ' || evtname, evtevent || ' ' || evtfoid::regproc || ' ativo=' || evtenabled::text from pg_event_trigger
  union all select 'politica ' || schemaname || '.' || tablename || '.' || policyname, permissive || ' ' || cmd || ' ' || roles::text || ' using=' || coalesce(qual, '-') || ' check=' || coalesce(with_check, '-') from pg_policies where schemaname in ('public', 'privado', 'storage')
  union all select 'permissao padrao ' || d.defaclrole::regrole || ' ' || coalesce(n.nspname, '*') || ' ' || d.defaclobjtype::text, (select string_agg(a::text, ' ' order by a::text) from unnest(d.defaclacl) a) from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace where coalesce(n.nspname, 'public') = 'public'
  union all select 'tempo real ' || pubname || ' ' || schemaname || '.' || tablename, coalesce(rowfilter, '-') from pg_publication_tables where pubname = 'supabase_realtime'
  union all select 'extensao ' || e.extname, e.extversion || ' em ' || n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  union all select 'balde ' || id, 'publico=' || public || ' limite=' || coalesce(file_size_limit::text, '-') || ' tipos=' || coalesce(allowed_mime_types::text, '-') from storage.buckets
  union all select 'tipo ' || y.oid::regtype, y.typtype::text from pg_type y join s on s.oid = y.typnamespace where y.typtype in ('e', 'd', 'r')
  union all select 'servidor postgres', current_setting('server_version')
)
select json_object_agg(k, v order by k) as estrutura from x;
