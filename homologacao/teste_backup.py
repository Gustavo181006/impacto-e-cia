"""Ensaio do backup criptografado (backup/backup.mjs) no Supabase isolado: copia, apaga TUDO, restaura e compara linha a linha.
Roda por último: destrói os dados fictícios. Precisa de HML_URL, HML_DB, HML_CHAVE, HML_SECRETA, HML_SENHAS."""
import json, os, re, secrets, subprocess, sys, time, urllib.error, urllib.request
RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); TMP = os.environ.get('RUNNER_TEMP', '/tmp')
URL, DB, CHAVE, SECRETA = (os.environ[k] for k in ('HML_URL', 'HML_DB', 'HML_CHAVE', 'HML_SECRETA')); SENHAS = json.load(open(os.environ['HML_SENHAS']))
PROD = re.search(r'https://([a-z0-9]+)\.supabase\.co', open(os.path.join(RAIZ, 'site', 'config.js'), encoding='utf-8').read()).group(1)
if PROD in URL or PROD in DB or '127.0.0.1' not in DB: sys.exit('PARADO: só roda no ambiente isolado.')
m = re.match(r'postgres(?:ql)?://([^:]+):([^@]+)@([^:]+):(\d+)/', DB); FALHAS, OKS = [], []
FRASE = os.environ.get('HML_FRASE') or secrets.token_urlsafe(24)
AMB = dict(os.environ, BKP_USUARIO=m[1], BKP_SENHA_BANCO=m[2], BKP_HOST=m[3], BKP_PORTA=m[4], BKP_URL=URL, BKP_CHAVE_SECRETA=SECRETA, BKP_FRASE=FRASE)
def checar(c, nome, det=''): (OKS if c else FALHAS).append(nome); print(('  OK  ' if c else '  FALHOU ') + nome + ('' if c or det == '' else f' → {str(det)[-700:]}'), flush=True)
def sql(q):
    r = subprocess.run(['psql', DB, '-v', 'ON_ERROR_STOP=1', '-qAt'], input=q, capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr[-500:])
    return r.stdout.strip()
def bkp(*a, **amb):
    ini = time.time(); r = subprocess.run(['node', os.path.join(RAIZ, 'backup', 'backup.mjs'), *a], env=dict(AMB, **amb), capture_output=True, text=True); return r.returncode, r.stdout + r.stderr, time.time() - ini
def http(metodo, cam, corpo=None, chave=CHAVE, **cab):
    h = {'apikey': chave, 'Content-Type': 'application/json', **cab}
    try:
        with urllib.request.urlopen(urllib.request.Request(URL + cam, method=metodo, headers=h, data=None if corpo is None else json.dumps(corpo).encode()), timeout=60) as r: return r.status, r.read()
    except urllib.error.HTTPError as e: return e.code, e.read()
def tabelas(): return sql("select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public','privado') order by 1").split() + ['auth.users', 'auth.identities']
def digital(): return {t: sql(f"select count(*) || ' ' || coalesce(md5(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text)), '-') from {t} x") for t in tabelas()}
def fotos(): return sorted(x for x in sql("select case bucket_id when 'fotos-os' then name else '@financeiro/' || name end from storage.objects where bucket_id in ('fotos-os','financeiro')").split('\n') if x)  # fotos das OS e anexos do financeiro
def baixar(n): return http('GET', '/storage/v1/object/' + urllib.request.quote(n.replace('@financeiro/', 'financeiro/') if n[0] == '@' else 'fotos-os/' + n), chave=SECRETA)[1]
def apagar_fotos():
    if fotos():
        r = http('DELETE', '/storage/v1/object/fotos-os', {'prefixes': [x for x in fotos() if x[0] != '@']}, chave=SECRETA); anx = [x[12:] for x in fotos() if x[0] == '@']
        if anx: r = http('DELETE', '/storage/v1/object/financeiro', {'prefixes': anx}, chave=SECRETA)
        if r[0] >= 300 or fotos(): raise RuntimeError(f'não apagou as fotos: {r}')
def esvaziar():
    apagar_fotos()
    sql("truncate " + ', '.join(t for t in tabelas() if t.startswith(('public.', 'privado.'))) + " restart identity cascade; delete from auth.users")

print('== Backup criptografado ==')
def enviar(n, dados):
    h = {'apikey': SECRETA, 'Content-Type': 'image/png'}; urllib.request.urlopen(urllib.request.Request(URL + '/storage/v1/object/fotos-os/' + urllib.request.quote(n), method='POST', headers=h, data=dados), timeout=60).read()
if '--antes' in sys.argv:  # cópia do banco ainda sem as migrações novas, para provar que ela serve depois da atualização
    c, s, t = bkp('fazer', os.path.join(TMP, 'antes.icb')); checar(c == 0, 'cópia do banco na estrutura atual da produção', s); print(s); sys.exit(1 if FALHAS else 0)
A = os.path.join(TMP, 'depois.icb'); 
for i in range(12): enviar(f'{1000 + i}/{i}/foto {i}.png', secrets.token_bytes(700_000))  # tamanho parecido com o de uma foto real (limite: 1 MB)
antes, fs_ = digital(), fotos(); checar(any(x[0] == '@' for x in fs_), 'há anexo do financeiro para copiar'); bytes_ = {n: baixar(n) for n in fs_}; est = sql(open(os.path.join(RAIZ, 'homologacao', 'estrutura.sql'), encoding='utf-8').read())
c, s, t = bkp('fazer', A); checar(c == 0 and len(fs_) > 0, f'faz a cópia de {len(antes)} tabelas e {len(fs_)} foto(s) em {t:.1f} s', s); print(s)
checar(digital() == antes, 'fazer a cópia não muda nada no banco')
bruto = open(A, 'rb').read(); checar(b'Fict' not in bruto and b'operacional' not in bruto and FRASE.encode() not in bruto, 'arquivo ilegível sem a frase')
checar(FRASE not in s and m[2] not in s.split() and SECRETA not in s, 'nenhuma senha aparece na tela')
c, s, _ = bkp('conferir', A, BKP_FRASE='uma frase completamente errada'); checar(c != 0 and 'frase errada' in s, 'frase errada não abre', s)
x = bytearray(bruto); x[len(x) // 2] ^= 1; D = os.path.join(TMP, 'danificado.icb'); open(D, 'wb').write(x); c, s, _ = bkp('restaurar', D); checar(c != 0 and 'danificado' in s, 'um único bit trocado é detectado antes de restaurar', s)
c, s, _ = bkp('restaurar', A); checar(c != 0 and 'já tem usuários' in s and digital() == antes, 'recusa restaurar por cima de um banco em uso', s)
c, s, _ = bkp('fazer', A); checar(c != 0 and open(A, 'rb').read() == bruto, 'não sobrescreve um backup existente', s)
P = os.path.join(TMP, 'aberto'); c, s, _ = bkp('extrair', A, P); linhas = open(os.path.join(P, 'tabela', 'public.sistema_doc.jsonl'), encoding='utf-8').read().split('\n') if c == 0 else []; checar(len(linhas) == 2 and any('V2' in json.loads(l)['valor'] for l in linhas), 'extrai em arquivos legíveis, para recuperar só uma parte', s)

checar(os.path.exists(os.path.join(P, 'programa', 'supabase', 'functions', 'admin', 'index.ts')) and open(os.path.join(P, 'programa', 'site', 'sistema', 'index.html'), encoding='utf-8').read() == subprocess.run(['git', '-C', RAIZ, 'show', 'fef9c9c:site/sistema/index.html'], capture_output=True, text=True, encoding='utf-8').stdout, 'o programa que está no ar vai junto')
print('== Perda total e restauração =='); esvaziar(); checar(not fotos() and all(v.startswith('0 ') for v in digital().values()), 'tudo apagado (dados, logins e fotos)')
c, s, t = bkp('restaurar', A); checar(c == 0, f'restaura em {t:.1f} s', s); d = digital(); checar(d == antes, f'{len(d)} tabelas idênticas, linha a linha', {k: (antes[k], d.get(k)) for k in antes if antes[k] != d.get(k)})
checar(fotos() == fs_ and all(baixar(n) == bytes_[n] for n in fs_), 'fotos idênticas, byte a byte')
checar(sql(open(os.path.join(RAIZ, 'homologacao', 'estrutura.sql'), encoding='utf-8').read()) == est, 'a estrutura do banco não muda')
def entra(u):
    st, b = http('POST', '/functions/v1/admin', {'acao': 'entrar', 'usuario': u, 'senha': SENHAS[u]}); return json.loads(b).get('access_token') if st == 200 else None
adm, pat = entra('chefe.ficticio'), entra('lanterneiro.ficticio'); checar(adm and pat, 'administrador e pátio entram com as mesmas senhas')
st, b = http('POST', '/rest/v1/rpc/criar_tarefa', {'p_os': json.loads(sql("select json_agg(id) from (select id from public.os_patio limit 1) x"))[0], 'p_descricao': 'Depois da restauração', 'p_funcao': int(sql('select min(id) from public.funcoes'))}, Authorization='Bearer ' + (adm or '')); checar(st == 200, 'o sistema grava normalmente depois (numeração continua)', b)

if len(fs_) > 3:
    http('DELETE', '/storage/v1/object/fotos-os', {'prefixes': [x for x in fs_ if x[0] != '@'][:3]}, chave=SECRETA); falta = len(fs_) - len(fotos()); c, s, _ = bkp('restaurar-fotos', A)
    checar(c == 0 and falta == 3 and '3 enviadas' in s and fotos() == fs_, 'envio de fotos interrompido: continua só com as que faltam', s[-300:])
if os.path.exists(os.path.join(TMP, 'antes.icb')):
    print('== Cópia feita ANTES da atualização, restaurada DEPOIS dela =='); esvaziar(); c, s, t = bkp('restaurar', os.path.join(TMP, 'antes.icb')); checar(c == 0, f'restaura em {t:.1f} s', s)
    checar(sql("select count(*) from public.os_patio") == '30' and entra('chefe.ficticio'), 'OS e login de volta, colunas novas com o valor padrão')
print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas'); [print(' - ', f) for f in FALHAS]; sys.exit(1 if FALHAS else 0)
