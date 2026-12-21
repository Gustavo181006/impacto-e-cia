-- Impacto e Cia 2.0 — o escritório gerencia toda a produção, sem depender do celular dos funcionários
-- (PENDENTE: NÃO aplicada; revisar e testar em homologação). Requer 20261222090000_impedimentos_patio.sql antes.
--
-- 1. registrar_tarefa_escritorio (só administrador): iniciar, registrar conclusão, conclusão parcial e corrigir
--    um registro, em nome do funcionário responsável (ou de um executor externo, como polidor parceiro).
--    Cada evento separa: quem EXECUTOU (executado_por / executor_externo), quando executou (executado_em),
--    quem REGISTROU (usuario), quando registrou (criado_em), a origem (escritorio, terminal, patio, fila_offline)
--    e a justificativa (tabela própria, só o administrador lê). Impedimentos continuam valendo (P0423).
-- 2. iniciar_tarefa / concluir_tarefa (pátio) aceitam p_quando: a hora em que a ação aconteceu no celular
--    (fila offline). Se outra pessoa (o escritório) mexeu na tarefa depois dessa hora, o registro antigo é
--    recusado (P0410) e não sobrescreve nada.
-- Nada é apagado: só colunas e tabela novas; tarefas, eventos e fotos existentes ficam como estão.
-- Reversão (sem perda de dados): 20261223090000_registro_escritorio_reverter.sql

alter table public.os_tarefas
  add column if not exists executor_externo text check (executor_externo is null or char_length(executor_externo) between 2 and 80),
  add column if not exists progresso smallint check (progresso is null or progresso between 0 and 100),
  add column if not exists registrada_por uuid references public.usuarios(id),
  add column if not exists origem text check (origem is null or origem in ('patio', 'fila_offline', 'escritorio', 'terminal')),
  add column if not exists atualizada_em timestamptz;
create index if not exists os_tarefas_registrada_por on public.os_tarefas (registrada_por);

alter table public.os_tarefa_eventos
  add column if not exists executado_por uuid references public.usuarios(id),
  add column if not exists executor_externo text check (executor_externo is null or char_length(executor_externo) between 2 and 80),
  add column if not exists executado_em timestamptz,
  add column if not exists origem text check (origem is null or origem in ('patio', 'fila_offline', 'escritorio', 'terminal'));
create index if not exists os_tarefa_eventos_executado_por on public.os_tarefa_eventos (executado_por);
alter table public.os_tarefa_eventos drop constraint if exists os_tarefa_eventos_tipo_check;
alter table public.os_tarefa_eventos add constraint os_tarefa_eventos_tipo_check
  check (tipo in ('criada', 'designada', 'trocada', 'liberada', 'pegou', 'iniciada', 'concluida', 'reaberta', 'parcial', 'corrigida'));

-- justificativas: texto livre do escritório, fora do alcance do pátio
create table if not exists public.os_tarefa_justificativas (
  evento_id bigint primary key references public.os_tarefa_eventos(id) on delete cascade,
  os_id integer not null,
  texto text not null check (char_length(btrim(texto)) between 3 and 300),
  criado_em timestamptz not null default now()
);
create index if not exists os_tarefa_justificativas_os on public.os_tarefa_justificativas (os_id);
alter table public.os_tarefa_justificativas enable row level security;
drop policy if exists "administrador lê as justificativas" on public.os_tarefa_justificativas;
create policy "administrador lê as justificativas" on public.os_tarefa_justificativas for select to authenticated
  using ((select public.meu_papel()) = 'admin');
revoke all on table public.os_tarefa_justificativas from anon;
grant select on table public.os_tarefa_justificativas to authenticated; -- explícito: projetos novos podem não conceder por padrão (o RLS limita ao administrador)
revoke insert, update, delete, truncate on table public.os_tarefa_justificativas from authenticated;

-- registro guardado no celular ficou para trás: alguém (o escritório) mexeu na tarefa depois da hora do registro
create or replace function privado.registro_superado(p_tarefa bigint, p_quando timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_quando is not null and exists (select 1 from public.os_tarefa_eventos e
    where e.tarefa_id = p_tarefa and e.usuario is distinct from auth.uid() and e.criado_em > p_quando)
$$;
revoke all on function privado.registro_superado(bigint, timestamptz) from public;

create or replace function privado.hora_execucao(p_quando timestamptz, p_minimo timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select greatest(least(coalesce(p_quando, now()), now()), coalesce(p_minimo, '-infinity'::timestamptz))
$$;
revoke all on function privado.hora_execucao(timestamptz, timestamptz) from public;

-- ---------- pátio: mesmas regras, agora com a hora da ação e a recusa de registro antigo ----------
drop function if exists public.iniciar_tarefa(bigint);
create function public.iniciar_tarefa(p_tarefa bigint, p_quando timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; v_imp text; v_quando timestamptz; v_origem text;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if privado.registro_superado(t.id, p_quando) then
    raise exception 'O escritório atualizou esta tarefa depois deste registro guardado no celular. Ele foi descartado; confira a situação atual.' using errcode = 'P0410';
  end if;
  if t.situacao = 'em_andamento' then return; end if;
  if t.situacao <> 'concluida' then
    v_imp := privado.impedimento_tarefa(t.id);
    if v_imp is not null then raise exception 'Aguardando resolução: %. Fale com o escritório.', v_imp using errcode = 'P0423'; end if;
  end if;
  if t.situacao <> 'pendente' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  v_quando := privado.hora_execucao(p_quando, t.criado_em);
  v_origem := case when p_quando is not null and p_quando < now() - interval '2 minutes' then 'fila_offline' else 'patio' end;
  update public.os_tarefas set situacao = 'em_andamento', iniciada_em = v_quando, registrada_por = auth.uid(), origem = v_origem, atualizada_em = now()
    where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, executado_por, executado_em, origem)
    values (p_tarefa, t.os_id, 'iniciada', auth.uid(), auth.uid(), v_quando, v_origem);
end $$;

drop function if exists public.concluir_tarefa(bigint, text, text[]);
create function public.concluir_tarefa(p_tarefa bigint, p_observacao text default null, p_fotos text[] default '{}', p_quando timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; f text; prefixo text; v_imp text; v_quando timestamptz; v_origem text;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if privado.registro_superado(t.id, p_quando) then
    raise exception 'O escritório atualizou esta tarefa depois deste registro guardado no celular. Ele foi descartado; confira a situação atual.' using errcode = 'P0410';
  end if;
  if t.situacao = 'concluida' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  v_imp := privado.impedimento_tarefa(t.id);
  if v_imp is not null then raise exception 'Aguardando resolução: %. Fale com o escritório.', v_imp using errcode = 'P0423'; end if;
  if char_length(coalesce(p_observacao, '')) > 500 then raise exception 'Observação muito longa (máximo 500 caracteres).' using errcode = '22023'; end if;
  if coalesce(array_length(p_fotos, 1), 0) > 6 then raise exception 'No máximo 6 fotos por tarefa.' using errcode = '22023'; end if;
  prefixo := t.os_id || '/' || t.id || '/';
  foreach f in array coalesce(p_fotos, '{}') loop
    if left(f, char_length(prefixo)) <> prefixo or not exists (
        select 1 from storage.objects o where o.bucket_id = 'fotos-os' and o.name = f and o.owner_id = auth.uid()::text) then
      raise exception 'Foto inválida.' using errcode = '22023';
    end if;
  end loop;
  v_quando := privado.hora_execucao(p_quando, coalesce(t.iniciada_em, t.criado_em));
  v_origem := case when p_quando is not null and p_quando < now() - interval '2 minutes' then 'fila_offline' else 'patio' end;
  update public.os_tarefas set situacao = 'concluida', iniciada_em = coalesce(iniciada_em, v_quando), concluida_em = v_quando,
    concluida_por = auth.uid(), executor_externo = null, progresso = 100, observacao = nullif(btrim(coalesce(p_observacao, '')), ''), fotos = coalesce(p_fotos, '{}'),
    registrada_por = auth.uid(), origem = v_origem, atualizada_em = now()
    where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, detalhe, executado_por, executado_em, origem)
    values (p_tarefa, t.os_id, 'concluida', auth.uid(), left(nullif(btrim(coalesce(p_observacao, '')), ''), 300), auth.uid(), v_quando, v_origem);
end $$;

-- ---------- escritório: registro em nome do funcionário ----------
create or replace function public.registrar_tarefa_escritorio(
  p_tarefa bigint, p_acao text, p_executor uuid default null, p_externo text default null, p_quando timestamptz default null,
  p_justificativa text default null, p_observacao text default null, p_progresso integer default null, p_origem text default 'escritorio')
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; v_quando timestamptz; v_exe uuid; v_ext text; v_just text; v_obs text; v_imp text; v_tipo text; v_det text; v_ev bigint;
begin
  perform privado.exigir_admin();
  if p_acao is null or p_acao not in ('iniciar', 'concluir', 'parcial', 'corrigir') then raise exception 'Ação inválida.' using errcode = '22023'; end if;
  if p_origem is null or p_origem not in ('escritorio', 'terminal') then raise exception 'Origem inválida.' using errcode = '22023'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  v_just := nullif(btrim(coalesce(p_justificativa, '')), '');
  v_obs := nullif(btrim(coalesce(p_observacao, '')), '');
  v_ext := nullif(btrim(coalesce(p_externo, '')), '');
  if v_just is not null and char_length(v_just) not between 3 and 300 then raise exception 'Justificativa entre 3 e 300 caracteres.' using errcode = '22023'; end if;
  if char_length(coalesce(v_obs, '')) > 500 then raise exception 'Observação muito longa (máximo 500 caracteres).' using errcode = '22023'; end if;
  if v_ext is not null and char_length(v_ext) not between 2 and 80 then raise exception 'Nome do executor externo entre 2 e 80 caracteres.' using errcode = '22023'; end if;
  if p_executor is not null and v_ext is not null then raise exception 'Informe o funcionário ou o executor externo, não os dois.' using errcode = '22023'; end if;
  v_exe := case when v_ext is null then coalesce(p_executor, t.responsavel) end;
  if v_exe is null and v_ext is null then raise exception 'Informe quem executou o serviço.' using errcode = '22023'; end if;
  if v_exe is not null and not privado.responsavel_valido(v_exe, t.funcao_id) then
    raise exception 'Este funcionário não está ativo ou não tem essa função.' using errcode = '22023'; end if;
  v_quando := coalesce(p_quando, now());
  if v_quando > now() + interval '5 minutes' then raise exception 'A hora da execução não pode estar no futuro.' using errcode = '22023'; end if;
  if v_quando < t.criado_em then raise exception 'A execução não pode ser anterior à criação da tarefa.' using errcode = '22023'; end if;
  -- correção, registro com hora passada ou execução por outra pessoa exigem justificativa
  if v_just is null and (p_acao = 'corrigir' or v_quando < now() - interval '30 minutes' or v_ext is not null
      or (t.responsavel is not null and v_exe is distinct from t.responsavel)) then
    raise exception 'Informe a justificativa (correção, hora passada ou execução por outra pessoa).' using errcode = '22023';
  end if;
  if p_acao <> 'corrigir' then
    if t.situacao = 'concluida' then raise exception 'Esta tarefa já foi concluída. Use “Corrigir registro”.' using errcode = '22023'; end if;
    v_imp := privado.impedimento_tarefa(t.id);
    if v_imp is not null then raise exception 'Aguardando resolução: %. Resolva a pendência ou registre uma exceção.', v_imp using errcode = 'P0423'; end if;
  end if;
  if p_acao = 'iniciar' then
    if t.situacao = 'em_andamento' then raise exception 'Esta tarefa já está em andamento.' using errcode = '22023'; end if;
    update public.os_tarefas set situacao = 'em_andamento', iniciada_em = v_quando, responsavel = coalesce(v_exe, responsavel), executor_externo = v_ext,
      registrada_por = auth.uid(), origem = p_origem, atualizada_em = now() where id = t.id;
    v_tipo := 'iniciada';
  elsif p_acao = 'parcial' then
    if p_progresso is null or p_progresso not between 1 and 99 then raise exception 'Informe quanto foi feito (1 a 99%%).' using errcode = '22023'; end if;
    update public.os_tarefas set situacao = 'em_andamento', iniciada_em = coalesce(iniciada_em, v_quando), progresso = p_progresso,
      responsavel = coalesce(v_exe, responsavel), executor_externo = v_ext, registrada_por = auth.uid(), origem = p_origem, atualizada_em = now() where id = t.id;
    v_tipo := 'parcial'; v_det := p_progresso || '% feito';
  elsif p_acao = 'concluir' then
    update public.os_tarefas set situacao = 'concluida', iniciada_em = coalesce(iniciada_em, v_quando), concluida_em = v_quando, concluida_por = v_exe,
      executor_externo = v_ext, progresso = 100, observacao = coalesce(v_obs, observacao), responsavel = coalesce(v_exe, responsavel),
      registrada_por = auth.uid(), origem = p_origem, atualizada_em = now() where id = t.id;
    v_tipo := 'concluida';
  else
    if t.situacao <> 'concluida' then raise exception 'Só um registro de conclusão pode ser corrigido.' using errcode = '22023'; end if;
    v_det := 'Antes: ' || coalesce((select nome from public.usuarios where id = t.concluida_por), t.executor_externo, '—') || ', ' ||
      coalesce(to_char(t.concluida_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'), '—');
    update public.os_tarefas set concluida_em = v_quando, iniciada_em = least(coalesce(iniciada_em, v_quando), v_quando), concluida_por = v_exe,
      executor_externo = v_ext, responsavel = coalesce(v_exe, responsavel), registrada_por = auth.uid(), origem = p_origem, atualizada_em = now() where id = t.id;
    v_tipo := 'corrigida';
  end if;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, detalhe, executado_por, executor_externo, executado_em, origem)
    values (t.id, t.os_id, v_tipo, auth.uid(), left(coalesce(v_det, v_obs), 300), v_exe, v_ext, v_quando, p_origem)
    returning id into v_ev;
  if v_just is not null then insert into public.os_tarefa_justificativas (evento_id, os_id, texto) values (v_ev, t.os_id, v_just); end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.iniciar_tarefa(bigint,timestamptz)', 'public.concluir_tarefa(bigint,text,text[],timestamptz)',
    'public.registrar_tarefa_escritorio(bigint,text,uuid,text,timestamptz,text,text,integer,text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
