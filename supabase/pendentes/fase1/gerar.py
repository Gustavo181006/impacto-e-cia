"""Junta as três migrações da primeira implantação num arquivo só, aplicado numa ÚNICA transação (ou entra tudo, ou nada),
e a reversão correspondente. O conteúdo vem dos arquivos de supabase/pendentes/, sem cópia à mão. A TV (20261221) fica de fora.
Uso: python3 supabase/pendentes/fase1/gerar.py   (com --conferir só verifica se os arquivos gravados estão em dia)"""
import hashlib, os, re, sys
AQUI = os.path.dirname(os.path.abspath(__file__)); PEND = os.path.dirname(AQUI)
def le(n): return open(os.path.join(PEND, n + '.sql'), encoding='utf-8').read().strip() + '\n'
P, I, R = '20261224090000_preservar_v2', '20261222090000_impedimentos_patio', '20261223090000_registro_escritorio'
RESUMO = "md5(regexp_replace(prosrc, '\\s+', ' ', 'g'))"
# resumo das funções que serão trocadas, lido do catálogo da produção em 21/12/2026: se alguém mexeu nelas depois, a aplicação para
ESPERADO = {'public.salvar_sistema(integer,jsonb,jsonb)': 'd4982faeb64c7a120273c830d3f6fbe8', 'public.iniciar_tarefa(bigint)': '591641e773eac9d69687d10e96b2275e',
            'public.concluir_tarefa(bigint,text,text[])': 'e3da35b9f54dc05d2aadbe391785e24c', 'privado.sincronizar_os_patio(jsonb)': 'b780534973d21e30f56afd25395365c1'}
# depois de uma reversão a proteção de V2 continua instalada: nesse caso a reaplicação também é aceita
corpo = re.search(r'function public\.salvar_sistema\(.*?as \$\$(.*?)\$\$', le(P), re.S).group(1)
ESPERADO['public.salvar_sistema(integer,jsonb,jsonb)'] += ' ' + hashlib.md5(re.sub(r'\s+', ' ', corpo).encode()).hexdigest()
aplicar = f"""-- PRIMEIRA IMPLANTAÇÃO DA 2.0 NO BANCO: proteção de V2/V2R + impedimentos + registro pelo escritório, numa única transação.
-- GERADO por supabase/pendentes/fase1/gerar.py. NÃO APLICAR EM PRODUÇÃO SEM AUTORIZAÇÃO E SEM BACKUP CONFERIDO.
-- Não altera nem apaga registro algum. Reversão: reverter.sql
begin;
set local lock_timeout = '5s';        -- se alguém estiver usando as tabelas, desiste sem mudar nada, em vez de travar o sistema
set local statement_timeout = '60s';

-- 1. só continua se o banco estiver exatamente como foi conferido
do $conferir$
declare f record; v text;
begin
  for f in select * from (values {', '.join(f"('{k}', '{v}')" for k, v in ESPERADO.items())}) x(nome, resumo) loop
    select {RESUMO} into v from pg_catalog.pg_proc where oid = pg_catalog.to_regprocedure(f.nome);
    if v is null or not v = any(string_to_array(f.resumo, ' ')) then
      raise exception 'PARADO, nada foi alterado: a função % não é a versão conferida (já aplicada ou modificada).', f.nome;
    end if;
  end loop;
end $conferir$;

""" + '\n'.join(f'-- ==================== {n} ====================\n{le(n)}' for n in (P, I, R)) + """
-- a API passa a conhecer as funções novas
notify pgrst, 'reload schema';
commit;
"""
reverter = """-- REVERSÃO DA PRIMEIRA IMPLANTAÇÃO NO BANCO: retira o registro pelo escritório e os impedimentos, numa única transação.
-- GERADO por supabase/pendentes/fase1/gerar.py. Tarefas, eventos, justificativas e colunas com histórico FICAM.
-- A proteção de V2/V2R continua DE PROPÓSITO: sem ela, a versão anterior apagaria os dados da 2.0 ao salvar.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

""" + '\n'.join(f'-- ==================== {n} ====================\n{le(n + "_reverter")}' for n in (R, I)) + """
notify pgrst, 'reload schema';
commit;
"""
ruim = 0
for nome, tx in (('aplicar.sql', aplicar), ('reverter.sql', reverter)):
    c = os.path.join(AQUI, nome)
    if '--conferir' in sys.argv:
        if not os.path.exists(c) or open(c, encoding='utf-8').read() != tx: print('DESATUALIZADO:', nome); ruim = 1
    else: open(c, 'w', encoding='utf-8').write(tx); print('gerado', nome, len(tx.splitlines()), 'linhas')
sys.exit(ruim)
