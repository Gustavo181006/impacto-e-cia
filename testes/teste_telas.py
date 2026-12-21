"""Teste das telas do Impacto e Cia com um Supabase FALSO (em memória).
Serve a pasta site/ localmente e intercepta as chamadas ao Supabase. Verifica fluxos e erros de JavaScript."""
import base64, json, re, sys, threading, time, functools, http.server, socketserver, urllib.parse
from playwright.sync_api import sync_playwright

SITE = __import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..', 'site')
# senhas sorteadas a cada execução (nenhuma senha fica escrita no código)
import secrets
S = {k: 'Aa1#' + secrets.token_urlsafe(9) for k in ['adm', 'pin', 'lav', 'prov', 'nova', 'nova2', 'prov2', 'prov3']}
SB = 'https://zztdgqxoafxkegabtdgx.supabase.co'
OUT = __import__('tempfile').gettempdir()

def jwt(uid):
    b = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip('=')
    return b({'alg': 'HS256', 'typ': 'JWT'}) + '.' + b({'sub': uid, 'exp': int(time.time()) + 3600, 'role': 'authenticated', 'aud': 'authenticated'}) + '.c2lnbmF0dXJh'

# ---------------- estado do servidor falso ----------------
F = [{'id': i + 1, 'nome': n, 'ativo': True} for i, n in enumerate(['Funileiro', 'Preparador', 'Pintor', 'Polidor', 'Montador', 'Eletricista', 'Lavador'])]
U = {
    'u-adm': dict(id='u-adm', usuario='gustavo', nome='Gustavo Ferreira', papel='admin', ativo=True, deve_trocar_senha=False, senha=S['adm'], funcoes=[]),
    'u-pin': dict(id='u-pin', usuario='rafael.souza', nome='Rafael Souza', papel='patio', ativo=True, deve_trocar_senha=False, senha=S['pin'], funcoes=[3]),
    'u-lav': dict(id='u-lav', usuario='joao.lima', nome='João Lima', papel='patio', ativo=True, deve_trocar_senha=False, senha=S['lav'], funcoes=[7]),
    'u-nov': dict(id='u-nov', usuario='ana.paula', nome='Ana Paula', papel='patio', ativo=True, deve_trocar_senha=True, senha=S['prov'], funcoes=[2]),
}
for u in U.values():
    u.update(senha_provisoria_ate=None, ultimo_acesso=None, criado_em='2026-12-01T10:00:00Z')
OS_DOC = {'OS': [{'id': 1001, 'cliente': 'Cliente Secreto', 'tel': '33999990000', 'veiculo': 'Onix 2020', 'placa': 'TBS6B30', 'cor': 'Prata', 'origem': 'Particular', 'sinistro': '',
                  'etapa': 5, 'entrada': '2026-12-01T03:00:00.000Z', 'previsao': '2026-12-05T03:00:00.000Z', 'desdeEtapa': '2026-12-06T03:00:00.000Z', 'sol': ['Pintar porta'], 'pecas': [], 'obs': '', 'hist': [], 'tempos': [3, 1, 0, 1, 1]}],
          'CLIENTES': [{'nome': 'Cliente Secreto'}], 'ESTOQUE': [], 'MOVS': [], 'AVAL': [], 'AGENDA': [], 'EMPRESA': {}, 'FUNC': []}
DOCS = {'operacional': OS_DOC, 'restrito': {'osFin': {'1001': {'cobrado': 5000, 'recebido': 0, 'mo': 900, 'custos': [], 'pecasCusto': []}}}}
VERSAO = [3]
OSP = [{'id': 1001, 'veiculo': 'Onix 2020', 'placa': 'TBS6B30', 'cor': 'Prata', 'etapa': 5, 'entrada': '2026-12-01T03:00:00Z', 'previsao': '2026-12-05T03:00:00Z',
        'desde_etapa': '2026-12-06T03:00:00Z', 'entregue': None, 'servicos': ['Pintar porta'], 'pecas': [{'nome': 'Porta', 'qtd': 1, 'origem': 'Oficina'}]}]
TAR = []
EVT = []
FOTOS = set()
AUD = []
SESS = {}   # token -> uid
CHAMADAS = []
OFFLINE = {'rpc': False}

def agora(): return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
def pub(u): return {k: v for k, v in u.items() if k not in ('senha', 'funcoes')}
def papel_ok(uid):
    u = U.get(uid); return u['papel'] if u and u['ativo'] and not u['deve_trocar_senha'] else None
def evento(t, tipo, uid, para=None, det=None):
    EVT.append({'id': len(EVT) + 1, 'tarefa_id': t['id'], 'os_id': t['os_id'], 'tipo': tipo, 'usuario': uid, 'para': para, 'detalhe': det, 'criado_em': agora()})

class Erro(Exception):
    def __init__(self, msg, code='22023', status=400): self.msg, self.code, self.status = msg, code, status

def rpc(nome, a, uid):
    p = papel_ok(uid)
    if nome == 'meu_estado':
        u = U[uid]; d = pub(u); d['funcoes'] = u['funcoes']; return d
    if nome == 'registrar_evento': return None
    if p is None: raise Erro('Sem permissão.', '42501', 403)
    if nome == 'equipe': return [{'id': u['id'], 'nome': u['nome'], 'papel': u['papel'], 'funcoes': u['funcoes']} for u in U.values() if u['ativo']]
    if nome == 'salvar_sistema':
        if p != 'admin': raise Erro('Somente o administrador pode alterar os dados.', '42501', 403)
        DOCS['operacional'], DOCS['restrito'] = a['p_operacional'], a['p_restrito']; VERSAO[0] += 1
        OSP[:] = [{'id': o['id'], 'veiculo': o.get('veiculo'), 'placa': o.get('placa'), 'cor': o.get('cor'), 'etapa': o.get('etapa', 0), 'entrada': o.get('entrada'), 'previsao': o.get('previsao'),
                   'desde_etapa': o.get('desdeEtapa'), 'entregue': o.get('entregue'), 'servicos': o.get('sol', []), 'pecas': [{k: x[k] for k in ('nome', 'qtd', 'origem', 'orc', 'chegou', 'chegouEm') if x.get(k) is not None} for x in o.get('pecas', [])]} for o in a['p_operacional'].get('OS', [])]
        return VERSAO[0]
    t = next((x for x in TAR if x['id'] == a.get('p_tarefa')), None)
    if nome == 'criar_tarefa':
        if p != 'admin': raise Erro('Somente o administrador pode fazer isso.', '42501', 403)
        if not any(o['id'] == a['p_os'] for o in OSP): raise Erro('OS não encontrada. Salve a OS antes de criar tarefas.')
        r = a.get('p_responsavel')
        if r and a['p_funcao'] not in U[r]['funcoes']: raise Erro('Este funcionário não está ativo ou não tem essa função.')
        t = {'id': len(TAR) + 101, 'os_id': a['p_os'], 'ordem': len([x for x in TAR if x['os_id'] == a['p_os']]) + 1, 'descricao': a['p_descricao'], 'funcao_id': a['p_funcao'], 'responsavel': r,
             'situacao': 'pendente', 'iniciada_em': None, 'concluida_em': None, 'concluida_por': None, 'observacao': None, 'fotos': [], 'criado_em': agora(), 'criado_por': uid}
        TAR.append(t); evento(t, 'criada', uid)
        if r: evento(t, 'designada', uid, r)
        return t['id']
    if t is None: raise Erro('Tarefa não encontrada.')
    if nome == 'designar_tarefa':
        if p != 'admin': raise Erro('Somente o administrador pode fazer isso.', '42501', 403)
        ant = t['responsavel']; t.update(responsavel=a.get('p_responsavel'), situacao='pendente', iniciada_em=None)
        evento(t, 'liberada' if not t['responsavel'] else 'trocada' if ant else 'designada', uid, t['responsavel'], a.get('p_motivo')); return None
    if nome == 'excluir_tarefa': TAR.remove(t); return None
    if nome == 'reabrir_tarefa': t.update(situacao='em_andamento', concluida_em=None, concluida_por=None); evento(t, 'reaberta', uid); return None
    if p != 'patio': raise Erro('Sem permissão.', '42501', 403)
    if nome == 'pegar_tarefa':
        if t['funcao_id'] not in U[uid]['funcoes']: raise Erro('Esta tarefa é de outra função.', '42501', 403)
        if t['responsavel']: raise Erro('Outra pessoa já pegou esta tarefa.')
        t['responsavel'] = uid; evento(t, 'pegou', uid, uid); return None
    if t['responsavel'] != uid: raise Erro('Esta tarefa está designada a outro funcionário.', '42501', 403)
    if nome == 'iniciar_tarefa':
        if t['situacao'] == 'concluida': raise Erro('Esta tarefa já foi concluída.')
        t.update(situacao='em_andamento', iniciada_em=agora()); evento(t, 'iniciada', uid); return None
    if nome == 'concluir_tarefa':
        if t['situacao'] == 'concluida': raise Erro('Esta tarefa já foi concluída.')
        for f in a.get('p_fotos') or []:
            if not f.startswith(f"{t['os_id']}/{t['id']}/") or f not in FOTOS: raise Erro('Foto inválida.')
        t.update(situacao='concluida', iniciada_em=t['iniciada_em'] or agora(), concluida_em=agora(), concluida_por=uid, observacao=a.get('p_observacao'), fotos=a.get('p_fotos') or [])
        evento(t, 'concluida', uid); return None
    raise Erro('rpc desconhecida ' + nome)

def tabela(nome, uid, q):
    p = papel_ok(uid)
    if nome == 'usuarios': rows = [pub(u) for u in U.values() if p == 'admin' or u['id'] == uid]
    elif nome == 'usuario_funcoes': rows = [{'usuario_id': u['id'], 'funcao_id': f} for u in U.values() for f in u['funcoes'] if p == 'admin' or u['id'] == uid]
    elif p is None: rows = []
    elif nome == 'sistema_doc': rows = [{'chave': k, 'valor': v, 'versao': VERSAO[0]} for k, v in DOCS.items()] if p == 'admin' else []
    elif nome == 'funcoes': rows = F
    elif nome == 'os_patio': rows = OSP
    elif nome == 'os_tarefas': rows = TAR
    elif nome == 'os_tarefa_eventos': rows = [e for e in EVT if 'os_id' not in q or str(e['os_id']) == q['os_id'][0].replace('eq.', '')]
    elif nome == 'auditoria': rows = AUD if p == 'admin' else []
    else: rows = []
    if 'chave' in q: rows = [r for r in rows if r.get('chave') == q['chave'][0].replace('eq.', '')]
    return rows

def funcao_admin(corpo, uid):
    ac = corpo.get('acao')
    if ac == 'estado': return 200, {'configurado': True}
    if ac == 'entrar':
        u = next((x for x in U.values() if x['usuario'] == corpo.get('usuario')), None)
        if not u or u['senha'] != corpo.get('senha'): return 400, {'erro': 'Usuário ou senha incorretos.'}
        if not u['ativo']: return 403, {'erro': 'Este login está desativado. Fale com o administrador.'}
        tok = jwt(u['id']); SESS[tok] = u['id']; u['ultimo_acesso'] = agora()
        AUD.insert(0, {'criado_em': agora(), 'usuario': u['id'], 'perfil': u['papel'], 'acao': 'login', 'alvo': u['usuario']})
        return 200, {'access_token': tok, 'refresh_token': 'r-' + u['id'], 'deve_trocar_senha': u['deve_trocar_senha']}
    if not uid: return 401, {'erro': 'Sessão inválida. Entre novamente.'}
    eu = U[uid]
    if ac == 'trocar_senha_inicial':
        s = corpo.get('nova_senha', '')
        if len(s) < 12: return 400, {'erro': 'A senha precisa ter pelo menos 12 caracteres.'}
        if s == eu['senha']: return 400, {'erro': 'A nova senha precisa ser diferente da provisória.'}
        eu.update(senha=s, deve_trocar_senha=False); return 200, {'ok': True}
    if ac == 'minha_senha':
        if corpo.get('senha_atual') != eu['senha']: return 403, {'erro': 'A senha atual está incorreta.'}
        eu['senha'] = corpo['nova_senha']; return 200, {'ok': True}
    if eu['papel'] != 'admin': return 403, {'erro': 'Somente o administrador geral pode fazer isso.'}
    if ac == 'criar_usuario':
        if any(x['usuario'] == corpo['usuario'] for x in U.values()): return 409, {'erro': 'Esse usuário já existe. Escolha outro.'}
        nid = 'u-' + corpo['usuario']
        U[nid] = dict(id=nid, usuario=corpo['usuario'], nome=corpo['nome'], papel=corpo['papel'], ativo=True, deve_trocar_senha=True, senha=S['prov2'],
                      funcoes=corpo.get('funcoes', []), senha_provisoria_ate='2026-12-10T23:00:00Z', ultimo_acesso=None, criado_em=agora())
        return 200, {'ok': True, 'id': nid, 'senha_provisoria': S['prov2'], 'validade_horas': 72}
    if ac == 'redefinir_senha':
        U[corpo['id']].update(deve_trocar_senha=True, senha=S['prov3']); return 200, {'ok': True, 'senha_provisoria': S['prov3'], 'validade_horas': 72}
    if ac == 'alterar_usuario':
        x = U[corpo['id']]
        for k in ('nome', 'papel', 'ativo', 'funcoes'):
            if k in corpo: x[k] = corpo[k]
        return 200, {'ok': True}
    return 400, {'erro': 'Ação desconhecida.'}

def tratar(route):
    req = route.request; url = urllib.parse.urlparse(req.url); q = urllib.parse.parse_qs(url.query)
    tok = (req.headers.get('authorization') or '').replace('Bearer ', '')
    uid = SESS.get(tok)
    corpo = {}
    try:
        buf = req.post_data_buffer
        if buf and not url.path.startswith('/storage/v1/object/fotos-os/'): corpo = json.loads(buf.decode('utf-8'))
    except Exception: corpo = {}
    CHAMADAS.append((req.method, url.path))
    def resp(st, body, extra=None):
        h = {'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*'}
        route.fulfill(status=st, headers=h, body=json.dumps(body))
    if req.method == 'OPTIONS': return resp(200, {})
    path = url.path
    if path == '/functions/v1/admin':
        st, b = funcao_admin(corpo, uid); return resp(st, b)
    if path == '/auth/v1/user':
        if not uid: return resp(401, {'msg': 'invalid'})
        return resp(200, {'id': uid, 'aud': 'authenticated', 'role': 'authenticated', 'email': U[uid]['usuario'] + '@x', 'app_metadata': {}, 'user_metadata': {}, 'created_at': agora()})
    if path == '/auth/v1/logout': return route.fulfill(status=204, body='')
    if path == '/auth/v1/token':
        rid = corpo.get('refresh_token', '')[2:]
        if rid in U: tok2 = jwt(rid); SESS[tok2] = rid; return resp(200, {'access_token': tok2, 'refresh_token': 'r-' + rid, 'expires_in': 3600, 'token_type': 'bearer', 'user': {'id': rid}})
        return resp(400, {'msg': 'invalid'})
    if path.startswith('/rest/v1/rpc/'):
        if OFFLINE['rpc'] and path.split('/')[-1] in ('iniciar_tarefa', 'pegar_tarefa', 'concluir_tarefa'): return route.abort('internetdisconnected')
        try: return resp(200, rpc(path.split('/')[-1], corpo, uid))
        except Erro as e: return resp(e.status, {'code': e.code, 'message': e.msg, 'details': None, 'hint': None})
    if path.startswith('/rest/v1/'):
        nome = path.split('/')[-1]
        if req.method == 'GET':
            rows = tabela(nome, uid, q)
            if 'vnd.pgrst.object' in (req.headers.get('accept') or ''): return resp(200, rows[0] if rows else None)
            return resp(200, rows)
        if nome == 'funcoes' and papel_ok(uid) == 'admin':
            if req.method == 'POST': F.append({'id': len(F) + 1, 'nome': corpo['nome'], 'ativo': True}); return resp(201, [])
            if req.method == 'PATCH':
                fid = int(q['id'][0].replace('eq.', '')); next(f for f in F if f['id'] == fid).update(corpo); return resp(204, [])
        return resp(403, {'code': '42501', 'message': 'permission denied'})
    if path.startswith('/storage/v1/object/sign/'):
        return resp(200, [{'path': p, 'signedURL': '/object/sign/fotos-os/' + p + '?token=t', 'signedUrl': SB + '/storage/v1/object/sign/fotos-os/' + p + '?token=t', 'error': None} for p in corpo.get('paths', [])])
    if path.startswith('/storage/v1/object/fotos-os/'):
        pth = path[len('/storage/v1/object/fotos-os/'):]
        t = next((x for x in TAR if pth.startswith(f"{x['os_id']}/{x['id']}/")), None)
        if not t or t['responsavel'] != uid: return resp(403, {'statusCode': '403', 'error': 'Unauthorized', 'message': 'new row violates row-level security policy'})
        FOTOS.add(pth); return resp(200, {'Key': 'fotos-os/' + pth, 'Id': 'x'})
    if '/realtime/' in path: return route.abort()
    return resp(404, {'erro': 'nao mockado ' + path})

# ---------------- servidor local da pasta site ----------------
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.daemon_threads = True; socketserver.ThreadingTCPServer.request_queue_size = 128  # a fila padrão (5) derruba arquivos com várias suítes juntas
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=SITE)); PORTA = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORTA}/sistema/'

FALHAS, OKS = [], []
def checar(cond, nome):
    (OKS if cond else FALHAS).append(nome); print(('  OK  ' if cond else '  FALHOU ') + nome)

with sync_playwright() as pw:
    nav = pw.chromium.launch(args=['--no-sandbox'])
    def nova_pagina(w=1280, h=900):
        ctx = nav.new_context(viewport={'width': w, 'height': h}, locale='pt-BR', timezone_id='America/Sao_Paulo')
        pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append('pageerror: ' + str(e)))
        pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and 'WebSocket' not in m.text and erros.append('console: ' + m.text))
        ctx.route(SB + '/**', tratar)
        ctx.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), lambda r: r.abort())
        return ctx, pg, erros
    def login(pg, usuario, senha):
        pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.fill('#lg_u', usuario); pg.fill('#lg_s', senha); pg.click('#lg_b')
    def esperar(pg, sel, erros):
        try: pg.wait_for_selector(sel, timeout=8000)
        except Exception:
            print('DEBUG tela:', pg.inner_text('body')[:400]); print('DEBUG erros:', erros[:5]); print('DEBUG chamadas:', CHAMADAS[-12:]); raise

    print('== Administrador ==')
    ctx, pg, erros = nova_pagina()
    login(pg, 'gustavo', 'senha errada'); pg.wait_for_selector('#login .al.bad')
    checar('incorretos' in pg.inner_text('#login'), 'login errado mostra "Usuário ou senha incorretos"')
    login(pg, 'GUSTAVO ', S['adm']); esperar(pg,'#nav a',erros); pg.wait_for_timeout(400)
    checar('Administrador geral' in pg.inner_text('.side'), 'admin entra com usuário (maiúsculas e espaço tolerados)')
    menu = pg.inner_text('#nav'); checar('Financeiro' in menu and 'Usuários e acesso' in menu, 'admin vê Financeiro e Usuários e acesso')
    pg.evaluate("openOS(1001)"); pg.wait_for_selector('#mdlBox h2')
    checar('Nenhuma tarefa ainda' in pg.inner_text('#mdlBox'), 'ficha da OS mostra área de tarefas vazia')
    pg.click("#mdlBox button:has-text('+ Tarefa')"); pg.fill('#tf_desc', 'Pintura da porta'); pg.dispatch_event('#tf_desc', 'input')
    checar(pg.eval_on_selector('#tf_fun', 'e=>e.options[e.selectedIndex].text') == 'Pintor', 'descrição "Pintura" sugere a função Pintor')
    opts = pg.eval_on_selector_all('#tf_resp option', 'o=>o.map(x=>x.text)')
    checar(any('Rafael' in o for o in opts) and not any('João' in o for o in opts), 'lista de responsáveis mostra só quem tem a função')
    pg.select_option('#tf_resp', 'u-pin'); pg.click('#tf_b'); pg.wait_for_timeout(700)
    pg.click("#mdlBox button:has-text('+ Tarefa')"); pg.fill('#tf_desc', 'Lavagem final'); pg.dispatch_event('#tf_desc', 'input'); pg.click('#tf_b'); pg.wait_for_timeout(700)
    txt = pg.inner_text('#mdlBox')
    checar('Pintura da porta' in txt and 'Rafael Souza' in txt and 'Lavagem final' in txt and 'Livre para a função' in txt, 'tarefas aparecem na ficha com responsável e "livre"')
    pg.click("#mdlBox details summary"); pg.wait_for_timeout(600)
    checar('Designada para Rafael Souza' in pg.inner_text('#mdlBox'), 'histórico mostra quem designou para quem')
    pg.screenshot(path=f'{OUT}/1-admin-ficha-os.png', full_page=False)
    pg.evaluate("closeModal();nav('acesso')"); pg.wait_for_timeout(300)
    checar('rafael.souza' in pg.inner_text('#view') and 'Aguardando 1º acesso' in pg.inner_text('#view'), 'lista de usuários com situação')
    pg.click("button:has-text('+ Novo usuário')"); pg.fill('#us_nome', 'Carlos Ândrade Silva'); pg.dispatch_event('#us_nome', 'input')
    checar(pg.input_value('#us_usu') == 'carlos.silva', 'usuário sugerido a partir do nome (sem acento)')
    pg.click('#us_b'); pg.wait_for_timeout(300)
    checar('Escolha pelo menos uma função' in pg.inner_text('#toast'), 'pátio sem função é recusado na tela')
    pg.check('.us_fun[value="1"]'); pg.click('#us_b'); pg.wait_for_selector('#pv_txt')
    checar(pg.inner_text('#pv_txt') == S['prov2'], 'senha provisória mostrada uma vez após cadastrar')
    pg.screenshot(path=f'{OUT}/2-admin-senha-provisoria.png')
    pg.evaluate("closeDlg()"); pg.click("button:has-text('Funções')"); pg.wait_for_timeout(200)
    pg.fill('#fn_nome', 'Mecânico'); pg.click("button:has-text('Adicionar')"); pg.wait_for_timeout(500)
    checar('Mecânico' in pg.inner_text('#view'), 'admin cria função nova')
    pg.click("button:has-text('Registro de atividades')"); pg.wait_for_timeout(500)
    checar('Entrou no sistema' in pg.inner_text('#view'), 'registro de atividades com nomes')
    pg.click("button:has-text('Minha senha')"); pg.wait_for_selector('#ms_atual')
    pg.evaluate("relT='func';nav('rel')"); pg.wait_for_timeout(200)
    checar('Serviços por funcionário' in pg.inner_text('#view'), 'relatório Serviços por funcionário abre')
    pg.screenshot(path=f'{OUT}/3-admin-usuarios.png')
    # formulário na página não pode ser apagado pela atualização automática
    pg.evaluate("nav('recibos')"); pg.wait_for_selector('#rc_nome')
    pg.fill('#rc_nome', 'Fulano Recibo'); pg.fill('#rc_bruto', '150,00'); pg.focus('#rc_ref')
    TAR.append({'id': 990, 'os_id': 1001, 'ordem': 9, 'descricao': 'Mudança de outro aparelho', 'funcao_id': 4, 'responsavel': None, 'situacao': 'pendente', 'iniciada_em': None,
                'concluida_em': None, 'concluida_por': None, 'observacao': None, 'fotos': [], 'criado_em': agora(), 'criado_por': 'u-adm'})
    pg.evaluate("conferirVersao()"); pg.wait_for_timeout(1500)
    checar(pg.input_value('#rc_nome') == 'Fulano Recibo' and pg.input_value('#rc_bruto') == '150,00', 'recibo em preenchimento NÃO é apagado pela atualização automática')
    pg.click('body', position={'x': 5, 'y': 5}); pg.evaluate("conferirVersao()"); pg.wait_for_timeout(1200)
    checar(pg.input_value('#rc_nome') == 'Fulano Recibo', 'mesmo clicando fora do campo, o que foi digitado continua')
    pg.evaluate("nav('dashboard');openOS(1001)"); pg.wait_for_selector('#mdlBox h2')
    TAR[-1]['descricao'] = 'Mudança vista na ficha'
    pg.evaluate("conferirVersao()"); pg.wait_for_timeout(1500)
    checar('Mudança vista na ficha' in pg.inner_text('#mdlBox'), 'sem ninguém digitando, a tela se atualiza sozinha')
    TAR.pop(); pg.evaluate("closeModal()")
    # recibos: 3 por folha A4, PDF com todos os recibos do dia e correção sem refazer o recibo
    pg.evaluate("nav('recibos')"); pg.wait_for_selector('#rc_nome')
    checar('13º salário (1ª parcela)' in pg.eval_on_selector_all('#rc_tipo option', 'o=>o.map(x=>x.text)'), 'tipos de recibo mantêm as opções de 13º')
    for i, nome in enumerate(['Recibo Um', 'Recibo Dois', 'Recibo Tres', 'Recibo Quatro']):
        pg.fill('#rc_nome', nome); pg.fill('#rc_bruto', f'{100 * (i + 1)},00'); pg.click("button:has-text('Gerar recibo')"); pg.wait_for_timeout(250)
    prop = pg.eval_on_selector('.recprev', 'e=>{var r=e.getBoundingClientRect();return r.width/r.height}')
    checar(abs(prop - 210 / 99) < 0.03, 'pré-visualização do recibo com 1/3 de folha A4 (21 x 9,9 cm)')
    checar('Imprimir / salvar PDF (4)' in pg.inner_text('#view'), 'recibos do dia contados para imprimir ou salvar em PDF')
    pg.click("h2 button:has-text('Corrigir')"); pg.wait_for_selector('#rc_nome')
    checar(pg.input_value('#rc_nome') == 'Recibo Quatro' and pg.input_value('#rc_bruto') == '400,00' and 'Corrigir recibo nº 0004' in pg.inner_text('#view'), 'Corrigir abre o recibo no formulário já preenchido')
    pg.fill('#rc_nome', 'Recibo Quatro Corrigido'); pg.fill('#rc_bruto', '450,00'); pg.click("button:has-text('Salvar correção')"); pg.wait_for_timeout(1200)
    R = json.loads(pg.evaluate("JSON.stringify(RECIBOS)"))
    checar(len(R) == 4 and R[-1]['n'] == 4 and R[-1]['nome'] == 'Recibo Quatro Corrigido' and R[-1]['bruto'] == 450 and R[-1]['hist'][0]['antes']['nome'] == 'Recibo Quatro',
           'correção mantém o número, troca os dados e guarda a versão anterior')
    checar(any(r.get('nome') == 'Recibo Quatro Corrigido' and r.get('hist') for r in DOCS['restrito'].get('RECIBOS', [])), 'correção do recibo gravada no servidor')
    checar('corrigido' in pg.inner_text('#view') and 'Gerar recibo' in pg.inner_text('#view'), 'recibo marcado como corrigido e formulário volta ao normal')
    pg.evaluate("window._print=window.print;window.print=function(){};imprimirDia()")
    pdf = pg.pdf(prefer_css_page_size=True)
    paginas = len(re.findall(rb'/Type\s*/Page[^s]', pdf))
    checar(paginas == 2 and re.search(rb'/MediaBox\s*\[0 0 59[45]\.\d+ 84[12]\.\d+\]', pdf), f'PDF do dia: 4 recibos em 2 folhas A4 ({paginas} páginas)')
    pg.evaluate("window.dispatchEvent(new Event('afterprint'));window.print=window._print")
    checar(pg.evaluate("!document.body.classList.contains('imp-rec')&&document.title.indexOf('Recibos')<0&&!$('pgRec').textContent"), 'depois de imprimir, a tela e as margens voltam ao normal')
    pg.screenshot(path=f'{OUT}/4b-admin-recibos.png', full_page=True)
    # orçamento do Cilia em PDF (arquivo de exemplo fora do repositório: tem dados reais de cliente)
    PDF = __import__('os').environ.get('ORCAMENTO_EXEMPLO', '')
    if PDF and __import__('os').path.exists(PDF):
        pg.evaluate("nav('os')"); pg.wait_for_timeout(200)
        with pg.expect_file_chooser() as fc: pg.click("button:has-text('Importar orçamento')")
        fc.value.set_files(PDF); pg.wait_for_selector('#orc_b', timeout=20000)
        # tudo o que se espera vem do próprio PDF lido (nenhum dado do orçamento fica escrito neste teste)
        L = json.loads(pg.evaluate("""JSON.stringify({placa:ORC_LIDO.placa,cliente:ORC_LIDO.cliente,np:ORC_LIDO.itens.filter(function(i){return i.troca||i.fornecimento}).length,
          ns:ORC_LIDO.itens.filter(function(i){return !(i.troca||i.fornecimento)}).length,soma:ORC_LIDO.somaPecas,total:ORC_LIDO.totalGeral,confere:ORC_LIDO.confereTotal,
          serv:(function(){var s=ORC_LIDO.itens.find(function(i){return !(i.troca||i.fornecimento)});return s?s.nome+' — '+descServ(s):''})()})"""))
        globals()['ORC_TESTE'] = L
        txt = pg.inner_text('#dlgBox')
        checar(L['confere'] and 'Conferido' in txt and f"Peças ({L['np']})" in txt and L['placa'] in txt and L['np'] >= 2, 'PDF do Cilia lido: peças, serviços e soma conferida com o Total Peças')
        pg.select_option('.orc-forn[data-k="1"]', 'Seguradora')
        pg.click('#orc_b'); pg.wait_for_selector('#mdlBox h2'); pg.wait_for_timeout(500)
        txt = pg.inner_text('#mdlBox'); n = L['np']
        checar(f"{n - 1} peças da oficina" in txt and '1 peça da seguradora' in txt and f"0 de {n} chegaram" in txt, 'OS criada com peças separadas por fornecimento')
        checar(not L['ns'] or L['serv'] in txt, 'reparo e pintura viram solicitações da OS')
        pg.click("#mdlBox td input[type=checkbox] >> nth=0"); pg.wait_for_timeout(600)
        txt = pg.inner_text('#mdlBox')
        checar(f"1 de {n} chegaram" in txt and pg.locator('#mdlBox input[type=date]').count() == 1, 'marcar chegada mostra contagem e data')
        pg.wait_for_timeout(800)
        op = next(o for o in DOCS['operacional']['OS'] if o['placa'] == L['placa']); rf = DOCS['restrito']['osFin'][str(op['id'])]
        checar(all('preco' not in x and 'custo' not in x for x in op['pecas']) and 'orc' not in op and 'cobrado' not in op, 'valores do orçamento NÃO vão para o documento operacional')
        checar(abs(sum(rf['pecasPreco']) - L['soma']) < 0.01 and rf['orc']['totalGeral'] == L['total'] and rf['cobrado'] == L['total'], 'valores ficam no documento restrito (iguais aos do PDF)')
        checar(op['pecas'][0]['chegou'] is True and op['pecas'][0]['chegouEm'], 'chegada salva com data')
        pg.evaluate("closeModal()")
        with pg.expect_file_chooser() as fc: pg.evaluate("importarOrcamento(" + str(op['id']) + ")")
        fc.value.set_files(PDF); pg.wait_for_selector('#orc_b', timeout=20000)
        checar('já foi importado' in pg.inner_text('#dlgBox'), 'reimportar o mesmo orçamento avisa')
        pg.click('#orc_b'); pg.wait_for_timeout(600)
        checar(len(next(o for o in DOCS['operacional']['OS'] if o['placa'] == L['placa'])['pecas']) == n, 'reimportar não duplica peças')
        pg.evaluate("closeModal()")
        pg.screenshot(path=f'{OUT}/7-admin-orcamento.png')
    else:
        print('  (pulado) importação do PDF: defina ORCAMENTO_EXEMPLO com um PDF do Cilia')
    checar(not erros, 'admin: nenhum erro de JavaScript ' + (str(erros[:3]) if erros else ''))
    ctx.close()

    print('== Primeiro acesso ==')
    ctx, pg, erros = nova_pagina(390, 844)
    login(pg, 'ana.paula', S['prov']); pg.wait_for_selector('#pa_s')
    checar('primeiro acesso' in pg.inner_text('#login'), 'senha provisória leva à tela "Crie sua senha"')
    checar(not any('Cliente' in c[1] for c in CHAMADAS), 'nenhum dado pedido antes de trocar a senha')
    pg.fill('#pa_s', 'curta'); pg.fill('#pa_s2', 'curta'); pg.click('#pa_b'); pg.wait_for_selector('#login .al.bad')
    checar('12 caracteres' in pg.inner_text('#login'), 'senha fraca recusada no primeiro acesso')
    pg.fill('#pa_s', S['nova']); pg.fill('#pa_s2', S['nova2']); pg.click('#pa_b'); pg.wait_for_selector('#login .al.bad')
    checar('não conferem' in pg.inner_text('#login'), 'senhas diferentes recusadas')
    pg.fill('#pa_s', S['nova']); pg.fill('#pa_s2', S['nova']); pg.click('#pa_b'); esperar(pg,'#nav a',erros); pg.wait_for_timeout(300)
    checar('Minhas tarefas' in pg.inner_text('#view'), 'depois de criar a senha, entra direto em Minhas tarefas')
    checar(not erros, 'primeiro acesso: nenhum erro de JavaScript ' + (str(erros[:3]) if erros else ''))
    ctx.close()

    print('== Pátio no celular (pintor) ==')
    ctx, pg, erros = nova_pagina(390, 844)
    n_antes = len(CHAMADAS)
    login(pg, 'rafael.souza', S['pin']); pg.wait_for_selector('.tcard'); pg.wait_for_timeout(300)
    menu = pg.inner_text('#nav')
    checar('Financeiro' not in menu and 'Estoque' not in menu and 'Clientes' not in menu and 'Usuários' not in menu, 'pátio não vê Financeiro, Estoque, Clientes nem Usuários')
    corpo = pg.inner_text('body')
    checar('Cliente Secreto' not in corpo and '33999990000' not in corpo and 'R$' not in corpo, 'nenhum nome de cliente, telefone ou valor na tela do pátio')
    checar(not any(c[1].endswith('/sistema_doc') for c in CHAMADAS[n_antes:]), 'pátio nem pede os documentos do sistema')
    checar('TBS6B30' in corpo and 'Pintura da porta' in corpo and 'Atrasado' in corpo, 'cartão com placa, tarefa e aviso de atraso')
    checar('Lavagem final' not in pg.inner_text('#view'), 'tarefa de outra função não aparece como "livre" para o pintor')
    pg.screenshot(path=f'{OUT}/4-patio-minhas-tarefas.png', full_page=True)
    pg.evaluate("openOS(1001)"); pg.wait_for_timeout(200)
    checar('Somente o administrador' in pg.inner_text('#toast'), 'pátio não abre a ficha completa da OS (nem pelo console)')
    pg.click("button:has-text('Iniciar')"); pg.wait_for_timeout(600)
    checar('Em andamento' in pg.inner_text('#view'), 'Iniciar muda a tarefa para Em andamento')
    pg.click("button:has-text('Concluir')"); pg.wait_for_selector('#ct_obs')
    pg.fill('#ct_obs', 'Porta pintada')
    png = open(f'{OUT}/1-admin-ficha-os.png', 'rb').read()
    pg.set_input_files('input[capture]', files=[{'name': 'foto.png', 'mimeType': 'image/png', 'buffer': png}])
    pg.wait_for_selector('#ct_prev img')
    pg.click('#ct_b'); pg.wait_for_timeout(1500)
    t = next(x for x in TAR if x['descricao'] == 'Pintura da porta')
    checar(t['situacao'] == 'concluida' and t['concluida_por'] == 'u-pin' and len(t['fotos']) == 1 and t['observacao'] == 'Porta pintada', 'Concluir grava quem fez, observação e foto')
    checar(any(f.endswith('.jpg') for f in FOTOS), 'foto reduzida e enviada como JPEG')
    pg.evaluate("nav('osp')"); pg.wait_for_timeout(200); pg.click('.tcard'); pg.wait_for_selector('#mdlBox h2'); pg.wait_for_timeout(500)
    txt = pg.inner_text('#mdlBox')
    checar('Rafael Souza' in txt and 'Concluída' in txt and 'Cliente Secreto' not in txt, 'ficha do carro no pátio: quem fez cada parte, sem cliente')
    pg.screenshot(path=f'{OUT}/5-patio-ficha-carro.png', full_page=True)
    L = globals().get('ORC_TESTE')
    if L and any(o['placa'] == L['placa'] for o in OSP):
        oid = next(o['id'] for o in OSP if o['placa'] == L['placa'])
        pg.evaluate(f"closeModal();atualizarTarefas()"); pg.wait_for_timeout(600); pg.evaluate(f"abrirOSP({oid})"); pg.wait_for_selector('#mdlBox h2'); pg.wait_for_timeout(300)
        txt = pg.inner_text('#mdlBox')
        checar(f"1 de {L['np']} chegaram" in txt and 'Seguradora' in txt and 'aguardando' in txt and 'R$' not in txt and (not L['cliente'] or L['cliente'].upper() not in txt.upper()), 'pátio vê peças, fornecimento e chegada, sem preço nem cliente')
        pg.screenshot(path=f'{OUT}/8-patio-pecas.png', full_page=True)
    pg.evaluate("closeModal();nav('feito')"); pg.wait_for_timeout(200)
    checar('Pintura da porta' in pg.inner_text('#view'), '"O que já fiz" lista a tarefa concluída')
    checar(not erros, 'pintor: nenhum erro de JavaScript ' + (str(erros[:3]) if erros else ''))
    ctx.close()

    print('== Sem internet (lavador) ==')
    ctx, pg, erros = nova_pagina(390, 844)
    login(pg, 'joao.lima', S['lav']); esperar(pg,'#view h1',erros); pg.wait_for_timeout(300)
    checar('Livres para a sua função' in pg.inner_text('#view') and 'Lavagem final' in pg.inner_text('#view'), 'lavador vê a tarefa livre da sua função')
    pg.click("button:has-text('Pegar tarefa')"); pg.wait_for_timeout(600)
    OFFLINE['rpc'] = True
    pg.click("button:has-text('Iniciar')"); pg.wait_for_timeout(600)
    checar('aguarda' in pg.inner_text('#view') or 'aguardando internet' in pg.inner_text('#view'), 'sem internet: registro guardado no celular com aviso')
    checar(next(x for x in TAR if x['descricao'] == 'Lavagem final')['situacao'] == 'pendente', 'nada enviado ao servidor enquanto offline')
    pg.reload(); esperar(pg,'#view h1',erros); pg.wait_for_timeout(500)
    checar('aguarda' in pg.inner_text('#view'), 'fila continua guardada depois de recarregar a página')
    OFFLINE['rpc'] = False
    pg.evaluate("window.dispatchEvent(new Event('online'))"); pg.wait_for_timeout(1200)
    checar(next(x for x in TAR if x['descricao'] == 'Lavagem final')['situacao'] == 'em_andamento', 'internet voltou: registro enviado sozinho')
    checar('aguarda' not in pg.inner_text('#view'), 'aviso de fila some depois do envio')
    checar(not erros, 'lavador: nenhum erro de JavaScript ' + (str(erros[:3]) if erros else ''))
    ctx.close()

    print('== Admin vê o resultado ==')
    ctx, pg, erros = nova_pagina()
    login(pg, 'gustavo', S['adm']); esperar(pg,'#nav a',erros); pg.wait_for_timeout(400)
    pg.evaluate("openOS(1001)"); pg.wait_for_selector('#mdlBox h2'); pg.wait_for_timeout(300)
    txt = pg.inner_text('#mdlBox')
    checar('João Lima' in txt and 'Em andamento' in txt and '📷 1 foto' in txt, 'admin vê quem pegou, quem fez e a foto')
    pg.click("#mdlBox a:has-text('1 foto')"); pg.wait_for_selector('#dlgBox img')
    checar(True, 'fotos abrem por link temporário')
    pg.evaluate("closeDlg();relT='func';relP='tudo';closeModal();nav('rel')"); pg.wait_for_timeout(200)
    checar('Rafael Souza' in pg.inner_text('#view') and 'Pintura da porta' in pg.inner_text('#view'), 'relatório lista o serviço por funcionário')
    pg.screenshot(path=f'{OUT}/6-admin-relatorio.png')
    checar(not erros, 'admin (final): nenhum erro de JavaScript ' + (str(erros[:3]) if erros else ''))
    ctx.close()
    nav.close()

print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas')
for f in FALHAS: print(' - ', f)
sys.exit(1 if FALHAS else 0)
