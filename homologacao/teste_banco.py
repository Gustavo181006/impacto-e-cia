"""Homologação em banco DE VERDADE (Supabase isolado, só dados fictícios).

Precisa de: HML_URL, HML_CHAVE (publishable/anon), HML_DB (postgres://...), CODIGO_INSTALACAO, psql.
Banco vazio, com supabase/migrations/ já aplicadas e a função admin no ar. Aplica as pendentes, testa, reverte e reaplica.
PARA na hora se o endereço for o da produção (lido de site/config.js) ou se já houver usuários. Só biblioteca padrão.
"""
import base64, gzip, json, os, re, secrets, subprocess, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
URL = os.environ.get('HML_URL', '').rstrip('/'); CHAVE = os.environ.get('HML_CHAVE', ''); DB = os.environ.get('HML_DB', '')
PROD = re.search(r'https://([a-z0-9]+)\.supabase\.co', open(os.path.join(RAIZ, 'site', 'config.js'), encoding='utf-8').read()).group(1)
if PROD in URL or PROD in DB: sys.exit('PARADO: este endereço é o da PRODUÇÃO.')
if not (URL and CHAVE and DB): sys.exit('PARADO: defina HML_URL, HML_CHAVE e HML_DB.')

FASE1 = os.environ.get('HML_FASE1') == '1'  # primeira implantação: três migrações num arquivo só, função do servidor atual, sem a TV
FALHAS, OKS = [], []
def checar(cond, nome, detalhe=''):
    (OKS if cond else FALHAS).append(nome); print(('  OK  ' if cond else '  FALHOU ') + nome + ('' if cond or detalhe == '' else f' → {detalhe}'), flush=True)

# ---------- acesso ----------
def http(metodo, caminho, corpo=None, token=None):
    cab = {'apikey': CHAVE, 'Content-Type': 'application/json'}
    if token: cab['Authorization'] = 'Bearer ' + token
    req = urllib.request.Request(URL + caminho, method=metodo, headers=cab, data=None if corpo is None else json.dumps(corpo).encode())
    try:
        with urllib.request.urlopen(req, timeout=60) as r: st, tx = r.status, r.read().decode()
    except urllib.error.HTTPError as e: st, tx = e.code, e.read().decode()
    try: return st, json.loads(tx) if tx else None
    except ValueError: return st, tx
def rpc(tk, nome, **a):
    """'ok' ou o código do erro; valor devolvido em rpc.valor"""
    st, d = http('POST', '/rest/v1/rpc/' + nome, a, tk); rpc.valor = d
    return 'ok' if st < 300 else (d or {}).get('code', str(st)) if isinstance(d, dict) else str(st)
def ler(tk, tabela, filtro='select=*'):
    st, d = http('GET', f'/rest/v1/{tabela}?{filtro}', None, tk); return d if st < 300 else None
def funcao(corpo, tk=None): return http('POST', '/functions/v1/admin', corpo, tk)
def sql(q):
    r = subprocess.run(['psql', DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', q], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()
def arquivo(nome):
    # uma transação por arquivo; os que já têm begin/commit próprios só geram aviso
    r = subprocess.run(['psql', DB, '-v', 'ON_ERROR_STOP=1', '-q', '--single-transaction', '-f', os.path.join(RAIZ, 'supabase', 'pendentes', nome)], capture_output=True, text=True)
    return r.returncode == 0, r.stderr[-600:]
def aplicar(nome):
    ini = time.time(); ok, e = arquivo(nome); print(f'      {nome}: {time.time() - ini:.2f} s'); checar(ok, 'aplica ' + nome, e); sql("notify pgrst, 'reload schema'"); time.sleep(2); return ok
def iso(**d): return (datetime.now(timezone.utc) - timedelta(**d)).isoformat()

ESTRUTURA = """select coalesce(json_object_agg(k, v), '{}') from (
  select 'f ' || p.oid::regprocedure k, md5(p.prosrc) || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '') v from pg_proc p where pronamespace in ('public'::regnamespace, 'privado'::regnamespace)
  union all select 'p ' || schemaname || '.' || tablename || '.' || policyname, md5(coalesce(qual, '') || coalesce(with_check, '') || roles::text || cmd) from pg_policies where schemaname in ('public', 'storage')
  union all select 'c ' || conrelid::regclass || '.' || conname, pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'l ' || table_name || '.' || column_name, data_type || is_nullable from information_schema.columns where table_schema = 'public') s"""
def estrutura(): return json.loads(sql(ESTRUTURA))
def retrato(rotulo):  # estrutura completa no registro da execução, para comparar com a da produção (só metadados)
    r = subprocess.run(['psql', DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', os.path.join(RAIZ, 'homologacao', 'estrutura.sql')], capture_output=True, text=True); checar(r.returncode == 0, 'retrato da estrutura: ' + rotulo, r.stderr[-300:])
    b = base64.b64encode(gzip.compress(r.stdout.encode())).decode(); [print(f'RETRATO {rotulo} {b[i:i + 2000]}') for i in range(0, len(b), 2000)]
def contagens(): return {t: int(sql(f'select count(*) from public.{t}')) for t in ('usuarios', 'os_patio', 'os_tarefas', 'os_tarefa_eventos', 'auditoria')}

# ---------- 0. usuários e dados fictícios ----------
print('== 0. Ambiente vazio, usuários e dados fictícios ==')
retrato('base')
if sql('select count(*) from public.usuarios') != '0': sys.exit('PARADO: o banco já tem usuários. Este teste só roda em banco vazio.')
def senha(): return 'Hml-' + secrets.token_urlsafe(15) + '7!'
SENHAS = {'chefe.ficticio': senha()}
st, d = funcao({'acao': 'instalar', 'codigo': os.environ.get('CODIGO_INSTALACAO', ''), 'usuario': 'chefe.ficticio', 'nome': 'Chefe Fictício', 'senha': SENHAS['chefe.ficticio']})
checar(st == 200, 'função admin cria o primeiro administrador', (st, d))
def entrar(u):
    st, d = funcao({'acao': 'entrar', 'usuario': u, 'senha': SENHAS[u]})
    if st != 200: raise RuntimeError(f'login {u}: {st} {d}')
    return d['access_token']
ADM = entrar('chefe.ficticio'); IDS = {}
def criar(u, nome, papel, funcoes=()):
    st, d = funcao({'acao': 'criar_usuario', 'usuario': u, 'nome': nome, 'papel': papel, 'funcoes': list(funcoes)}, ADM)
    if st != 200: return st, d
    IDS[u] = d['id']; SENHAS[u] = d['senha_provisoria']; t = entrar(u)
    checar(rpc(t, 'equipe') == '42501', f'{u}: com senha provisória ainda não acessa nada')
    nova = senha(); st, d = funcao({'acao': 'trocar_senha_inicial', 'nova_senha': nova}, t); SENHAS[u] = nova; return st, d
F = {f['nome']: f['id'] for f in ler(ADM, 'funcoes')}
for u, n, fs in (('lanterneiro.ficticio', 'Lanterneiro Fictício', ('Funileiro', 'Preparador', 'Pintor')), ('pintor.ficticio', 'Pintor Fictício', ('Pintor', 'Preparador'))):
    st, d = criar(u, n, 'patio', [F[x] for x in fs]); checar(st == 200, f'cria {u}', (st, d))
LAN, PIN = entrar('lanterneiro.ficticio'), entrar('pintor.ficticio')

def doc():
    d = {x['chave']: x for x in ler(ADM, 'sistema_doc')}; return d['operacional']['versao'], d['operacional']['valor'], d['restrito']['valor']
def salvar(op, rs, v=None): return rpc(ADM, 'salvar_sistema', p_versao=doc()[0] if v is None else v, p_operacional=op, p_restrito=rs)
def peca(n, **x): return dict({'cod': '—', 'nome': n, 'qtd': 1, 'origem': 'Seguradora', 'chegou': False, 'chegouEm': None}, **x)
def nova_os(i): return {'id': i, 'cliente': f'Cliente Fictício {i}', 'tel': '', 'veiculo': f'Modelo {i}', 'placa': f'TST{i % 10}A{i % 100:02d}', 'cor': 'Prata', 'etapa': 3, 'origem': 'Particular',
                        'entrada': iso(days=3), 'previsao': iso(days=-5), 'desdeEtapa': iso(days=1), 'entregue': None, 'sol': ['Porta'], 'hist': [], 'tempos': [], 'pecas': [peca('Farol'), peca('Farol'), peca('Grade')]}
OP = {'OS': [nova_os(i) for i in range(1001, 1031)], 'ESTOQUE': [], 'FUNC': [], 'MOVS': [], 'CLIENTES': [], 'AVAL': [], 'AGENDA': [], 'EMPRESA': {'nome': 'Oficina Fictícia'}}
RS = {'osFin': {str(o['id']): {'cobrado': 1234.5} for o in OP['OS']}, 'FIN': [{'id': 1, 'valor': 99.9}], 'FUNC': [], 'CAIXA': [], 'RECIBOS': []}
checar(salvar(OP, RS) == 'ok', 'carga no formato ANTIGO (sem V2, V2R e campos novos)', rpc.valor)
def tarefa(os_, desc, func='Funileiro', quem='lanterneiro.ficticio'):
    r = rpc(ADM, 'criar_tarefa', p_os=os_, p_descricao=desc, p_funcao=F[func], p_responsavel=IDS.get(quem))
    if r != 'ok': raise RuntimeError(f'criar_tarefa: {rpc.valor}')
    return rpc.valor
def t_(i): return ler(ADM, 'os_tarefas', f'select=*&id=eq.{i}')[0]
def ev(i, tipo=None): return [e for e in ler(ADM, 'os_tarefa_eventos', f'select=*&tarefa_id=eq.{i}&order=id') if tipo in (None, e['tipo'])]
antiga1 = tarefa(1001, 'Feita antes da atualização'); rpc(LAN, 'iniciar_tarefa', p_tarefa=antiga1); checar(rpc(LAN, 'concluir_tarefa', p_tarefa=antiga1) == 'ok', 'tarefa concluída ainda no banco antigo')

# ---------- 1. migrações na ordem de produção ----------
if os.environ.get('HML_SECRETA') and os.environ.get('HML_SENHAS'):  # cópia de segurança antes de atualizar, como na implantação
    json.dump(SENHAS, open(os.environ['HML_SENHAS'], 'w')); checar(subprocess.run([sys.executable, os.path.join(RAIZ, 'homologacao', 'teste_backup.py'), '--antes']).returncode == 0, 'backup antes da atualização')
print('== 1. ' + ('As três migrações da primeira implantação, num arquivo só ==' if FASE1 else 'As quatro migrações, na ordem da produção =='))
ANTES, CONT = estrutura(), contagens()
M = ['20261224090000_preservar_v2', '20261222090000_impedimentos_patio', '20261223090000_registro_escritorio', '20261221090000_painel_oficina']
OP2 = json.loads(json.dumps(OP)); RS2 = dict(RS, V2R={'custo': 1})
for i, o in enumerate(OP2['OS']): o['pecas'] = [peca(p['nome'], situ='pedida', forn=f'Forn {k}', pid=f'{o["id"]}-{k}', resp='R', obs='o', hist=[{'txt': 'h'}]) for k, p in enumerate(o['pecas'])]
OP2['V2'] = {'ativ': [{'id': 1, 'os': 1001}], 'pend': [{'id': 1}], 'seq': 2}
F1 = os.path.join('fase1', 'aplicar.sql')
if FASE1:
    checar(subprocess.run([sys.executable, os.path.join(RAIZ, 'supabase', 'pendentes', 'fase1', 'gerar.py'), '--conferir']).returncode == 0, 'o arquivo da implantação está em dia com as migrações')
    # se o banco não for o conferido, ou se alguém estiver usando, para sem mudar nada
    sql("do $x$ begin execute (select replace(pg_get_functiondef('public.iniciar_tarefa(bigint)'::regprocedure), 'Sem permissão.', 'Sem permissao.')); end $x$"); x = estrutura(); ok, e = arquivo(F1); checar(not ok and 'PARADO' in e and estrutura() == x, 'recusa um banco diferente do conferido, sem mudar nada', e)
    sql("do $x$ begin execute (select replace(pg_get_functiondef('public.iniciar_tarefa(bigint)'::regprocedure), 'Sem permissao.', 'Sem permissão.')); end $x$"); checar(estrutura() == ANTES, 'banco de volta ao estado conferido')
    trava = subprocess.Popen(['psql', DB, '-qAt', '-c', 'begin; lock table public.os_tarefas in share mode; select pg_sleep(9)']); time.sleep(1); ini = time.time(); ok, e = arquivo(F1); dt = time.time() - ini; trava.wait()
    checar(not ok and 'lock timeout' in e and dt < 8 and estrutura() == ANTES, f'tabela em uso: desiste em {dt:.1f} s e desfaz tudo o que já tinha feito', e)
    aplicar(F1); M = M[:3]
else: aplicar(M[0] + '.sql')
checar(salvar(OP, RS) == 'ok' and 'V2' not in doc()[1], 'com a versão antiga no ar, a migração de proteção não muda nada')
for m in [] if FASE1 else M[1:]: aplicar(m + '.sql')
c = contagens(); c['auditoria'] = CONT['auditoria']; checar(c == CONT, 'nenhum registro criado ou perdido pelas migrações', (CONT, c))
DEPOIS = estrutura(); retrato('fase1' if FASE1 else 'completa')

# ---------- 2. permissões ----------
print('== 2. Permissões de acesso ==')
st, d = criar('tv.ficticia', 'Televisão Fictícia', 'painel'); checar(st == 400 and 'Papel' in str(d) if FASE1 else st == 200, 'login de televisão ainda não é aceito' if FASE1 else 'cria o login da televisão', (st, d)); TV = None if FASE1 else entrar('tv.ficticia')
t1 = tarefa(1002, 'Permissões')
for quem, tk in (('anônimo', None), ('pátio', LAN), ('televisão', TV)):
    if FASE1 and quem == 'televisão': continue
    checar(not ler(tk, 'sistema_doc'), f'{quem} não lê sistema_doc'); checar(rpc(tk, 'salvar_sistema', p_versao=0, p_operacional={}, p_restrito={}) != 'ok', f'{quem} não salva o sistema')
    checar(rpc(tk, 'registrar_tarefa_escritorio', p_tarefa=t1, p_acao='concluir') != 'ok', f'{quem} não registra pelo escritório')
    checar(rpc(tk, 'designar_tarefa', p_tarefa=t1, p_responsavel=IDS['pintor.ficticio']) != 'ok', f'{quem} não reatribui')
    checar(rpc(tk, 'publicar_painel', p_dados={}) != 'ok', f'{quem} não publica na televisão')
    checar(not ler(tk, 'auditoria'), f'{quem} não lê a auditoria')
for quem, tk in (('anônimo', None), ('televisão', TV)):
    if FASE1 and quem == 'televisão': continue
    checar(not ler(tk, 'os_patio') and not ler(tk, 'os_tarefas') and not ler(tk, 'os_tarefa_eventos'), f'{quem} não lê OS, tarefas nem eventos')
checar(not ler(None, 'usuarios') and (FASE1 or [u['usuario'] for u in ler(TV, 'usuarios')] == ['tv.ficticia']) and [u['usuario'] for u in ler(LAN, 'usuarios')] == ['lanterneiro.ficticio'], 'em usuários, anônimo não lê nada; televisão e pátio leem só o próprio cadastro')
checar(len(ler(LAN, 'os_patio') or []) == 30 and len(ler(ADM, 'os_patio') or []) == 30, 'pátio e administrador leem as OS')
checar(not re.search(r'1234\.5|99\.9|cobrado|custo|preco|forn', json.dumps(ler(LAN, 'os_patio'))), 'pátio não recebe valores nem fornecedor')
checar(rpc(PIN, 'iniciar_tarefa', p_tarefa=t1) == '42501', 'pátio não inicia tarefa de outra pessoa')
checar(rpc(ADM, 'iniciar_tarefa', p_tarefa=t1) == '42501', 'administrador usa o registro próprio, não o do pátio')
for f in ('limpar_painel', 'manter_campos_pecas', 'registro_superado', 'impedimento_tarefa'): checar(rpc(ADM, f) != 'ok', f'função interna {f} fora da API')
for tb in ('os_tarefas', 'os_tarefa_eventos', 'os_tarefa_justificativas', 'sistema_doc'):
    st1, _ = http('DELETE', f'/rest/v1/{tb}?os_id=gt.0' if tb != 'sistema_doc' else '/rest/v1/sistema_doc?versao=gte.0', None, ADM); checar(st1 >= 400 or tb == 'sistema_doc' and len(ler(ADM, tb)) == 2, f'nem o administrador apaga {tb} direto', st1)

# ---------- 3. escritório ----------
print('== 3. Atualizações administrativas ==')
rpc(LAN, 'iniciar_tarefa', p_tarefa=t1); r = rpc(ADM, 'registrar_tarefa_escritorio', p_tarefa=t1, p_acao='parcial', p_progresso=40); checar(r == 'ok' and t_(t1)['progresso'] == 40, 'conclusão parcial de tarefa iniciada pelo pátio', rpc.valor)
r = rpc(ADM, 'registrar_tarefa_escritorio', p_tarefa=t1, p_acao='concluir'); x = t_(t1); e = ev(t1, 'concluida')[-1]
checar(r == 'ok' and x['concluida_por'] == IDS['lanterneiro.ficticio'] and x['registrada_por'] != x['concluida_por'] and e['origem'] == 'escritorio' and e['executado_em'], 'separa quem executou de quem registrou', rpc.valor)
checar(rpc(ADM, 'registrar_tarefa_escritorio', p_tarefa=t1, p_acao='corrigir', p_executor=IDS['lanterneiro.ficticio']) == '22023', 'correção sem justificativa é recusada')
checar(rpc(ADM, 'registrar_tarefa_escritorio', p_tarefa=t1, p_acao='corrigir', p_executor=IDS['lanterneiro.ficticio'], p_justificativa='Motivo fictício') == 'ok' and len(ev(t1, 'concluida')) == 1 and len(ev(t1, 'corrigida')) == 1, 'correção com justificativa preserva o registro original', rpc.valor)
checar(len(ler(ADM, 'os_tarefa_justificativas') or []) == 1 and not ler(LAN, 'os_tarefa_justificativas') and not ler(TV, 'os_tarefa_justificativas') and not ler(None, 'os_tarefa_justificativas'), 'justificativa: só o administrador lê')
t2 = tarefa(1003, 'Externo'); checar(rpc(ADM, 'registrar_tarefa_escritorio', p_tarefa=t2, p_acao='concluir', p_externo='Polidora Parceira Fictícia', p_justificativa='Parceira sob demanda') == 'ok' and t_(t2)['executor_externo'], 'executor externo', rpc.valor)

# ---------- 4. concorrência ----------
print('== 4. Acessos simultâneos ==')
v, op, rs = doc(); vencedores = []
with ThreadPoolExecutor(8) as ex:
    for i in range(20):
        v = doc()[0]
        def s(k): return http('POST', '/rest/v1/rpc/salvar_sistema', {'p_versao': v, 'p_operacional': dict(op, marca=f'{i}-{k}'), 'p_restrito': rs}, ADM)
        r = list(ex.map(s, range(4))); vencedores.append(sorted((d or {}).get('code', '') if isinstance(d, dict) else 'ok' for _, d in r) == ['P0409'] * 3 + ['ok'])
    checar(all(vencedores), '4 gravações ao mesmo tempo, 20 vezes: sempre uma vence e três são recusadas', vencedores.count(False))
    ts = [tarefa(1004, f'Corrida {i}') for i in range(30)]; bons = 0
    for t in ts: rpc(LAN, 'iniciar_tarefa', p_tarefa=t)
    for t in ts:
        a = ex.submit(http, 'POST', '/rest/v1/rpc/concluir_tarefa', {'p_tarefa': t}, LAN); b = ex.submit(http, 'POST', '/rest/v1/rpc/registrar_tarefa_escritorio', {'p_tarefa': t, 'p_acao': 'concluir'}, ADM)
        bons += sorted([a.result()[0] < 300, b.result()[0] < 300]) == [False, True]
    checar(bons == 30 and all(len(ev(t, 'concluida')) == 1 for t in ts), 'pátio e escritório concluem juntos, 30 vezes: um só registro', bons)
    livres = [tarefa(1005, f'Livre {i}', 'Pintor', None) for i in range(15)]; bons = 0
    for t in livres:
        rr = list(ex.map(lambda k: http('POST', '/rest/v1/rpc/pegar_tarefa', {'p_tarefa': t}, k)[0] < 300, (LAN, PIN))); bons += sorted(rr) == [False, True]
    checar(bons == 15, 'dois funcionários pegam a mesma tarefa, 15 vezes: só um consegue', bons)

# ---------- 5. fila offline ----------
print('== 5. Fila offline ==')
def envelhecer(t, h=2): sql(f"update public.os_tarefas set criado_em = now() - interval '{h} hours' where id = {int(t)}; update public.os_tarefa_eventos set criado_em = now() - interval '{h} hours' where tarefa_id = {int(t)}")
a = tarefa(1006, 'Conflito'); envelhecer(a); rpc(ADM, 'registrar_tarefa_escritorio', p_tarefa=a, p_acao='parcial', p_progresso=50)
checar(rpc(LAN, 'concluir_tarefa', p_tarefa=a, p_quando=iso(minutes=20)) == 'P0410' and t_(a)['progresso'] == 50 and t_(a)['situacao'] == 'em_andamento', 'registro antigo do celular não sobrescreve o escritório (P0410)', rpc.valor)
a = tarefa(1006, 'Sem conflito'); envelhecer(a); q = iso(minutes=20); r1 = rpc(LAN, 'iniciar_tarefa', p_tarefa=a, p_quando=iso(minutes=40)); r2 = rpc(LAN, 'concluir_tarefa', p_tarefa=a, p_quando=q); x = t_(a)
checar(r1 == r2 == 'ok' and x['origem'] == 'fila_offline' and x['concluida_em'][:19] == q[:19], 'sem conflito, grava a hora real da ação', (r1, r2, x['concluida_em'], q))
checar(rpc(LAN, 'concluir_tarefa', p_tarefa=a, p_quando=q) == '22023' and len(ev(a, 'concluida')) == 1, 'reenvio da mesma ação não duplica')
a = tarefa(1006, 'Reatribuída'); envelhecer(a); rpc(ADM, 'registrar_tarefa_escritorio', p_tarefa=a, p_acao='iniciar'); sql(f"select 1"); b = tarefa(1006, 'Outra', 'Pintor'); envelhecer(b); rpc(ADM, 'designar_tarefa', p_tarefa=b, p_responsavel=IDS['pintor.ficticio'], p_motivo='Troca')
checar(rpc(LAN, 'iniciar_tarefa', p_tarefa=b, p_quando=iso(minutes=20)) == '42501', 'tarefa reatribuída enquanto o celular estava sem internet é recusada', rpc.valor)
a = tarefa(1007, 'Futuro'); rpc(LAN, 'iniciar_tarefa', p_tarefa=a, p_quando=iso(hours=-1)); checar(t_(a)['iniciada_em'] <= iso(seconds=-60), 'celular adiantado 1 h: a hora gravada nunca fica no futuro')
a = tarefa(1007, 'Página antiga'); checar(rpc(LAN, 'iniciar_tarefa', p_tarefa=a) == 'ok' and rpc(LAN, 'concluir_tarefa', p_tarefa=a, p_observacao=None, p_fotos=[]) == 'ok', 'celular com a página antiga (sem a hora) continua funcionando', rpc.valor)

print('== 6. Impedimentos ==')
a, b = tarefa(1008, 'Impedida'), tarefa(1008, 'Livre'); v, op, rs = doc(); o = next(z for z in op['OS'] if z['id'] == 1008); o['bloq'] = {'tarefas': [{'id': a, 'motivo': 'Aguardando peça'}]}; salvar(op, rs)
checar(rpc(LAN, 'iniciar_tarefa', p_tarefa=a) == 'P0423' and rpc(ADM, 'registrar_tarefa_escritorio', p_tarefa=a, p_acao='iniciar') == 'P0423' and rpc(LAN, 'iniciar_tarefa', p_tarefa=b) == 'ok', 'impedimento parcial trava só a tarefa ligada, para pátio e escritório')
o['bloq'] = {'total': 'Texto interno que não pode vazar'}; salvar(op, rs); checar(rpc(LAN, 'concluir_tarefa', p_tarefa=b) == 'P0423' and 'interno' not in json.dumps(rpc.valor), 'impedimento total trava tudo e não mostra texto livre', rpc.valor)

print('== 7. Televisão ==')
if FASE1: checar(rpc(ADM, 'publicar_painel', p_dados={}) == 'PGRST202' and rpc(ADM, 'ler_painel') == 'PGRST202', 'os recursos da televisão não existem nesta fase', rpc.valor)
else:
    r = rpc(ADM, 'publicar_painel', p_dados={'gerado': iso(), 'segredo': 1, 'veiculos': [{'os': 1001, 'modelo': 'Modelo', 'cliente': 'Nome', 'cobrado': 1234.5}]}); r2 = rpc(TV, 'ler_painel'); d = json.dumps(rpc.valor)
    checar(r == r2 == 'ok' and 'Modelo' in d and not re.search('segredo|cliente|cobrado', d), 'televisão lê só os campos permitidos', d)
    checar(rpc(LAN, 'ler_painel') == '42501' and rpc(None, 'ler_painel') != 'ok', 'pátio e anônimo não leem a publicação da televisão')

# ---------- 8. V2/V2R ----------
print('== 8. Proteção de V2/V2R e das peças ==')
checar(salvar(OP2, RS2) == 'ok', '2.0 grava V2, V2R e campos das peças', rpc.valor)
def como_antiga(op, rs):
    op = json.loads(json.dumps(op)); rs = dict(rs); op.pop('V2', None); rs.pop('V2R', None)
    for o in op['OS']: o['pecas'] = [{k: p[k] for k in ('cod', 'nome', 'qtd', 'origem', 'chegou', 'chegouEm') if k in p} for p in o['pecas']]
    return op, rs
op, rs = como_antiga(*doc()[1:]); p = op['OS'][0]['pecas']; p[0]['nome'] = 'Farol RENOMEADO'; p[1]['chegou'] = True; p.append(peca('Nova')); ini = time.time(); r = salvar(op, rs); dur = time.time() - ini
_, op, rs = doc(); p = next(o for o in op['OS'] if o['id'] == 1001)['pecas']
checar(r == 'ok' and op['V2'] == OP2['V2'] and rs['V2R'] == RS2['V2R'], 'aba antiga salva e V2/V2R ficam idênticos', rpc.valor)
checar(p[0]['nome'] == 'Farol RENOMEADO' and [z.get('pid') for z in p] == ['1001-0', '1001-1', '1001-2', None] and p[0]['situ'] == 'pedida' and 'situ' not in p[1], 'peça renomeada mantém os dados; chegada nova vence', p)
checar([o['pecas'] for o in op['OS'] if o['id'] != 1001] == [o['pecas'] for o in OP2['OS'][1:]], 'as outras OS ficam intactas'); print(f'      gravação com proteção: {dur:.2f} s')
op, rs = como_antiga(op, rs); del op['OS'][1]['pecas'][2]; del op['OS'][2]['pecas'][0]; salvar(op, rs); d = doc()[1]; sp = [z['peca']['pid'] for z in d['V2'].get('pecasSemPar', [])]
checar('1002-2' in sp and len(sp) == 2, 'peça sem par fica guardada em V2.pecasSemPar', sp)
todas = sorted([p['pid'] for o in d['OS'] for p in o['pecas'] if 'pid' in p] + sp); checar(todas == sorted(p['pid'] for o in OP2['OS'] for p in o['pecas']), 'nenhum dado de peça some: tudo está na OS ou guardado', len(todas))
checar(int(sql("select count(*) from public.auditoria where acao = 'dados_2_0_preservados'")) >= 2, 'auditoria registra cada preservação')

# ---------- 9. backup ----------
print('== 9. Backup e restauração ==')
CT = os.environ.get('HML_CONTEINER')
if not CT: print('  (pulado) defina HML_CONTEINER para ensaiar pg_dump/pg_restore')
else:
    def dc(cmd): return subprocess.run(['docker', 'exec', CT, 'bash', '-c', cmd], capture_output=True, text=True)
    r = dc('pg_dump -U supabase_admin -Fc -n public -n privado -n auth -f /tmp/b.dump postgres'); checar(r.returncode == 0, 'pg_dump', r.stderr[-400:])
    dc('dropdb -U supabase_admin --if-exists restauro; createdb -U supabase_admin -T template0 restauro; psql -U supabase_admin restauro -c "drop schema public"')
    r = dc('pg_restore -U supabase_admin --no-owner -d restauro /tmp/b.dump'); print('      avisos do pg_restore:', r.stderr.count('error:'))
    tabs = sql("select string_agg(table_schema || '.' || table_name, ' ' order by 1) from information_schema.tables where table_schema in ('public','privado') and table_type = 'BASE TABLE'").split() + ['auth.users']
    def dig(banco): return {t: dc(f"""psql -U supabase_admin {banco} -Atc "select count(*) || ' ' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '-') from {t} x" """).stdout.strip() for t in tabs}
    a, b = dig('postgres'), dig('restauro'); checar(all(a.values()) and a == b, f'restauração em banco vazio: {len(tabs)} tabelas idênticas, linha a linha', {t: (a[t], b[t]) for t in tabs if a[t] != b[t] or not a[t]})
v, op, rs = doc(); guardado = op['V2']; salvar(dict(op, V2={}), rs)
sql("update public.sistema_doc set valor = jsonb_set(valor, '{V2}', $j$" + json.dumps(guardado) + "$j$::jsonb), versao = versao + 1 where chave = 'operacional'; update public.sistema_doc set versao = versao + 1 where chave = 'restrito'"); checar(doc()[1]['V2'] == guardado, 'V2 apagado de propósito é restaurado do backup')

# ---------- 10. reversão ----------
print('== 10. Reversão e reaplicação ==')
if not FASE1: ok, e = arquivo(M[3] + '_reverter.sql'); checar(not ok and 'painel' in e, 'reversão do painel para, sem mudar nada, enquanto houver login de televisão')
if not FASE1: st, d = funcao({'acao': 'alterar_usuario', 'id': IDS['tv.ficticia'], 'papel': 'patio', 'funcoes': [F['Lavador']], 'ativo': False}, ADM); checar(st == 200, 'login da televisão convertido e desativado', d)
cont = contagens(); just = sql('select count(*) from public.os_tarefa_justificativas'); v2 = doc()[1]['V2']
for m in [os.path.join('fase1', 'reverter')] if FASE1 else [M[3] + '_reverter', M[2] + '_reverter', M[1] + '_reverter']: aplicar(m + '.sql')
op, rs = como_antiga(*doc()[1:]); checar(salvar(op, rs) == 'ok' and doc()[1]['V2'] == v2, 'versão antiga trabalha depois da reversão sem apagar V2')
a = tarefa(1009, 'Depois da reversão'); checar(rpc(LAN, 'iniciar_tarefa', p_tarefa=a) == 'ok' and rpc(LAN, 'concluir_tarefa', p_tarefa=a) == 'ok', 'pátio funciona no banco revertido', rpc.valor)
if FASE1:
    aplicar(F1); dif = {k: DEPOIS[k] for k in DEPOIS if DEPOIS[k] != estrutura().get(k)}; checar(not dif, 'com a proteção ainda instalada, o mesmo arquivo reaplica a fase 1', dif); aplicar(os.path.join('fase1', 'reverter.sql'))
aplicar(M[0] + '_reverter.sql'); fim = estrutura()
dif = {k: (ANTES[k], fim.get(k)) for k in ANTES if ANTES[k] != fim.get(k) and 'tipo_check' not in k}; checar(not dif, 'funções, permissões e políticas voltam a ser as anteriores', dif)
sobra = [k for k in fim if k not in ANTES and k[0] == 'f']; checar(not sobra, 'nenhuma função nova sobra', sobra)
c = contagens(); checar(all(c[k] >= cont[k] for k in cont) and sql('select count(*) from public.os_tarefa_justificativas') == just, 'eventos, tarefas e justificativas preservados', (cont, c))
for m in [F1[:-4]] if FASE1 else M: aplicar(m + '.sql')
dif = {k: (DEPOIS.get(k), estrutura().get(k)) for k in DEPOIS if DEPOIS[k] != estrutura().get(k)}; checar(not dif, 'reaplicação devolve exatamente a estrutura da 2.0', dif)
checar(sql('select count(*) from public.os_tarefa_justificativas') == just and rpc(ADM, 'registrar_tarefa_escritorio', p_tarefa=a, p_acao='corrigir', p_justificativa='Depois de reaplicar') == 'ok', 'a 2.0 volta a funcionar com o histórico anterior', rpc.valor)

# logins fictícios para o teste das telas (arquivo temporário da máquina de teste, nunca no repositório)
if os.environ.get('HML_SENHAS'):
    if not FASE1: st, d = criar('tv2.ficticia', 'Televisão Fictícia 2', 'painel'); checar(st == 200, 'login de televisão para o teste das telas', d)
    json.dump(SENHAS, open(os.environ['HML_SENHAS'], 'w'))

print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas')
for f in FALHAS: print(' - ', f)
sys.exit(1 if FALHAS else 0)
