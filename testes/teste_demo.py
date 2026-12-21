"""Teste da DEMONSTRAÇÃO (site/demo/): funcionamento e isolamento.
Serve a pasta site/ localmente; qualquer pedido que saia do computador é BLOQUEADO e anotado.
Confere: dados fictícios carregados, todas as telas abrem sem erro, criar/editar/filtrar funciona e fica salvo,
o pátio não recebe dados financeiros, nada vai para a internet (nem para o Supabase de produção) e as chaves que
a produção guarda no navegador ficam intactas.
Rode:  python3 demo/gerar_demo.py && python3 testes/teste_demo.py"""
import functools, http.server, json, os, re, socketserver, sys, tempfile, threading
from playwright.sync_api import sync_playwright

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'site')
OUT = tempfile.gettempdir()

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.daemon_threads = True; socketserver.ThreadingTCPServer.request_queue_size = 128  # a fila padrão (5) derruba arquivos com várias suítes juntas
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=SITE)); PORTA = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
LOCAL = f'http://127.0.0.1:{PORTA}'
BASE = LOCAL + '/demo/sistema/'

FALHAS, OKS, EXTERNOS = [], [], []
def checar(cond, nome):
    (OKS if cond else FALHAS).append(nome); print(('  OK  ' if cond else '  FALHOU ') + nome)

# o que já está no código da demonstração não pode ter nada de produção
for arq in ['demo/sistema/index.html', 'demo/demo-supabase.js', 'demo/demo-config.js', 'demo/index.html']:
    t = open(os.path.join(SITE, arq), encoding='utf-8').read()
    checar(not re.search(r'supabase\.co|sb_publishable_|sb_secret_|service_role|zztdgqxoafxkegabtdgx', t), f'{arq}: sem endereço nem chave de produção')
t = open(os.path.join(SITE, 'demo/sistema/index.html'), encoding='utf-8').read()
checar('../demo-supabase.js' in t and '../demo-config.js' in t and '../vendor/supabase.js' not in t and "'../config.js'" not in t, 'tela da demonstração carrega o banco simulado, não o Supabase')

with sync_playwright() as pw:
    nav = pw.chromium.launch(args=['--no-sandbox'])
    ctx = nav.new_context(viewport={'width': 1280, 'height': 900}, locale='pt-BR', timezone_id='America/Sao_Paulo')
    def rota(r):
        if r.request.url.startswith(LOCAL): return r.continue_()
        if not re.match(r'https://fonts\.(googleapis|gstatic)\.com/', r.request.url): EXTERNOS.append(r.request.url)
        return r.abort()
    ctx.route('**/*', rota)
    pg = ctx.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and erros.append('console: ' + m.text))
    pg.on('websocket', lambda w: EXTERNOS.append('websocket ' + w.url))

    # chaves que a PRODUÇÃO guarda no mesmo endereço (github.io): a demonstração não pode tocar nelas
    pg.goto(LOCAL + '/demo/'); pg.wait_for_url('**/demo/sistema/**')
    pg.evaluate("localStorage.setItem('impacto-e-cia-sessao','PRODUCAO-INTACTA');localStorage.setItem('ic-ultimo-usuario','gustavo');localStorage.setItem('ic-fila-x','[1]')")
    pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.wait_for_selector('.demo-dica')
    checar('demo.admin' in pg.inner_text('#login') and 'Desenvolvido por Gustavo Ferreira' in pg.inner_text('#login'), 'tela de entrada mostra os usuários de demonstração e o crédito')

    print('== Administrador ==')
    pg.fill('#lg_u', 'demo.admin'); pg.fill('#lg_s', 'qualquer'); pg.click('#lg_b'); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(500)
    checar('Administrador geral' in pg.inner_text('.side'), 'demo.admin entra como administrador geral')
    checar('Demonstração' in pg.inner_text('.top'), 'aviso "Demonstração · dados fictícios" no topo')
    D = json.loads(pg.evaluate("""JSON.stringify({os:OS.length,etapas:OS.map(function(o){return o.etapa}),atr:OS.filter(atrasado).length,noPrazo:OS.filter(function(o){return o.etapa<10&&!atrasado(o)}).length,
      cli:CLIENTES.length,func:FUNC.length,cargos:FUNC.map(function(f){return f.cargo}),est:ESTOQUE.length,baixo:ESTOQUE.filter(function(p){return p.qtd<p.min}).length,movs:MOVS.length,
      fin:FIN.length,pagar:FIN.filter(function(f){return f.t==='p'}).length,receber:FIN.filter(function(f){return f.t==='r'}).length,abertos:FIN.filter(function(f){return !f.pag}).length,
      rec:RECIBOS.length,aval:AVAL.length,tar:TAR.lista.length,equipe:TAR.equipe.length,recusado:OS.some(function(o){return /recusado/i.test(o.obs)}),
      seg:OS.filter(function(o){return o.origem!=='Particular'}).length,orcPend:OS.filter(function(o){return o.etapa===0}).length})"""))
    print('   dados:', {k: v for k, v in D.items() if k not in ('etapas', 'cargos')})
    checar(D['os'] == 20 and len(set(D['etapas'])) == 11, '20 veículos passando por todas as 11 etapas')
    checar(D['atr'] >= 3 and D['noPrazo'] >= 8, f"serviços atrasados ({D['atr']}) e no prazo ({D['noPrazo']})")
    checar(D['etapas'].count(10) == 4, 'histórico de 4 serviços concluídos e entregues')
    checar(D['orcPend'] == 3 and D['recusado'], 'orçamentos aguardando autorização e um recusado (anotado na OS)')
    # 2.0: a semente ganhou um parceiro (equipe 11) e o login demo.painel (logins 10)
    checar(D['cli'] >= 15 and D['func'] == 11 and len(set(D['cargos'])) >= 6, 'clientes e equipe com cargos diferentes')
    checar(D['est'] == 15 and D['baixo'] >= 3 and D['movs'] >= 10, 'estoque com itens abaixo do mínimo e movimentações')
    checar(D['pagar'] >= 10 and D['receber'] >= 8 and D['abertos'] >= 6, 'financeiro com contas a pagar, a receber e em aberto')
    checar(D['rec'] == 6 and D['aval'] == 6 and D['tar'] >= 50 and D['equipe'] == 10, 'recibos, avaliações, tarefas do pátio e logins')

    telas = pg.evaluate("menu().map(function(m){return m[0]})") + ['acesso', 'senha']
    vazias = []
    for p in telas:
        pg.evaluate(f"nav('{p}')"); pg.wait_for_timeout(250)
        if len(pg.inner_text('#view').strip()) < 40: vazias.append(p)
    checar(not vazias and not erros, f'as {len(telas)} telas do administrador abrem sem erro ({", ".join(telas)})' + (f' VAZIAS: {vazias}' if vazias else ''))
    rels = json.loads(pg.evaluate("JSON.stringify(RELS.map(function(r){relT=r[0];relP='tudo';return [r[1],relRows().R.length]}))")); pg.evaluate("relT='veic'")
    checar(all(n > 0 for _, n in rels), 'os 8 relatórios têm linhas: ' + ', '.join(f'{a} ({n})' for a, n in rels))
    pg.evaluate("nav('rel');relT='lucro';render()"); pg.wait_for_timeout(300); checar('R$' in pg.inner_text('#view'), 'relatório de faturamento e lucro mostra valores')
    pg.evaluate("nav('dashboard')"); pg.wait_for_timeout(300); pg.screenshot(path=f'{OUT}/demo-1-dashboard.png', full_page=True)

    # filtros
    pg.evaluate("nav('os')"); pg.wait_for_timeout(200)
    pg.select_option('#osf', 'atr'); pg.wait_for_timeout(200)
    checar(pg.locator('#osTable tbody tr.click').count() == D['atr'], 'filtro "Atrasados" mostra só os atrasados')
    pg.select_option('#osf', ''); pg.fill('#osq', 'DMO7S17'); pg.wait_for_timeout(200)
    checar(pg.locator('#osTable tbody tr.click').count() == 1, 'busca por placa encontra o veículo')
    pg.fill('#osq', '')
    pg.screenshot(path=f'{OUT}/demo-2-os.png', full_page=True)

    # criar, editar e salvar
    pg.click("button:has-text('+ Novo veículo')"); pg.fill('#nv_cli', 'Avaliador Teste'); pg.fill('#nv_vei', 'Fiat Mobi 2024'); pg.fill('#nv_pla', 'tst1a23'); pg.fill('#nv_val', '1234,56')
    pg.fill('#nv_sol', 'Pintura do para-choque'); pg.click("button:has-text('Salvar veículo')"); pg.wait_for_timeout(1500)
    novo = pg.evaluate("OS.find(function(o){return o.placa==='TST1A23'}).id")
    pg.evaluate(f"mudarEtapa({novo},1)"); pg.wait_for_timeout(1500)
    pg.reload(); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(600)
    salvo = pg.evaluate(f"(function(){{var o=getOS({novo});return o?[o.etapa,o.cobrado]:null}})()")
    checar(salvo and salvo[0] == 1 and abs(salvo[1] - 1234.56) < 0.01, f'novo veículo, valor e mudança de etapa continuam salvos depois de recarregar ({salvo})')
    checar(pg.evaluate("CLIENTES.some(function(c){return c.nome==='Avaliador Teste'})"), 'cliente novo cadastrado junto com o veículo')
    # recibo novo + PDF do dia
    pg.evaluate("nav('recibos')"); pg.wait_for_timeout(300)
    checar('Imprimir / salvar PDF (3)' in pg.inner_text('#view'), 'recibos de hoje prontos para imprimir em PDF (3)')
    pg.evaluate("window._p=window.print;window.print=function(){window._imp=document.querySelectorAll('#impRec .rec').length};imprimirDia()"); pg.wait_for_timeout(400)
    checar(pg.evaluate("window._imp") == 3, 'imprimir os recibos do dia monta os 3 recibos')
    pg.evaluate("window.dispatchEvent(new Event('afterprint'));window.print=window._p")

    # usuários: criar um funcionário do pátio (senha provisória sorteada na hora, nada fica no código)
    r = pg.evaluate("chamarServidor({acao:'criar_usuario',usuario:'avaliador.patio',nome:'Avaliador do Pátio',papel:'patio',funcoes:[3]})")
    checar(r.get('ok') and len(r.get('senha_provisoria', '')) == 12, 'administrador cria usuário com senha provisória')
    prov = r['senha_provisoria']
    checar(not erros, 'nenhum erro de JavaScript no administrador' + (f': {erros[:3]}' if erros else ''))

    print('== Pátio ==')
    pg.evaluate("sair()"); pg.wait_for_selector('#lg_u')
    pg.fill('#lg_u', 'demo.patio'); pg.fill('#lg_s', 'x'); pg.click('#lg_b'); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(600)
    menu = pg.inner_text('#nav'); corpo = pg.inner_text('body')
    checar('Financeiro' not in menu and 'Recibos' not in menu and 'R$' not in corpo, 'pátio não vê Financeiro, Recibos nem valores')
    vaz = pg.evaluate("sb.from('sistema_doc').select('chave,valor').then(function(r){return JSON.stringify(r.data)})")
    checar(vaz == '[]', 'pátio chamando o banco direto não recebe os documentos do sistema')
    neg = pg.evaluate("sb.rpc('salvar_sistema',{p_versao:1,p_operacional:{},p_restrito:{}}).then(function(r){return r.error&&r.error.code})")
    checar(neg == '42501', 'pátio não consegue gravar os dados do sistema')
    for p in pg.evaluate("menu().map(function(m){return m[0]})"):
        pg.evaluate(f"nav('{p}')"); pg.wait_for_timeout(250)
    alvo = pg.evaluate("(function(){var t=TAR.lista.find(function(t){return t.responsavel===USUARIO.id&&t.situacao==='pendente'});return t&&t.id})()")
    if alvo:
        pg.evaluate(f"acaoTarefa('iniciar',{alvo})"); pg.wait_for_timeout(600)
        checar(pg.evaluate(f"TAR.lista.find(function(t){{return t.id==={alvo}}}).situacao") == 'em_andamento', 'pintor inicia uma tarefa da fila')
    else: checar(False, 'pintor tem tarefa pendente para iniciar')
    pg.screenshot(path=f'{OUT}/demo-3-patio.png', full_page=True)
    checar(not erros, 'nenhum erro de JavaScript no pátio' + (f': {erros[:3]}' if erros else ''))

    print('== Primeiro acesso de usuário criado na demonstração ==')
    pg.evaluate("sair()"); pg.wait_for_selector('#lg_u')
    pg.fill('#lg_u', 'avaliador.patio'); pg.fill('#lg_s', 'errada'); pg.click('#lg_b'); pg.wait_for_selector('#login .al.bad')
    checar('incorretos' in pg.inner_text('#login'), 'usuário criado na demonstração exige a senha provisória')
    pg.fill('#lg_u', 'avaliador.patio'); pg.fill('#lg_s', prov); pg.click('#lg_b'); pg.wait_for_timeout(800)
    checar('senha' in pg.inner_text('body').lower(), 'primeiro acesso pede a troca da senha provisória')

    print('== Restaurar e isolamento ==')
    pg.evaluate("window.confirm=function(){return true};demoRestaurar()"); pg.wait_for_selector('#lg_u'); pg.wait_for_timeout(300)
    pg.fill('#lg_u', 'demo.admin'); pg.fill('#lg_s', 'x'); pg.click('#lg_b'); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(500)
    checar(pg.evaluate("OS.length===20&&!OS.some(function(o){return o.placa==='TST1A23'})"), '"Restaurar dados" volta aos dados fictícios iniciais')
    k = json.loads(pg.evaluate("JSON.stringify({s:localStorage.getItem('impacto-e-cia-sessao'),u:localStorage.getItem('ic-ultimo-usuario'),f:localStorage.getItem('ic-fila-x'),outras:Object.keys(localStorage).filter(function(k){return k.indexOf('icdemo-')!==0&&['impacto-e-cia-sessao','ic-ultimo-usuario','ic-fila-x'].indexOf(k)<0})})"))
    checar(k['s'] == 'PRODUCAO-INTACTA' and k['u'] == 'gustavo' and k['f'] == '[1]' and not k['outras'], 'chaves da produção no navegador ficaram intactas (a demo só usa "icdemo-…")')
    checar(not EXTERNOS, 'nenhum pedido saiu do computador (nem para o Supabase)' + (f': {EXTERNOS[:5]}' if EXTERNOS else ''))
    nav.close()

print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas')
if FALHAS: print('FALHAS:', FALHAS); sys.exit(1)
