"""Teste da versão 2.0 (módulos em site/modulos/) usando a DEMONSTRAÇÃO (banco simulado, nada sai do computador).
Confere as regras de negócio que não podem quebrar: datas desconhecidas não viram "hoje", recusados não contam
como entregues, impedimento parcial só bloqueia o que depende dele, o planejamento nunca aloca a mesma atividade
duas vezes nem usa quem não está disponível, o painel da TV não leva dados sensíveis, o pátio e o painel não
enxergam nada financeiro, e todas as telas novas abrem sem erro nas resoluções pedidas.
Rode:  python3 demo/gerar_demo.py && python3 testes/teste_v2.py"""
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
PAGINAS = ['dashboard', 'producao', 'plano', 'os', 'kanban', 'resolucao', 'cabine', 'qualidade', 'pecas', 'estoque', 'terminal', 'cli', 'seguradoras',
           'fin', 'recibos', 'equipe', 'parceiros', 'rh', 'rel', 'indicadores', 'encerramento', 'levantamento', 'tv', 'acesso', 'config']

FALHAS, OKS, EXTERNOS = [], [], []
def checar(cond, nome):
    (OKS if cond else FALHAS).append(nome); print(('  OK  ' if cond else '  FALHOU ') + nome)

# nenhum nome real ou segredo nos módulos novos (o repositório é público)
for arq in os.listdir(os.path.join(SITE, 'modulos')):
    t = open(os.path.join(SITE, 'modulos', arq), encoding='utf-8').read()
    checar(not re.search(r'sb_secret_|service_role|zztdgqxoafxkegabtdgx|password\s*[:=]\s*["\']', t), f'modulos/{arq}: sem chave ou senha')

with sync_playwright() as pw:
    nav = pw.chromium.launch(args=['--no-sandbox'])
    ctx = nav.new_context(viewport={'width': 1366, 'height': 768}, locale='pt-BR', timezone_id='America/Sao_Paulo')
    def rota(r):
        if r.request.url.startswith(LOCAL): return r.continue_()
        if not re.match(r'https://fonts\.(googleapis|gstatic)\.com/', r.request.url): EXTERNOS.append(r.request.url)
        return r.abort()
    ctx.route('**/*', rota)
    pg = ctx.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and erros.append('console: ' + m.text))
    pg.on('dialog', lambda d: d.accept())

    def entrar(u):
        pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.fill('#lg_u', u); pg.fill('#lg_s', 'x'); pg.click('#lg_b')
    def J(js): return json.loads(pg.evaluate('JSON.stringify(' + js + ')'))

    pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.evaluate('DEMO.restaurar()')
    print('== Administrador: telas ==')
    entrar('demo.admin'); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(500)
    menu = J("Array.prototype.map.call(document.querySelectorAll('#nav a'),function(a){return a.getAttribute('onclick')||''})")
    sem_tela = [p for p in PAGINAS if not any("'" + p + "'" in m for m in menu)]
    checar(not sem_tela, 'menu agrupado tem todas as telas' + (f' (faltam {sem_tela})' if sem_tela else ''))
    checar(J("document.querySelectorAll('#nav .grupo').length") == 7, 'menu em 7 grupos (Visão geral … Sistema)')
    for tam in [(1280, 720), (1366, 768), (1440, 900), (1920, 1080), (768, 1024), (375, 812)]:
        pg.set_viewport_size({'width': tam[0], 'height': tam[1]}); ruins = []
        for p in PAGINAS:
            pg.evaluate(f"nav('{p}')"); pg.wait_for_timeout(60)
            if len(pg.inner_text('#view').strip()) < 40: ruins.append(p + ' vazia')
            # números e valores dos cartões não podem ficar cortados
            cortes = J("Array.prototype.filter.call(document.querySelectorAll('.kpi .kv,.ind .iv'),function(e){return e.scrollWidth>e.clientWidth+1}).map(function(e){return e.textContent})")
            if cortes: ruins.append(f'{p}: cortado {cortes[:2]}')
            if p in ('producao', 'kanban', 'plano') and tam in ((1280, 720), (375, 812)):
                pg.screenshot(path=os.path.join(OUT, f'v2-{p}-{tam[0]}.png'), full_page=True)
        checar(not ruins, f'{tam[0]}×{tam[1]}: todas as telas abrem e nada fica cortado' + (f' {ruins[:4]}' if ruins else ''))
    checar(not erros, 'nenhum erro de JavaScript nas telas' + (f' {erros[:3]}' if erros else '')); erros.clear()
    checar('Desenvolvido por Gustavo Ferreira' in pg.inner_text('body'), 'rodapé de crédito presente')
    pg.set_viewport_size({'width': 1366, 'height': 768})

    print('== Datas: entrada desconhecida e implantação ==')
    pre = J("OS.filter(function(o){return o.preImpl}).map(function(o){return {e:o.entrada,cad:!!o.cadastro,dias:diasOS(o),acomp:diasAcomp(o)}})")
    checar(len(pre) >= 2 and all(x['e'] is None and x['cad'] and x['dias'] is None and x['acomp'] is not None for x in pre), 'anteriores à implantação: entrada nula, dias de oficina nulos, acompanhamento contado')
    pg.evaluate("nav('levantamento')")
    pg.fill('#lv_pla', 'TST1A11'); pg.fill('#lv_vei', 'Carro Teste 2020'); pg.evaluate("salvarLev(true)"); pg.wait_for_timeout(200)
    n = J("(function(){var o=OS.find(function(x){return x.placa==='TST1A11'});return {e:o.entrada,pre:o.preImpl,cad:!!o.cadastro,prev:o.previsao,ent:FILTROS.pre.fn(o)}})()")
    checar(n['e'] is None and n['pre'] and n['cad'] and n['prev'] is None, 'levantamento: entrada desconhecida e previsão vazia (nada inventado)')
    checar(pg.evaluate("document.activeElement&&document.activeElement.id") == 'lv_pla', '"Salvar e cadastrar próximo" volta o cursor para a placa')
    pg.fill('#lv_pla', 'TST1A11'); pg.wait_for_timeout(100)
    checar('duplicidade' in pg.inner_text('#lv_dup'), 'levantamento avisa placa duplicada')
    ent = J("OS.filter(function(o){return o.entrada&&o.entrada>=new Date(HOJE.getFullYear(),HOJE.getMonth(),1)}).every(function(o){return !o.preImpl})")
    checar(ent, 'veículos sem entrada conhecida ficam fora das entradas do mês')
    pg.evaluate("novoVeiculo()"); pg.wait_for_timeout(200)
    checar(pg.locator('#nv_ent').count() == 1 and pg.eval_on_selector('#nv_ent', 'e=>e.required||!!e.closest(".f")'), 'veículo novo pede a data física de entrada')
    pg.evaluate("closeDlg&&closeDlg();closeModal&&closeModal()")

    print('== Recusa, impedimento parcial, quadro ==')
    r = J("(function(){var o=OS.find(recusada);return {na:naOficina(o),prod:emProducao(o),kanban:true}})()")
    checar(r['na'] is False and r['prod'] is False, 'orçamento recusado sai da produção e não fica "na oficina"')
    pg.evaluate("indPer('90');nav('indicadores')")
    rec = J("OS.filter(function(o){return recusada(o)}).map(function(o){return o.id})")
    links = pg.inner_text('#view')
    checar(rec and all(f'OS {i}' not in links.split('Orçamentos recusados')[0] for i in rec), 'recusado não aparece entre os entregues')
    p = J("""(function(){var p=V2.pend.find(function(x){return !x.resolvida&&!x.total});var o=getOS(p.os);var as=V2N.atividadesDaOS(o.id);
      var af=function(a){return (p.afeta||[]).indexOf(a.tipo)>=0||(p.ativs||[]).indexOf(a.id)>=0};
      var afet=as.filter(af),livres=as.filter(function(a){return !af(a)&&V2N.situExec(a)!=='concluida'});
      return {afet:afet.map(function(a){return V2N.impedimentos(a,o).some(function(i){return i.k==='pend'&&i.id===p.id})}),livres:livres.map(function(a){return V2N.impedimentos(a,o).filter(function(i){return i.k==='pend'&&i.id===p.id}).length})}})()""")
    checar(p['afet'] and all(p['afet']) and all(x == 0 for x in p['livres']), 'pendência parcial impede só as atividades afetadas')
    pg.evaluate("nav('kanban')")
    antes = J("(function(){var o=OS.find(function(x){return et(x)===3});return {id:o.id}})()")
    pg.evaluate(f"kbMover({antes['id']},11)"); pg.wait_for_timeout(200)
    dep = J(f"(function(){{var o=getOS({antes['id']});return {{x:o.etapaX,e:o.etapa,log:(o.log||[]).length}}}})()")
    checar(dep['x'] == 11 and 0 <= dep['e'] <= 10 and dep['log'] >= 1, 'mover no quadro grava a etapa nova e mantém a etapa antiga compatível (0–10) com histórico')

    print('== Planejamento do dia (regras) ==')
    pg.evaluate("nav('plano');sugerirPlano()"); pg.wait_for_timeout(300)
    pl = J("""(function(){var k=Object.keys(V2.plano)[0],p=V2.plano[k],d=parseD(k),c={},atual={};p.itens.forEach(function(i){c[i.ativ]=(c[i.ativ]||0)+1;if(i.papel==='atual')atual[i.func]=(atual[i.func]||0)+1});
      return {n:p.itens.length,dup:Object.keys(c).filter(function(x){return c[x]>1}).length,atual2:Object.keys(atual).filter(function(x){return atual[x]>1}).length,
       indisp:p.itens.filter(function(i){return V2N.horasDisponiveis(V2N.getF(i.func),d)<=0}).length,
       semComp:p.itens.filter(function(i){var a=V2N.getA(i.ativ);return !i.manual&&!V2N.podeFazer(V2N.getF(i.func),a.tipo)}).length,
       inventadas:p.itens.filter(function(i){var a=V2N.getA(i.ativ);return !a.estH&&i.horas!=null}).length,
       impedidas:p.itens.filter(function(i){var a=V2N.getA(i.ativ);return i.papel!=='atual'&&V2N.impedimentos(a).length}).length}})()""")
    checar(pl['n'] > 0, f"planejamento sugerido ({pl['n']} itens)")
    checar(pl['dup'] == 0, 'nenhuma atividade alocada duas vezes')
    checar(pl['atual2'] == 0, 'ninguém com duas atividades "atuais" ao mesmo tempo')
    checar(pl['indisp'] == 0, 'ninguém indisponível (ausência, feriado, saída, parceiro sem agenda) recebe atividade')
    checar(pl['semComp'] == 0, 'só recebe a atividade quem tem a competência')
    checar(pl['inventadas'] == 0, 'sem estimativa, nenhuma duração é inventada')
    checar(pl['impedidas'] == 0, 'atividade aguardando resolução não é sugerida')
    aus = J("""(function(){var f=FUNC.find(function(x){return (x.ausencias||[]).length}),a=f.ausencias[0];return {h:V2N.horasDisponiveis(f,parseD(a.ini))}})()""")
    checar(aus['h'] == 0, 'férias programadas zeram as horas do dia')
    pa = J("""(function(){var f=FUNC.find(function(x){return x.tipo==='parceiro'}),g=V2.agParc.find(function(x){return x.func===f.id});var outro=parseD(g.data);outro.setDate(outro.getDate()+7);
      return {no:V2N.horasDisponiveis(f,parseD(g.data)),fora:V2N.horasDisponiveis(f,outro)}})()""")
    checar(pa['no'] > 0 and pa['fora'] == 0, 'parceiro só fica disponível no dia agendado')
    mlt = J("(function(){var f=FUNC.find(function(x){return x.principal==='lanternagem'&&(x.comps||[]).indexOf('pintura')>=0});return f?{l:V2N.podeFazer(f,'lanternagem'),p:V2N.podeFazer(f,'pintura')}:null})()")
    checar(mlt and mlt['l'] and mlt['p'], 'lanterneiro que também pinta é aceito nos dois setores (um único saldo de horas)')
    pg.evaluate("(function(){var p=V2.plano[Object.keys(V2.plano)[0]];p.itens[0].manual=true;p.itens[0].porq='Ajuste manual';window.__m=p.itens[0].ativ})();recalcularPlano()"); pg.wait_for_timeout(200)
    checar(J("V2.plano[Object.keys(V2.plano)[0]].itens.some(function(i){return i.ativ===window.__m&&i.manual})"), 'recalcular mantém os ajustes manuais')

    print('== Indicadores e financeiro ==')
    pg.evaluate("indPer('90');nav('indicadores')"); t = pg.inner_text('#view')
    checar('Como é calculado' in t and ('Amostra pequena' in t or 'Dados insuficientes' in t), 'indicadores mostram fórmula e avisam amostra pequena')
    sem_custo = J("OS.filter(function(o){return et(o)===10&&!recusada(o)&&o.cobrado>0&&!custoTotal(o)}).length")
    checar(sem_custo == 0 or 'Não calculado' in pg.inner_html('#view'), 'lucro não é mostrado quando faltam custos')

    print('== Painel da TV ==')
    proj = J("projecaoPainel()")
    s = json.dumps(proj, ensure_ascii=False)
    clientes = J("OS.map(function(o){return o.cliente}).filter(function(c){return c&&c!=='A identificar'})")
    placas = J("OS.map(function(o){return o.placa})")
    proib = [k for k in ['cliente', 'tel', 'sinistro', 'cobrado', 'recebido', 'valor', 'salario', 'custo', 'brl', 'R$'] if re.search(r'"' + re.escape(k) + r'"\s*:', s) or k == 'R$' and k in s]
    checar(not proib, 'projeção da TV não tem campos sensíveis' + (f' {proib}' if proib else ''))
    checar(not any(c in s for c in clientes), 'nenhum nome de cliente na TV')
    checar(not any(p in s for p in placas if len(p) > 4), 'placa só parcial na TV')
    pg.evaluate("nav('tv');publicarPainelAgora()"); pg.wait_for_timeout(300)
    pg.evaluate("abrirTV()"); pg.wait_for_timeout(500); pg.set_viewport_size({'width': 1920, 'height': 1080}); pg.wait_for_timeout(200)
    pg.screenshot(path=os.path.join(OUT, 'v2-tv-1920.png'))
    checar(pg.is_visible('#tv') and 'Painel da oficina' in pg.inner_text('#tv') and 'Desenvolvido por Gustavo Ferreira' in pg.inner_text('#tv'), 'pré-visualização da TV abre em tela cheia')
    pg.evaluate("sairTV()"); pg.set_viewport_size({'width': 1366, 'height': 768})
    pg.evaluate("sair()"); pg.wait_for_selector('#lg_u')

    print('== Login do painel (só leitura) ==')
    entrar('demo.painel'); pg.wait_for_selector('#tv .tv-top', timeout=8000); pg.wait_for_timeout(800)
    checar(pg.evaluate("document.body.classList.contains('modo-tv')") and pg.evaluate("!isAdm()"), 'demo.painel abre direto no modo TV, sem perfil de escritório')
    txt = pg.inner_text('#tv')
    checar('OS ' in txt and 'R$' not in txt, 'painel mostra a projeção publicada, sem valores')
    res = pg.evaluate("""async()=>{const r={};for(const t of ['sistema_doc','os_patio','os_tarefas','auditoria']){const x=await sb.from(t).select('*');r[t]=(x.data||[]).length}
      const s=await sb.rpc('salvar_sistema',{p_versao:1,p_operacional:{},p_restrito:{}});r.salvar=!!s.error;const e=await sb.rpc('equipe');r.equipe=!!e.error;return r}""")
    checar(all(res[t] == 0 for t in ['sistema_doc', 'os_patio', 'os_tarefas', 'auditoria']) and res['salvar'] and res['equipe'], 'painel não lê tabelas, não grava e não lista a equipe')
    pg.evaluate("sairTV()"); pg.wait_for_selector('#lg_u')

    print('== Pátio ==')
    entrar('demo.patio'); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(400)
    m = pg.inner_text('#nav')
    checar(not any(x in m for x in ['Indicadores', 'Planejamento', 'Central de Produção', 'Parceiros', 'Encerramento']), 'pátio não vê as telas do escritório')
    pg.evaluate("nav('indicadores')"); checar('Indicadores' not in pg.inner_text('#view'), 'pátio não abre Indicadores nem chamando direto')
    checar(pg.evaluate("typeof V2R==='undefined'||!Object.keys(V2R).length"), 'pátio não recebe o documento restrito (V2R)')
    checar(not erros, 'sem erros de JavaScript no pátio e no painel' + (f' {erros[:3]}' if erros else ''))
    nav.close()

checar(not EXTERNOS, 'nada saiu do computador' + (f' {EXTERNOS[:3]}' if EXTERNOS else ''))
print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas')
for f in FALHAS: print(' - ', f)
sys.exit(1 if FALHAS else 0)
