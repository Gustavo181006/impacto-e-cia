"""Telas DE VERDADE (2.0 e a versão antiga publicada) contra o Supabase isolado. Roda depois de teste_banco.py.
Precisa de HML_URL, HML_CHAVE, HML_DB, HML_SENHAS e do Playwright. Dados: o cenário fictício da demonstração."""
import base64, functools, http.server, json, os, re, socketserver, subprocess, sys, threading, time
from playwright.sync_api import sync_playwright
RAIZ = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); SITE = os.path.join(RAIZ, 'site')
URL, CHAVE, DB = (os.environ[k] for k in ('HML_URL', 'HML_CHAVE', 'HML_DB'))
PROD = re.search(r'https://([a-z0-9]+)\.supabase\.co', open(os.path.join(SITE, 'config.js'), encoding='utf-8').read()).group(1)
if PROD in URL or PROD in DB: sys.exit('PARADO: este endereço é o da PRODUÇÃO.')
SENHAS = json.load(open(os.environ['HML_SENHAS'])); FASE1 = os.environ.get('HML_FASE1') == '1'
ANTIGA = subprocess.run(['git', '-C', RAIZ, 'show', 'b0470838f13ff2cae461b2f4d361375b1a3d2e78:site/sistema/index.html'], capture_output=True, text=True, encoding='utf-8', check=True).stdout
FALHAS, OKS, FORA, ERROS = [], [], [], []
def checar(c, nome, det=''):
    (OKS if c else FALHAS).append(nome); print(('  OK  ' if c else '  FALHOU ') + nome + ('' if c or det == '' else f' → {str(det)[:600]}'), flush=True)
def sql(q):
    r = subprocess.run(['psql', DB, '-v', 'ON_ERROR_STOP=1', '-qAt'], input=q, capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr[-500:])
    return r.stdout.strip()
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):  # servida de verdade: página injetada pelo teste seria "externa" para o Chrome e não alcançaria o banco local
        if self.path.split('?')[0].split('#')[0] != '/sistema/antiga.html': return super().do_GET()
        b = ANTIGA.encode(); self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
class T(socketserver.ThreadingTCPServer): daemon_threads = True; request_queue_size = 128
srv = T(('127.0.0.1', 0), functools.partial(Q, directory=SITE)); threading.Thread(target=srv.serve_forever, daemon=True).start()
LOCAL = f'http://127.0.0.1:{srv.server_address[1]}'
CONFIG = f"window.CONFIG={{url:{json.dumps(URL)},chave:{json.dumps(CHAVE)},dominio:'impacto-e-cia.example.com'}};"

with sync_playwright() as pw:
    nav = pw.chromium.launch(args=['--no-sandbox'])
    def contexto(w=1366, h=768):
        c = nav.new_context(viewport={'width': w, 'height': h}, locale='pt-BR', timezone_id='America/Sao_Paulo')
        def rota(r):
            u = r.request.url
            if u == LOCAL + '/config.js': return r.fulfill(body=CONFIG, content_type='text/javascript')
            if u.startswith((LOCAL, URL)): return r.continue_()
            if not re.match(r'https://fonts\.(googleapis|gstatic)\.com/', u): FORA.append(u)
            return r.abort()
        c.route('**/*', rota); return c
    def pagina(c, nome):
        p = c.new_page(); p.on('pageerror', lambda e: ERROS.append(f'{nome}: {e}')); p.on('dialog', lambda d: d.accept()); return p
    def entrar(p, u, sel='#nav a', url='/sistema/', fixa=True):
        p.goto(LOCAL + url); p.wait_for_selector('#lg_u'); p.fill('#lg_u', u); p.fill('#lg_s', SENHAS[u]); p.set_checked('#lg_p', fixa); p.click('#lg_b'); p.wait_for_selector(sel, timeout=20000); p.wait_for_timeout(500)
    def J(p, js): return json.loads(p.evaluate('JSON.stringify(' + js + ')'))
    def ate(p, js, seg=10):
        ini = time.time()
        while time.time() - ini < seg:
            if p.evaluate('!!(' + js + ')'): return round(time.time() - ini, 1)
            p.wait_for_timeout(150)
        return None

    print('== 1. Dados no formato antigo abertos na 2.0 ==')
    c0 = nav.new_context(); p0 = c0.new_page(); p0.goto(LOCAL + '/demo/'); p0.goto(LOCAL + '/demo/sistema/'); p0.wait_for_selector('#lg_u')
    docs = json.loads(p0.evaluate("JSON.stringify(DEMO.banco().docs)")); c0.close()
    op, rs = docs['operacional'], docs['restrito']; V2, V2R = op.pop('V2'), rs.pop('V2R', {})
    for a in V2.get('ativ', []): a.pop('tarefa', None)
    novos = {}
    for o in op['OS']:
        novos[o['id']] = [{k: p[k] for k in ('situ', 'forn', 'prev', 'resp', 'obs', 'pid', 'hist') if k in p} for p in o.get('pecas', [])]
        for k in ('etapaX', 'bloq', 'preImpl', 'log'): o.pop(k, None)
        o['pecas'] = [{k: p[k] for k in ('cod', 'nome', 'qtd', 'origem', 'orc', 'chegou', 'chegouEm') if k in p} for p in o.get('pecas', [])]
    sql("delete from public.os_tarefas;" + ''.join(f"update public.sistema_doc set valor = $dado${json.dumps(d)}$dado$::jsonb, versao = 100 where chave = '{k}';" for k, d in (('operacional', op), ('restrito', rs))))
    cobrado = round(sum(x.get('cobrado', 0) for x in rs['osFin'].values()), 2)
    ca = contexto(); adm = pagina(ca, 'admin 2.0'); entrar(adm, 'chefe.ficticio')
    tot = J(adm, "{os:OS.length,cob:OS.reduce(function(s,o){return s+o.cobrado},0),fin:FIN.length,est:ESTOQUE.length,func:FUNC.length,rec:RECIBOS.length}")
    checar(tot['os'] == len(op['OS']) and round(tot['cob'], 2) == cobrado and tot['fin'] == len(rs['FIN']) and tot['est'] == len(op['ESTOQUE']) and tot['func'] == len(rs['FUNC']) and tot['rec'] == len(rs['RECIBOS']), 'OS, valores, financeiro, estoque, equipe e recibos com os mesmos totais', tot)
    pags = J(adm, "menu().map(function(m){return m[0]})")
    for g in pags: adm.evaluate(f"(function(){{page={json.dumps(g)};render()}})()")
    checar(not ERROS, f'as {len(pags)} telas do administrador abrem com dados antigos, sem erro', ERROS[:4])
    adm.wait_for_timeout(800); checar(sql("select max(versao) from public.sistema_doc") == '100', 'só abrir e navegar não grava nada')
    adm.evaluate(f"(function(){{Object.assign(V2,{json.dumps(V2)});Object.assign(V2R,{json.dumps(V2R)});var n={json.dumps(novos)};OS.forEach(function(o){{(n[o.id]||[]).forEach(function(x,i){{Object.assign(o.pecas[i],x)}})}});var r=reviver({{V2:V2}});V2=r.V2;persistir();return garantirSalvo()}})()")
    checar(int(sql("select jsonb_array_length(valor->'V2'->'ativ') from public.sistema_doc where chave='operacional'")) == len(V2['ativ']), 'a 2.0 grava as atividades no banco real')
    ERROS.clear()
    for g in J(adm, "menu().map(function(m){return m[0]})"): adm.evaluate(f"(function(){{page={json.dumps(g)};render()}})()")
    checar(not ERROS, 'todas as telas abrem com os dados da 2.0, sem erro', ERROS[:4])

    print('== 2. Celular do pátio, tempo real e fila offline ==')
    os_ = J(adm, "OS.find(function(o){return et(o)>=2&&et(o)<=8&&!(o.bloq&&(o.bloq.total||(o.bloq.tarefas||[]).length))}).id")
    adm.evaluate(f"(function(){{V2.pend=V2.pend.filter(function(p){{return p.os!=={os_}}});persistir();return garantirSalvo()}})()")
    ids = adm.evaluate(f"""(function(){{var u=TAR.equipe.find(function(x){{return /Lanterneiro/.test(x.nome)}});var f=u.funcoes[0];
      return ['Conflito','Sem conflito','Foto'].reduce(function(a,d){{return a.then(function(l){{return rpc('criar_tarefa',{{p_os:{os_},p_descricao:d,p_funcao:f,p_responsavel:u.id}}).then(function(i){{return l.concat(i)}})}})}},Promise.resolve([]))}})()""")
    cp = contexto(390, 800); pat = pagina(cp, 'pátio'); entrar(pat, 'lanterneiro.ficticio', '#view h1')
    checar(len(J(pat, "TAR.lista.filter(function(t){return %s.indexOf(t.id)>=0})" % json.dumps(ids))) == 3 and pat.evaluate("typeof FIN==='undefined'||!FIN.length"), 'pátio vê as tarefas e nenhum dado financeiro')
    pat.evaluate(f"acaoTarefa('iniciar',{ids[0]})")
    t = ate(adm, f"(TAR.lista.find(function(x){{return x.id==={ids[0]}}})||{{}}).situacao==='em_andamento'", 12); checar(t is not None, f'escritório vê o início pelo celular em tempo real, sem recarregar ({t} s)')
    pat.evaluate(f"acaoTarefa('iniciar',{ids[1]})")
    cp.set_offline(True); pat.evaluate(f"acaoTarefa('concluir',{ids[0]}).then(function(){{return acaoTarefa('concluir',{ids[1]})}})")
    checar(pat.evaluate('FILA.length') == 2, 'sem internet: dois registros ficam guardados no celular')
    pat.wait_for_timeout(1200); r = adm.evaluate(f"rpc('registrar_tarefa_escritorio',{{p_tarefa:{ids[0]},p_acao:'parcial',p_progresso:60}}).then(function(){{return 'ok'}},function(e){{return e.message}})"); checar(r == 'ok', 'escritório registra conclusão parcial enquanto o celular está sem internet', r)
    pat.evaluate("window.__av=[];(function(){var t=toast;toast=function(m,e){__av.push(m);return t(m,e)}})()")
    cp.set_offline(False); pat.evaluate('processarFila()'); t = ate(pat, '!FILA.length', 15); checar(t is not None, f'internet volta: a fila é esvaziada ({t} s)')
    sit = dict(l.split('|') for l in sql(f"select descricao, situacao || ' ' || coalesce(progresso::text, '-') from public.os_tarefas where id in ({ids[0]},{ids[1]})").splitlines())
    checar(sit['Conflito'] == 'em_andamento 60' and sit['Sem conflito'].startswith('concluida'), 'o registro antigo não sobrescreve o escritório; o outro é gravado', sit)
    checar(any('escritório atualizou' in m for m in J(pat, '__av')), 'o celular avisa o funcionário', J(pat, '__av'))

    print('== 3. Fotos ==')
    PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    ENVIA = "(function(c){return sb.storage.from('fotos-os').upload(c,new Blob([Uint8Array.from(atob('%s'),function(x){return x.charCodeAt(0)})],{type:'image/png'}),{contentType:'image/png'}).then(function(r){return r.error?'erro: '+r.error.message:'ok'})})" % PNG
    cam = f'{os_}/{ids[2]}/teste.png'; r = pat.evaluate(f"{ENVIA}('{cam}')"); checar(r == 'ok', 'responsável envia foto da própria tarefa', r)
    checar(pat.evaluate(f"{ENVIA}('{os_}/{ids[1]}/x.png')") != 'ok' and pat.evaluate(f"{ENVIA}('999/1/x.png')") != 'ok', 'não envia para tarefa concluída nem para outra OS')
    r = pat.evaluate(f"rpc('iniciar_tarefa',{{p_tarefa:{ids[2]}}}).then(function(){{return rpc('concluir_tarefa',{{p_tarefa:{ids[2]},p_fotos:['{cam}']}})}}).then(function(){{return 'ok'}},function(e){{return e.message}})"); checar(r == 'ok', 'conclusão com foto', r)
    checar(adm.evaluate(f"sb.storage.from('fotos-os').createSignedUrl('{cam}',60).then(function(r){{return r.error?r.error.message:fetch(r.data.signedUrl).then(function(x){{return x.status}})}})") == 200, 'escritório abre a foto por link temporário')

    print('== 3b. Financeiro ==')
    ANX = "(function(b){return sb.storage.from('%s').upload('%s',new Blob(['%%PDF-1.4 ficticio'],{type:'%s'}),{contentType:'%s'}).then(function(r){return r.error?'erro: '+r.error.message:'ok'})})()"
    anx = lambda p, cam='despesa/t1/boleto.pdf', tp='application/pdf', b='financeiro': p.evaluate((ANX % (b, cam, tp, tp)).replace('%%', '%'))
    adm.evaluate("(function(){dlgDespesa();$('ds_c').value='Boletos';$('ds_v').value='123,45';$('ds_d').value='Conta ficticia';salvarDespesa(0);return garantirSalvo()})()"); fid = J(adm, "FIN[FIN.length-1].id")
    adm.evaluate(f"(function(){{dlgDespesa({fid});var t=new DataTransfer();t.items.add(new File(['%PDF-1.4 x'],'antes.pdf',{{type:'application/pdf'}}));$('ds_a').files=t.files;salvarDespesa({fid})}})()"); adm.wait_for_timeout(1500)
    checar('ainda não foram ativados' in adm.inner_text('#toast') and not J(adm, f"FIN.find(function(f){{return f.id==={fid}}}).anexos||null"), 'sem a migração: a despesa é salva e o aviso é claro', adm.inner_text('#toast'))
    MIG = os.path.join(RAIZ, 'supabase', 'pendentes', '20261230090000_anexos_financeiro'); mig = lambda x: sql(open(MIG + x, encoding='utf-8').read()); t0 = time.time(); mig('.sql'); print(f'      aplicada em {time.time() - t0:.2f} s')
    checar(anx(pat) != 'ok' and anx(adm, 'outra/x.pdf') != 'ok' and anx(adm, 'despesa/t1/x.html', 'text/html') != 'ok', 'pátio, pasta errada e tipo não permitido são recusados pelo banco')
    adm.evaluate(f"(function(){{dlgDespesa({fid});var t=new DataTransfer();t.items.add(new File(['%PDF-1.4 x'],'boleto março.pdf',{{type:'application/pdf'}}));$('ds_a').files=t.files;salvarDespesa({fid})}})()")
    AX = f"(FIN.find(function(f){{return f.id==={fid}}}).anexos||[])"; checar(ate(adm, AX + '.length===1') is not None, 'administrador anexa o boleto pela tela', adm.inner_text('#toast')); cam_f = J(adm, AX + '[0].p'); adm.evaluate('(persistir(),garantirSalvo())')
    abre = f"sb.storage.from('financeiro').createSignedUrl('{cam_f}',60).then(function(r){{return r.error?0:fetch(r.data.signedUrl).then(function(x){{return x.status}})}})"
    checar(adm.evaluate(abre) == 200 and pat.evaluate(abre) == 0, 'só o administrador abre o anexo')
    pat.evaluate(f"sb.storage.from('financeiro').remove(['{cam_f}'])"); checar(adm.evaluate(abre) == 200, 'pátio não remove o anexo')
    checar(anx(adm) == 'ok' and adm.evaluate("sb.storage.from('financeiro').remove(['despesa/t1/boleto.pdf']).then(function(r){return !r.error&&r.data.length===1})"), 'administrador remove um anexo')
    mig('_reverter.sql'); checar(adm.evaluate(abre) == 0 and sql("select count(*) from storage.objects where bucket_id='financeiro'") == '1', 'reversão tira o acesso e mantém os arquivos'); mig('.sql'); mig('.sql'); checar(adm.evaluate(abre) == 200, 'reaplicar (duas vezes) devolve o acesso')
    FI = "select md5((valor->'V2R'->'fin')::text)||jsonb_array_length(valor->'FIN') from public.sistema_doc where chave='restrito'"; antes = sql(FI); vf = pagina(ca, 'antiga e financeiro'); vf.goto(LOCAL + '/sistema/antiga.html'); vf.wait_for_selector('#nav a', timeout=20000); vf.wait_for_timeout(800)
    vf.evaluate(f"(function(){{getOS({os_}).obs='antiga com o financeiro novo';persistir();return garantirSalvo()}})()"); checar(sql(FI) == antes, 'página antiga ainda aberta salva sem apagar os valores novos'); vf.close(); adm.evaluate("carregar().then(render)"); adm.wait_for_timeout(500)

    print('== 4. Televisão ==')
    if FASE1:
        op_ = adm.evaluate("(function(){V2.cfg.modulos=Object.assign({},V2.cfg.modulos,{tv:false});render();return MENU.some(function(m){return m[0]==='tv'})&&V2N.paginaAtiva('tv')})()"); checar(not op_, 'página da televisão fica desligada')
        fonte = adm.evaluate("(function(){dlgUsuario();return $('us_papel').innerHTML})()"); checar('Pátio' in fonte and 'Painel' not in fonte, 'novo usuário: o papel da televisão não é oferecido', fonte); adm.evaluate('closeModal()')
    else:
        r = adm.evaluate("rpc('publicar_painel',{p_dados:projecaoPainel()}).then(function(){return 'ok'},function(e){return e.message})"); checar(r == 'ok', 'escritório publica o painel', r)
        ct = contexto(1920, 1080); tv = pagina(ct, 'televisão'); entrar(tv, 'tv2.ficticia', '#tv .tv-top'); tx = tv.inner_text('#tv')
        checar(len(tx) > 80 and 'Desenvolvido por Gustavo Ferreira' in tv.inner_text('body') and 'R$' not in tx, 'televisão entra com login próprio e mostra o painel, sem valores', tx[:200])
        checar(tv.evaluate(f"sb.storage.from('fotos-os').createSignedUrl('{cam}',60).then(function(r){{return !!r.error}})"), 'televisão não abre as fotos')
        checar(tv.evaluate("sb.from('sistema_doc').select('*').then(function(r){return (r.data||[]).length})") == 0, 'televisão não lê o documento do sistema')

    print('== 5. Página antiga real aberta durante a atualização ==')
    velha = pagina(ca, 'página antiga'); velha.on('console', lambda m: m.type in ('error', 'warning') and print('      [antiga]', m.text[:300])); velha.on('response', lambda r: r.status >= 400 and print('      [antiga] HTTP', r.status, r.url[-120:]))
    velha.goto(LOCAL + '/sistema/antiga.html')
    try: velha.wait_for_selector('#nav a', timeout=20000)
    except Exception:
        print('      endereço:', velha.url, '\n      tela:', velha.inner_text('body')[:500], '\n      erros:', ERROS[-5:], '\n      estado:', velha.evaluate("JSON.stringify({u:typeof USUARIO==='undefined'?'sem script':USUARIO&&USUARIO.papel,nav:document.querySelectorAll('#nav a').length,login:!!document.querySelector('#login.on'),chaves:Object.keys(localStorage)})")); raise
    velha.wait_for_timeout(800)
    checar(velha.evaluate("typeof V2==='undefined'"), 'a página antiga não conhece a 2.0')
    alvo = J(adm, "OS.find(function(o){return o.id!==%d&&o.pecas.length>=2&&et(o)<9}).id" % os_)
    adm.evaluate(f"(function(){{var o=getOS({alvo});o.pecas.forEach(function(p,i){{p.situ='pedida';p.chegou=false;p.chegouEm=null;p.forn='Forn '+i;p.pid='z'+i;p.obs='obs '+i}});persistir();return garantirSalvo()}})()")
    t = ate(velha, f"VERSAO==={adm.evaluate('VERSAO')}", 12); checar(t is not None, f'a aba antiga recebe a versão nova em tempo real, sozinha ({t} s)')
    antes = sql("select md5((valor->'V2')::text) from public.sistema_doc where chave='operacional'"); antesr = sql("select md5((valor->'V2R')::text) from public.sistema_doc where chave='restrito'")
    velha.evaluate(f"(function(){{var o=getOS({alvo});o.pecas[0].nome='RENOMEADA';o.obs='salvo pela antiga';marcarChegada({alvo},1,true);persistir();return garantirSalvo()}})()")
    checar(sql("select md5((valor->'V2')::text) from public.sistema_doc where chave='operacional'") == antes and sql("select md5((valor->'V2R')::text) from public.sistema_doc where chave='restrito'") == antesr, 'a aba antiga salva e V2/V2R ficam idênticos no banco')
    t = ate(adm, f"getOS({alvo}).obs==='salvo pela antiga'", 12); pc = J(adm, f"getOS({alvo}).pecas"); checar(t is not None and pc[0]['nome'] == 'RENOMEADA' and all(p['pid'] == f'z{i}' and p['forn'] == f'Forn {i}' for i, p in enumerate(pc)) and pc[1]['chegou'] and pc[0]['situ'] == 'pedida', f'a 2.0 recebe a mudança ({t} s) e a peça renomeada mantém os dados', pc[:2])
    velha.evaluate("clearInterval(tVersao);sb.removeAllChannels()"); adm.evaluate(f"(function(){{getOS({alvo}).cor='mais nova';persistir();return garantirSalvo()}})()")
    velha.evaluate(f"(function(){{getOS({alvo}).cor='velha demais';persistir();return garantirSalvo()}})()"); checar(sql(f"select o->>'cor' from public.sistema_doc, jsonb_array_elements(valor->'OS') o where chave='operacional' and o->>'id'='{alvo}'") == 'mais nova', 'aba antiga que ficou para trás não sobrescreve')
    if FASE1:
        print('== 6. Migração aplicada com páginas abertas e em uso ==')
        def arq(n):
            r = subprocess.run(['psql', DB, '-v', 'ON_ERROR_STOP=1', '-q', '-f', os.path.join(RAIZ, 'supabase', 'pendentes', 'fase1', n)], capture_output=True, text=True); checar(r.returncode == 0, n + ' com três páginas abertas', r.stderr[-300:]); time.sleep(2)
        velha.reload(); velha.wait_for_selector('#nav a', timeout=20000); velha.wait_for_timeout(800); arq('reverter.sql')
        cria = "(function(){var u=TAR.equipe.find(function(x){return /Lanterneiro/.test(x.nome)});return rpc('criar_tarefa',{p_os:%d,p_descricao:'%%s',p_funcao:u.funcoes[0],p_responsavel:u.id})})()" % os_
        n1 = adm.evaluate(cria % 'Durante'); pat.evaluate(f"acaoTarefa('iniciar',{n1})"); pat.wait_for_timeout(700); checar(sql(f'select situacao from public.os_tarefas where id = {n1}') == 'em_andamento', 'celular já aberto trabalha no banco sem a migração')
        arq('aplicar.sql'); pat.evaluate(f"acaoTarefa('concluir',{n1})"); pat.wait_for_timeout(700); checar(sql(f'select situacao from public.os_tarefas where id = {n1}') == 'concluida', 'o mesmo celular, sem recarregar, conclui depois da migração')
        velha.evaluate(f"(function(){{getOS({os_}).obs='antiga depois da migração';persistir();return garantirSalvo()}})()"); t = ate(adm, f"getOS({os_}).obs==='antiga depois da migração'", 12); checar(t is not None, f'aba antiga, sem recarregar, salva; a nova recebe ({t} s)')
        n2 = adm.evaluate(cria % 'Escritório depois'); adm.evaluate('atualizarTarefas()'); r = adm.evaluate(f"rpc('registrar_tarefa_escritorio',{{p_tarefa:{n2},p_acao:'concluir'}}).then(function(){{return 'ok'}},function(e){{return e.message}})"); checar(r == 'ok', 'escritório registra a tarefa do pátio logo depois', r)
        adm.evaluate("(function(){V2.cfg.modulos={};persistir();return garantirSalvo()})()"); a2 = pagina(ca, 'configuração inicial'); a2.goto(LOCAL + '/sistema/'); a2.wait_for_selector('#nav a', timeout=20000)
        for g in J(a2, "menu().map(function(m){return m[0]})"): a2.evaluate(f"(function(){{page={json.dumps(g)};render()}})()")
        checar(not ERROS, 'módulos desligados, como na estreia: todas as telas abrem', ERROS[:4])
    else:
        print('== 6. Primeira fase: 2.0 publicada só com a migração de proteção (sem as outras três) ==')
        for c in (ca, cp, ct): c.close()
        sql("update public.usuarios set papel = 'patio', ativo = false where papel = 'painel'")
        for f in ('20261221090000_painel_oficina', '20261223090000_registro_escritorio', '20261222090000_impedimentos_patio'):
            r = subprocess.run(['psql', DB, '-v', 'ON_ERROR_STOP=1', '-q', '--single-transaction', '-f', os.path.join(RAIZ, 'supabase', 'pendentes', f + '_reverter.sql')], capture_output=True, text=True)
            checar(r.returncode == 0, 'retira ' + f, r.stderr[-300:])
        # estado real da fase 1: as colunas novas nunca existiram
        sql("""drop table if exists public.os_tarefa_justificativas; alter table public.os_tarefas drop column executor_externo, drop column progresso, drop column registrada_por, drop column origem, drop column atualizada_em;
          alter table public.os_tarefa_eventos drop column executado_por, drop column executor_externo, drop column executado_em, drop column origem; notify pgrst, 'reload schema'"""); time.sleep(3)
        ca = contexto(); adm = pagina(ca, 'fase 1 admin'); entrar(adm, 'chefe.ficticio')
        for g in J(adm, "menu().map(function(m){return m[0]})"): adm.evaluate(f"(function(){{page={json.dumps(g)};render()}})()")
        checar(not ERROS, 'fase 1: todas as telas do escritório abrem', ERROS[:4])
        adm.evaluate(f"(function(){{V2.cfg.modulos={{}};moverEtapa({os_},7);persistir();return garantirSalvo()}})()")
        checar(sql(f"select o->>'etapa' from public.sistema_doc, jsonb_array_elements(valor->'OS') o where chave='operacional' and o->>'id'='{os_}'") == '7', 'fase 1: mudar a etapa grava no banco')
        ids = adm.evaluate(f"""(function(){{var u=TAR.equipe.find(function(x){{return /Lanterneiro/.test(x.nome)}});
          return ['F1 on','F1 off','F1 escritório'].reduce(function(a,d){{return a.then(function(l){{return rpc('criar_tarefa',{{p_os:{os_},p_descricao:d,p_funcao:u.funcoes[0],p_responsavel:u.id}}).then(function(i){{return l.concat(i)}})}})}},Promise.resolve([])).then(function(l){{return atualizarTarefas().then(function(){{return l}})}})}})()""")
        adm.evaluate(f"openOS({os_})"); adm.wait_for_timeout(500); checar('F1 on' in adm.inner_text('#mdlBox'), 'fase 1: ficha da OS mostra tarefas e histórico')
        cp = contexto(390, 800); pat = pagina(cp, 'fase 1 pátio'); entrar(pat, 'lanterneiro.ficticio', '#view h1')
        pat.evaluate(f"acaoTarefa('iniciar',{ids[0]}).then(function(){{return acaoTarefa('concluir',{ids[0]})}})")
        cp.set_offline(True); pat.evaluate(f"acaoTarefa('iniciar',{ids[1]})"); cp.set_offline(False); pat.evaluate('processarFila()'); ate(pat, '!FILA.length', 15); pat.wait_for_timeout(500)
        sit = dict(l.split('|') for l in sql(f"select descricao, situacao from public.os_tarefas where id in ({ids[0]},{ids[1]})").splitlines())
        checar(sit == {'F1 on': 'concluida', 'F1 off': 'em_andamento'}, 'fase 1: celular inicia, conclui e envia a fila offline', sit)
        adm.evaluate("window.__av=[];(function(){var t=toast;toast=function(m,e){__av.push(m);return t(m,e)}})()")
        r = adm.evaluate(f"Promise.resolve(registrarAtividade('t{ids[2]}','concluir',{{}}))"); av = J(adm, '__av')
        checar(r is False and any('precisa da atualização do banco' in x for x in av), 'fase 1: registrar tarefa do pátio pelo escritório avisa que depende do banco, sem fingir', av)
        velha = pagina(ca, 'fase 1 antiga'); velha.goto(LOCAL + '/sistema/antiga.html'); velha.wait_for_selector('#nav a', timeout=20000); velha.wait_for_timeout(800)
        antes = sql("select md5((valor->'V2')::text) from public.sistema_doc where chave='operacional'")
        velha.evaluate(f"(function(){{getOS({os_}).obs='antiga na fase 1';persistir();return garantirSalvo()}})()")
        checar(sql("select md5((valor->'V2')::text) from public.sistema_doc where chave='operacional'") == antes and sql(f"select o->>'obs' from public.sistema_doc, jsonb_array_elements(valor->'OS') o where chave='operacional' and o->>'id'='{os_}'") == 'antiga na fase 1', 'fase 1: aba antiga salva sem apagar a 2.0')
    print('== 7. Sessão ("Permanecer conectado") com a autenticação real ==')
    for c in list(nav.contexts): c.close()
    CH = 'chefe.ficticio'; LA = 'lanterneiro.ficticio'; GUARDADA = "JSON.parse(localStorage.getItem('impacto-e-cia-sessao')||'null')"
    ident = lambda u: sql(f"select id from public.usuarios where usuario = '{u}'"); nses = lambda u: int(sql(f"select count(*) from auth.sessions where user_id = '{ident(u)}'"))
    encerra = lambda u: sql(f"select public.encerrar_sessoes('{ident(u)}')"); vencer = "(function(){var k='impacto-e-cia-sessao',s=JSON.parse(localStorage.getItem(k));s.expires_at=1;localStorage.setItem(k,JSON.stringify(s))})()"
    def login_visivel(p):
        try: p.wait_for_selector('#lg_u', timeout=15000); return p.evaluate(GUARDADA) is None
        except Exception: print('      tela:', p.inner_text('body')[:200]); return False
    encerra(CH); c1 = contexto(); a = pagina(c1, 'sessão A'); entrar(a, CH); c2 = contexto(390, 844); b = pagina(c2, 'sessão B'); entrar(b, CH, '#view h1')
    r1 = a.evaluate(GUARDADA)['refresh_token']; a.evaluate(vencer); a.reload(); a.wait_for_selector('#nav a', timeout=20000); s2 = a.evaluate(GUARDADA)
    checar(s2['refresh_token'] != r1 and s2['expires_at'] > time.time(), 'token vencido: renovado sozinho, com token novo, sem pedir senha')
    checar(nses(CH) == 2, 'dois aparelhos, duas sessões', nses(CH)); a.evaluate('sair()'); checar(login_visivel(a) and nses(CH) == 1, 'Sair encerra a sessão deste aparelho no servidor', nses(CH))
    b.evaluate('conferirAcesso()'); b.wait_for_timeout(1500); checar(b.evaluate('!!USUARIO'), 'o outro aparelho continua conectado')
    encerra(CH); b.evaluate('conferirAcesso()'); checar(login_visivel(b), 'sessão revogada pelo servidor: o aparelho sai em seguida')
    entrar(b, CH, '#view h1'); b.evaluate(vencer); encerra(CH); b.reload(); checar(login_visivel(b), 'token vencido de sessão revogada: a renovação é recusada e pede login')
    entrar(b, LA, '#view h1'); sql(f"update public.usuarios set ativo = false where usuario = '{LA}'"); b.evaluate('conferirAcesso()'); checar(login_visivel(b) and 'não tem acesso' in b.inner_text('#login'), 'conta desativada: perde o acesso')
    sql(f"update public.usuarios set ativo = true where usuario = '{LA}'"); entrar(b, LA, '#view h1', fixa=False)
    checar(b.evaluate(GUARDADA) is None and b.evaluate("Object.keys(sessionStorage).some(function(k){return k.indexOf('impacto-e-cia-sessao-aba-')===0})"), 'desmarcada: a sessão fica só na aba')
    checar(not ERROS, 'sem erros de JavaScript em nenhuma tela', ERROS[:5]); checar(not FORA, 'nenhuma página procurou outro servidor', FORA[:3]); nav.close()
print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas')
for f in FALHAS: print(' - ', f)
sys.exit(1 if FALHAS else 0)
