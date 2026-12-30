"""Teste do "Permanecer conectado" com um Supabase FALSO que emite, renova, revoga e derruba sessões.
Fecha e reabre o navegador de verdade (perfil em disco). NAVEGADOR=chromium (padrão) ou webkit (motor do Safari).
Argumento opcional: 1 (login, renovação, revogação e sair) ou 2 (servidor fora do ar); sem ele, roda tudo."""
import base64, functools, http.server, json, os, re, secrets, shutil, socketserver, sys, tempfile, threading, time, urllib.parse
from playwright.sync_api import sync_playwright

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'site')
SB = 'https://zztdgqxoafxkegabtdgx.supabase.co'; MOTOR = os.environ.get('NAVEGADOR', 'chromium')
PARTE = sys.argv[1] if len(sys.argv) > 1 else ''
SENHA = 'Aa1#' + secrets.token_urlsafe(12)
U = {'adm': dict(id='00000000-0000-4000-8000-000000000001', usuario='gustavo', nome='Gustavo Ferreira', papel='admin', ativo=True),
     'pat': dict(id='00000000-0000-4000-8000-000000000002', usuario='rafael', nome='Rafael Souza', papel='patio', ativo=True)}
POR_ID = {u['id']: u for u in U.values()}
SES, QUEDA, CHAMADAS = {}, {}, []   # SES: sid -> {uid, r}; QUEDA: modo de falha por contexto
OS_DOC = {'OS': [{'id': 1001, 'cliente': 'Cliente Secreto', 'tel': '', 'veiculo': 'Onix 2020', 'placa': 'TBS6B30', 'cor': 'Prata', 'origem': 'Particular', 'sinistro': '', 'etapa': 5, 'entrada': '2026-12-01T03:00:00.000Z',
                  'previsao': None, 'desdeEtapa': '2026-12-06T03:00:00.000Z', 'sol': [], 'pecas': [], 'obs': '', 'hist': [], 'tempos': []}]}
VALIDADE = [3600]

def emitir(sid):
    b = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip('=')
    s = SES[sid]; s['r'] = 'renova-' + secrets.token_hex(8); s['n'] = s.get('n', 0) + 1; ex = int(time.time()) + VALIDADE[0]
    tok = b({'alg': 'HS256', 'typ': 'JWT'}) + '.' + b({'sub': s['uid'], 'sid': sid, 'exp': ex, 'n': s['n'], 'role': 'authenticated', 'aud': 'authenticated'}) + '.YXNzaW5hdHVyYQ'
    return {'access_token': tok, 'refresh_token': s['r'], 'expires_in': VALIDADE[0], 'expires_at': ex, 'token_type': 'bearer', 'user': {'id': s['uid'], 'aud': 'authenticated'}}
def ler_token(h):
    try: return json.loads(base64.urlsafe_b64decode(h.replace('Bearer ', '').split('.')[1] + '=='))
    except Exception: return None

def servidor(nome):
    def tratar(route):
        req = route.request; url = urllib.parse.urlparse(req.url); path = url.path
        H = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*'}
        def resp(st, body, tipo='application/json'): route.fulfill(status=st, headers={**H, 'Content-Type': tipo}, body=body if isinstance(body, str) else json.dumps(body))
        if req.method == 'OPTIONS': return resp(200, {})
        CHAMADAS.append((nome, req.method, path, url.query)); q = QUEDA.get(nome)
        if q == 'rede': return route.abort('connectionrefused')
        if q == 'html': return resp(403, '<html>Entre na rede Wi-Fi</html>', 'text/html')
        if q == '429': return resp(429, {'code': 'over_request_rate_limit', 'message': 'Request rate limit reached'})
        if q: return resp(int(q), {'message': 'Project is paused' if q == '540' else 'indisponivel'})
        try: corpo = json.loads(req.post_data or '{}')
        except Exception: corpo = {}
        t = ler_token(req.headers.get('authorization', '')); s = SES.get(t['sid']) if t else None; u = POR_ID.get(t['sub']) if t and t['exp'] > time.time() else None
        if path == '/functions/v1/admin':
            if corpo.get('acao') == 'estado': return resp(200, {'configurado': True})
            x = next((x for x in U.values() if x['usuario'] == corpo.get('usuario')), None)
            if not x or corpo.get('senha') != SENHA: return resp(400, {'erro': 'Usuário ou senha incorretos.'})
            sid = secrets.token_hex(6); SES[sid] = {'uid': x['id']}; e = emitir(sid); return resp(200, {'access_token': e['access_token'], 'refresh_token': e['refresh_token'], 'deve_trocar_senha': False})
        if path == '/auth/v1/token':
            sid = next((k for k, v in SES.items() if v['r'] == corpo.get('refresh_token')), None)
            if not sid: return resp(400, {'code': 'refresh_token_not_found', 'message': 'Invalid Refresh Token: Refresh Token Not Found'})
            if not POR_ID[SES[sid]['uid']]['ativo']: return resp(400, {'code': 'user_banned', 'message': 'User is banned'})
            return resp(200, emitir(sid))
        if path == '/auth/v1/user':
            if not u: return resp(401, {'code': 'bad_jwt', 'message': 'invalid JWT'})
            if not s: return resp(403, {'code': 'session_not_found', 'message': 'Session from session_id claim in JWT does not exist'})
            return resp(200, {'id': u['id'], 'aud': 'authenticated', 'role': 'authenticated', 'app_metadata': {}, 'user_metadata': {}, 'created_at': '2026-12-01T00:00:00Z'})
        if path == '/auth/v1/logout':
            if t: SES.pop(t['sid'], None)
            return route.fulfill(status=204, headers=H, body='')
        if path.startswith('/rest/v1/'):
            if not u: return resp(401, {'code': 'PGRST303', 'message': 'JWT expired'})
            n = path.split('/')[-1]; pub = {**u, 'deve_trocar_senha': False, 'senha_provisoria_ate': None, 'ultimo_acesso': None, 'criado_em': '2026-12-01T00:00:00Z', 'funcoes': []}
            if n == 'meu_estado': return resp(200, pub)
            if '/rpc/' in path: return resp(200, [] if n == 'equipe' else None)
            adm = u['papel'] == 'admin' and u['ativo']
            linhas = {'sistema_doc': [{'chave': 'operacional', 'valor': OS_DOC, 'versao': 3}, {'chave': 'restrito', 'valor': {}, 'versao': 3}] if adm else [], 'usuarios': [pub]}.get(n, [])
            if 'chave' in urllib.parse.parse_qs(url.query): linhas = linhas[:1]
            return resp(200, (linhas[0] if linhas else None) if 'vnd.pgrst.object' in (req.headers.get('accept') or '') else linhas)
        if '/realtime/' in path: return route.abort()
        return resp(404, {'erro': path})
    return tratar

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.daemon_threads = True; socketserver.ThreadingTCPServer.request_queue_size = 128
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=SITE)); BASE = f'http://127.0.0.1:{srv.server_address[1]}/sistema/'
threading.Thread(target=srv.serve_forever, daemon=True).start()

OKS, FALHAS, ERROS = [], [], []
def checar(c, nome): (OKS if c else FALHAS).append(nome); print(('  OK  ' if c else '  FALHOU ') + nome, flush=True)
# anota se o campo de senha apareceu em algum instante desta abertura
VIGIA = "window.__login=0;new MutationObserver(function(){if(document.getElementById('lg_s'))window.__login++}).observe(document,{childList:true,subtree:true})"
RAIZ = tempfile.mkdtemp(prefix='sessao-')
CHAVES = "Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter(function(k){return k.indexOf('impacto-e-cia-sessao')===0})"
TUDO = "JSON.stringify([Object.assign({},localStorage),Object.assign({},sessionStorage),document.cookie])"

with sync_playwright() as pw:
    def abrir(nome, w=1280, h=850):
        c = getattr(pw, MOTOR).launch_persistent_context(os.path.join(RAIZ, nome), headless=True, viewport={'width': w, 'height': h}, locale='pt-BR', timezone_id='America/Sao_Paulo')
        c.route(SB + '/**', servidor(nome)); c.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), lambda r: r.abort()); c.add_init_script(VIGIA); return c
    def pagina(c):
        p = c.new_page(); p.on('pageerror', lambda e: ERROS.append(str(e))); p.goto(BASE); return p
    def entrar(p, permanecer, usuario='gustavo', senha=None):
        p.wait_for_selector('#lg_u'); p.fill('#lg_u', usuario); p.fill('#lg_s', senha or SENHA); p.set_checked('#lg_p', permanecer); p.click('#lg_b')
    painel = lambda p, t=15000: p.wait_for_selector('#nav a, #nav button', state='attached', timeout=t)  # no celular o menu fica recolhido
    def painel_ok(p, t=15000):
        try: painel(p, t); p.wait_for_selector('#login:not(.on)', state='attached', timeout=t); return True
        except Exception: print('     tela:', p.inner_text('body')[:200].replace('\n', ' ')); return False
    sessao = lambda p: json.loads(p.evaluate("localStorage.getItem('impacto-e-cia-sessao')") or 'null')

    if PARTE != '2':
        print(f'== Tela de login ({MOTOR}) ==')
        c = abrir('a'); p = pagina(c); p.wait_for_selector('#lg_p')
        pos = p.evaluate("['lg_s','lg_p','lg_b'].map(function(i){return document.getElementById(i).getBoundingClientRect().top})")
        checar(pos[0] < pos[1] < pos[2], 'caixa fica abaixo da senha e acima do botão Entrar')
        checar(not p.is_checked('#lg_p'), 'na primeira vez vem desmarcada')
        p.click('text=Permanecer conectado'); checar(p.is_checked('#lg_p') and p.evaluate("document.querySelector('.perm').offsetHeight") >= 44, 'texto também marca; área de toque de 44 px ou mais')
        entrar(p, True, senha='senha errada'); p.wait_for_selector('#login .al.bad')
        checar(p.is_checked('#lg_p') and p.evaluate(CHAVES) == [], 'senha errada: escolha mantida e nenhuma sessão criada')

        print('== Marcada: continua conectado ==')
        entrar(p, True); checar(painel_ok(p), 'entra no painel'); s1 = sessao(p)
        checar(bool(s1) and p.evaluate("Object.keys(sessionStorage).filter(function(k){return k.indexOf('impacto-e-cia-sessao')===0}).length") == 0, 'sessão guardada de forma persistente')
        checar(SENHA not in p.evaluate(TUDO), 'a senha não fica guardada no navegador')
        c.close(); c = abrir('a'); p = pagina(c)
        checar(painel_ok(p), 'depois de fechar e abrir o navegador, abre direto no painel'); checar(p.evaluate('window.__login') == 0, 'a tela de login não aparece nem por um instante')
        p2 = pagina(c); checar(painel_ok(p2), 'aba nova também abre conectada')

        print('== Renovação ==')
        velho = s1['refresh_token']
        p2.close(); p.evaluate("var k='impacto-e-cia-sessao',s=JSON.parse(localStorage.getItem(k));s.expires_at=Math.floor(Date.now()/1000)-100;localStorage.setItem(k,JSON.stringify(s))"); c.close()
        c = abrir('a'); p = pagina(c); ok = painel_ok(p); s2 = sessao(p)
        checar(ok and s2['refresh_token'] != velho and s2['expires_at'] > time.time(), 'token vencido é renovado sozinho e trocado por um novo'); checar(p.evaluate('window.__login') == 0, 'renovação não mostra a tela de login')

        print('== Conta desativada e sessão revogada ==')
        U['adm']['ativo'] = False; p.evaluate("conferirAcesso()"); p.wait_for_selector('#lg_u')
        checar('não tem acesso' in p.inner_text('#login') and p.evaluate(CHAVES) == [], 'conta desativada durante o uso: sai e perde a sessão')
        checar('Cliente Secreto' not in p.content() and p.evaluate('OS.length') == 0, 'nenhum dado continua na tela nem na memória')
        U['adm']['ativo'] = True; entrar(p, True); painel_ok(p); SES.clear(); p.evaluate("conferirAcesso()"); p.wait_for_selector('#lg_u')
        checar('encerrada' in p.inner_text('#login') or 'terminou' in p.inner_text('#login'), 'sessão revogada durante o uso: volta ao login com aviso')
        entrar(p, True); painel_ok(p); c.close(); SES.clear(); c = abrir('a'); p = pagina(c); p.wait_for_selector('#lg_u')
        checar(p.evaluate(CHAVES) == [], 'sessão revogada com o sistema fechado: pede login ao abrir')
        entrar(p, True); painel_ok(p); p.evaluate("var k='impacto-e-cia-sessao',s=JSON.parse(localStorage.getItem(k));s.expires_at=1;localStorage.setItem(k,JSON.stringify(s))"); c.close(); SES.clear()
        c = abrir('a'); p = pagina(c); p.wait_for_selector('#lg_u'); checar(p.evaluate(CHAVES) == [], 'token vencido e sessão revogada: pede login')

        print('== Sair ==')
        entrar(p, True); painel_ok(p); p2 = pagina(c); painel_ok(p2); CHAMADAS.clear(); p.evaluate('sair()'); p.wait_for_selector('#lg_u')
        checar(p.evaluate(CHAVES) == [] and any(x[2] == '/auth/v1/logout' and 'scope=local' in x[3] for x in CHAMADAS) and not SES, 'Sair encerra no servidor e apaga os dados deste aparelho')
        try: p2.wait_for_selector('#lg_u', timeout=8000); ok = True
        except Exception: ok = False
        checar(ok, 'a outra aba aberta também sai'); p2.close()
        checar(p.is_checked('#lg_p'), 'a escolha da caixa é lembrada')
        entrar(p, True); painel_ok(p); QUEDA['a'] = 'rede'; p.evaluate('sair()'); p.wait_for_selector('#lg_u', timeout=15000); checar(p.evaluate(CHAVES) == [], 'Sair sem internet também apaga a sessão do aparelho'); QUEDA.clear()

        print('== Desmarcada: sessão não persistente ==')
        entrar(p, False); painel_ok(p)
        checar(p.evaluate("Object.keys(localStorage).filter(function(k){return k.indexOf('impacto-e-cia-sessao')===0}).length") == 0 and SENHA not in p.evaluate(TUDO), 'nada da sessão nem a senha no armazenamento permanente')
        p.reload(); checar(painel_ok(p) and p.evaluate('window.__login') == 0, 'recarregar a página não desconecta')
        p2 = pagina(c); p2.wait_for_selector('#lg_u'); entrar(p2, True, 'rafael'); checar(painel_ok(p2) and 'Financeiro' not in p2.inner_text('#nav'), 'outra aba pede login; pátio entra sem ver o Financeiro')
        p.evaluate('sair()'); p.wait_for_function("document.getElementById('lg_u')||window.USUARIO&&USUARIO.usuario==='rafael'"); p2.wait_for_timeout(700)
        checar(p2.evaluate("!!USUARIO&&USUARIO.usuario") == 'rafael' and bool(sessao(p2)), 'sair na aba temporária não derruba quem está conectado na outra')
        p2.evaluate('sair()'); p2.wait_for_selector('#lg_u'); entrar(p2, False); painel_ok(p2); c.close(); c = abrir('a'); p = pagina(c); p.wait_for_selector('#lg_u')
        checar(p.evaluate(CHAVES) == [], 'depois de fechar o navegador, pede login'); c.close()

    if PARTE != '1':
        print('== Servidor fora do ar: a sessão válida não é apagada ==')
        modos = ['rede', '503', '540', '429', 'html']; pgs = {}
        for m in modos:
            c = abrir(m, 390, 844); p = pagina(c); entrar(p, True); painel_ok(p)
            p.evaluate("var k='impacto-e-cia-sessao',s=JSON.parse(localStorage.getItem(k));s.expires_at=Math.floor(Date.now()/1000)-100;localStorage.setItem(k,JSON.stringify(s))"); c.close(); QUEDA[m] = m
        for m in modos: pgs[m] = (c := abrir(m, 390, 844)), pagina(c)
        for m in modos:
            p = pgs[m][1]
            try: p.wait_for_selector('#indisp', timeout=50000); ok = True
            except Exception: ok = False
            checar(ok and bool(sessao(p)) and p.evaluate('window.__login') == 0, f'falha "{m}" com token vencido: mantém a sessão e não pede senha')
        QUEDA.clear()
        for m in modos: pgs[m][1].evaluate('sondar()')
        for m in modos: checar(painel_ok(pgs[m][1], 20000), f'falha "{m}": abre sozinho quando o servidor volta')
        p = pgs['rede'][1]; QUEDA['rede'] = '503'; p.evaluate('conferirAcesso()'); p.wait_for_timeout(1500)
        checar(bool(p.evaluate('!!USUARIO')) and bool(sessao(p)), 'queda durante o uso não desconecta'); checar(p.evaluate('document.documentElement.scrollWidth-innerWidth') <= 0, 'sem rolagem lateral no tamanho do iPhone')
        for m in modos: pgs[m][0].close()
    checar(not ERROS, 'nenhum erro de JavaScript' + (': ' + ERROS[0][:200] if ERROS else ''))
shutil.rmtree(RAIZ, ignore_errors=True)
print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas'); [print(' -', f) for f in FALHAS]
sys.exit(1 if FALHAS else 0)
