-- Reversão de 20261223090000_registro_escritorio.sql (PENDENTE). Sem perda de dados:
-- volta iniciar_tarefa/concluir_tarefa às versões de 20261222090000 e retira registrar_tarefa_escritorio.
-- As colunas novas, os eventos "parcial"/"corrigida" e as justificativas FICAM guardados (a versão anterior os ignora).
-- Para voltar também antes de 20261222090000, rode depois 20261222090000_impedimentos_patio_reverter.sql.

drop function if exists public.registrar_tarefa_escritorio(bigint, text, uuid, text, timestamptz, text, text, integer, text);
drop function if exists public.iniciar_tarefa(bigint, timestamptz);
drop function if exists public.concluir_tarefa(bigint, text, text[], timestamptz);

create function public.iniciar_tarefa(p_tarefa bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; v_imp text;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if t.situacao = 'em_andamento' then return; end if;
  if t.situacao <> 'concluida' then
    v_imp := privado.impedimento_tarefa(t.id);
    if v_imp is not null then raise exception 'Aguardando resolução: %. Fale com o escritório.', v_imp using errcode = 'P0423'; end if;
  end if;
  if t.situacao <> 'pendente' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  update public.os_tarefas set situacao = 'em_andamento', iniciada_em = now() where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario) values (p_tarefa, t.os_id, 'iniciada', auth.uid());
end $$;

create function public.concluir_tarefa(p_tarefa bigint, p_observacao text default null, p_fotos text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare t public.os_tarefas; f text; prefixo text; v_imp text;
begin
  if public.meu_papel() is distinct from 'patio' then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  select * into t from public.os_tarefas where id = p_tarefa for update;
  if not found then raise exception 'Tarefa não encontrada.' using errcode = '22023'; end if;
  if t.responsavel is distinct from auth.uid() then raise exception 'Esta tarefa está designada a outro funcionário.' using errcode = '42501'; end if;
  if t.situacao = 'concluida' then raise exception 'Esta tarefa já foi concluída.' using errcode = '22023'; end if;
  if t.situacao <> 'concluida' then
    v_imp := privado.impedimento_tarefa(t.id);
    if v_imp is not null then raise exception 'Aguardando resolução: %. Fale com o escritório.', v_imp using errcode = 'P0423'; end if;
  end if;
  if char_length(coalesce(p_observacao, '')) > 500 then raise exception 'Observação muito longa (máximo 500 caracteres).' using errcode = '22023'; end if;
  if coalesce(array_length(p_fotos, 1), 0) > 6 then raise exception 'No máximo 6 fotos por tarefa.' using errcode = '22023'; end if;
  prefixo := t.os_id || '/' || t.id || '/';
  foreach f in array coalesce(p_fotos, '{}') loop
    if left(f, char_length(prefixo)) <> prefixo or not exists (
        select 1 from storage.objects o where o.bucket_id = 'fotos-os' and o.name = f and o.owner_id = auth.uid()::text) then
      raise exception 'Foto inválida.' using errcode = '22023';
    end if;
  end loop;
  update public.os_tarefas set situacao = 'concluida', iniciada_em = coalesce(iniciada_em, now()), concluida_em = now(),
    concluida_por = auth.uid(), observacao = nullif(btrim(coalesce(p_observacao, '')), ''), fotos = coalesce(p_fotos, '{}')
    where id = p_tarefa;
  insert into public.os_tarefa_eventos (tarefa_id, os_id, tipo, usuario, detalhe)
    values (p_tarefa, t.os_id, 'concluida', auth.uid(), left(nullif(btrim(coalesce(p_observacao, '')), ''), 300));
end $$;

do $$ declare f text; begin
  foreach f in array array['public.iniciar_tarefa(bigint)', 'public.concluir_tarefa(bigint,text,text[])'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- auxiliares usadas só pelas funções retiradas acima
drop function if exists privado.registro_superado(bigint, timestamptz);
drop function if exists privado.hora_execucao(timestamptz, timestamptz);
