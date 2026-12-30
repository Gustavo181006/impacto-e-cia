"""Um mês inteiro de oficina (cenário "Mês financeiro" da demonstração), com os valores esperados calculados à mão.
Rode:  python3 demo/gerar_demo.py && python3 testes/teste_mes.py"""
import datetime, functools, http.server, json, os, socketserver, sys, tempfile, threading
from playwright.sync_api import sync_playwright
SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'site'); OUT = os.environ.get('SAIDA', tempfile.gettempdir())
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.daemon_threads = True
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=SITE)); LOCAL = f'http://127.0.0.1:{srv.server_address[1]}'
threading.Thread(target=srv.serve_forever, daemon=True).start()
FALHAS, OKS = [], []
def checar(c, nome, det=''):
    (OKS if c else FALHAS).append(nome); print(('  OK  ' if c else '  FALHOU ') + nome + ('' if c else f'  -> {det}'))
def confere(nome, obtido, esperado): checar(obtido == esperado, f'{nome}: {esperado}', f'obtido {obtido}')

with sync_playwright() as pw:
    nav = pw.chromium.launch(args=['--no-sandbox']); ctx = nav.new_context(viewport={'width': 1366, 'height': 800}, locale='pt-BR', timezone_id='America/Sao_Paulo')
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith((LOCAL, 'blob:')) else r.abort())
    pg = ctx.new_page(); erros = []; pg.on('pageerror', lambda e: erros.append(str(e))); pg.on('dialog', lambda d: d.accept())
    pg.clock.install(time=datetime.datetime(2026, 12, 16, 15, 0, tzinfo=datetime.timezone.utc))  # quarta-feira fixa: o exemplo é dezembro/2026
    def J(js): return json.loads(pg.evaluate('JSON.stringify(' + js + ')'))
    def X(js): pg.evaluate('(function(){' + js + '})()')
    def entrar():
        pg.goto(LOCAL + '/demo/sistema/'); pg.wait_for_selector('#lg_u'); pg.fill('#lg_u', 'demo.admin'); pg.fill('#lg_s', 'x'); pg.click('#lg_b'); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(600)
    pg.goto(LOCAL + '/demo/sistema/'); pg.wait_for_selector('#lg_u'); X("localStorage.setItem('icdemo-cenario','mes');localStorage.removeItem('icdemo-banco')"); entrar()
    A = J("(function(){var r=V2N.fin.apurar({t:'mes',m:'2026-12'});var s=function(l){return Math.round(l.reduce(function(a,f){return a+f.valor},0)*100)/100};return{fat:r.fat,pecas:r.pecas,outros:r.outros,bruto:r.bruto,desp:r.vDesp,fixas:s(r.fixas),vars:s(r.vars),liq:r.liq,ok:r.ok,margem:r.margem&&Math.round(r.margem*10)/10,receb:r.vReceb,pagos:r.vPagos,entr:r.vEntr,sai:r.vSai,pend:r.pend.map(function(p){return p.t})}})()")
    print('== Fechamento do mês (competência) ==')
    checar(A['ok'] and not A['pend'], 'mês fechado sem pendências', A['pend'])
    confere('faturamento (3500+4200+6000+3800+5000+1200+300)', A['fat'], 24000)
    confere('peças compradas (1500+1200+600+700+900)', A['pecas'], 4900)
    confere('outros custos (150+500 + 300 perdidos no cancelado)', A['outros'], 950)
    confere('lucro bruto (24000-4900-950)', A['bruto'], 18150)
    confere('despesas fixas (3000+7500+150)', A['fixas'], 10650)
    confere('despesas variáveis (180+2100+640+900+1300)', A['vars'], 5120)
    confere('lucro líquido (18150-15770)', A['liq'], 2380)
    confere('margem % (2380/24000)', A['margem'], 9.9)
    print('== Caixa (data do pagamento) ==')
    confere('recebimentos', A['receb'], 14500); confere('pagamentos', A['pagos'], 13330)
    confere('entradas (14500 + aporte 5000)', A['entr'], 19500); confere('saídas (13330 + retirada 2000 + devolução 500; transferência fora)', A['sai'], 15830)
    confere('dinheiro disponível (8000+19500-15830)', J('V2N.fin.saldoHoje().v'), 11670)
    print('== Cenários ==')
    V = J("[2001,2002,2003,2004,2005,2006,2007,2008,2009,2010].map(function(i){var o=getOS(i),f=V2N.fin;return{rec:f.receita(o),lucro:f.lucro(o),pago:f.recebido(o),falta:f.pendente(o),sit:f.situFin(o)[0]}})")
    for n, i, rec, lucro, pago, falta, sit in (('A peças da seguradora, franquia e parcial', 0, 3500, 3500, 2500, 1000, 'Recebido em parte'), ('B peças da oficina parceladas', 1, 4200, 2700, 4200, 0, 'Quitado'),
        ('C duas origens, entregue sem receber tudo', 2, 6000, 4800, 1000, 5000, 'Recebido em parte'), ('D complemento', 3, 3800, 3050, 3800, 0, 'Quitado'), ('E em execução com adiantamento', 4, 2500, 2100, 1000, 1500, 'Adiantado'),
        ('F faturado antes de entregar', 5, 5000, 4300, 0, 5000, 'Faturado, a receber'), ('G prejuízo', 6, 1200, -200, 1200, 0, 'Quitado'), ('I entregue, a faturar', 8, 2000, 2000, 0, 2000, 'A faturar')):
        v = V[i]; confere(n + ' [receita, lucro, recebido, falta, situação]', [v['rec'], v['lucro'], v['pago'], v['falta'], v['sit']], [rec, lucro, pago, falta, sit])
    confere('H cancelado [recebido depois da devolução, situação]', [V[7]['pago'], V[7]['sit']], [0, 'Cancelado'])
    confere('J sem aprovação', V[9]['sit'], 'Sem aprovação')
    confere('peças parceladas: 3 parcelas pagam um custo só', J("[V2R.fin.os[2002].custoPecas,FIN.filter(function(f){return f.os===2002&&f.t==='p'}).length,V2N.fin.apurar({t:'mes',m:'2027-01'}).pecas]"), [1500, 3, 0])
    confere('a receber hoje (1000+5000+5000+2000+1500)', J('V2N.fin.aReceber().v'), 14500)
    print('== Quanto pagar ==')
    P = J("(function(){var p=V2N.fin.prazos();return{h:p.hoje.v,s:p.semana.v,m:p.mes.v,t:V2N.fin.aPagar().v}})()")
    confere('pagar hoje (640 vencido + 150)', P['h'], 790); confere('até domingo (+900)', P['s'], 1690); confere('até o fim do mês (+4700 folha, 500 parcela, 1300 imposto)', P['m'], 8190)
    print('== Previsão ==')
    F = J("[7,15,30].map(function(n){var p=V2N.fin.previsao(n);return[p.vRec,p.vPag,p.final]})")
    confere('7 dias [receber, pagar, saldo previsto]', F[0], [0, 6390, 5280])
    confere('15 dias', F[1], [5000, 8190, 8480]); confere('30 dias (inclui aluguel de janeiro)', F[2], [11500, 11190, 11980])
    confere('sem data prevista (seguradora de A e veículo I)', J('V2N.fin.previsao(30).semData.reduce(function(a,x){return a+x.v},0)'), 3000)
    X("V2N.fin.prazos()"); confere('saldo informado não muda com lançamento antigo', J("(function(){dlgSaldo();$('sd_v').value='5000';salvarSaldo();FIN.push({id:999999,t:'p',cat:'Aluguel',valor:1200,desc:'antigo',venc:new Date(2026,11,5),pag:new Date(2026,11,5),parte:'x'});var v=V2N.fin.saldoHoje().v;FIN.pop();return v})()"), 5000)
    X("delete V2R.fin.cfg.saldoVal;render()")
    print('== Indicadores = listas ==')
    X("nav('fin');finTab='resumo';V2N.fin.periodo.t='mes';V2N.fin.periodo.m='2026-12';render()"); ruins = []
    for k in pg.eval_on_selector_all('#view .kpi[data-k]', 'l => l.map(e => [e.dataset.k, e.querySelector(".kv").textContent])'):
        chave, texto = k
        if chave in ('liq',) or '%' in texto: continue
        X(f"finFonte('{chave}')"); tot = J("$('fonteTot')?$('fonteTot').dataset.v:0"); X('closeDlg()')
        val = float(texto.replace('R$', '').replace('\xa0', '').replace('.', '').replace(',', '.').replace('+', '').strip() or 0)
        if abs(float(tot) - val) > 0.009: ruins.append((chave, texto, tot))
    checar(not ruins, 'cada indicador bate com a lista que o explica', ruins)
    print('== Telas ==')
    X("var c=document.createElement('style');c.textContent='.toast{display:none!important}*{animation:none!important;transition:none!important}';document.head.append(c)")
    for w, h in ((1366, 850), (390, 844)):
        pg.set_viewport_size({'width': w, 'height': h}); largas = []
        for nome, js in (('painel', "nav('fin');finTab='resumo';render()"), ('previsao', "finTab='prev';render()"), ('orcamentos', "finTab='veic';render()"), ('rentab', "finTab='lucro';render()"), ('fluxo', "finTab='fluxo';render()"), ('despesas', "nav('despesas');despAba('contas')")):
            X(js); pg.wait_for_timeout(80); pg.screenshot(path=f'{OUT}/mes_{nome}_{w}.png', full_page=True)
            if pg.evaluate('document.documentElement.scrollWidth') > w + 1: largas.append(nome)
        for nome, js in (('valores', 'dlgOrc(2001)'), ('despesa', 'dlgDespesa()'), ('dono', 'dlgMov()'), ('complemento', 'dlgCompl(2004)')):
            X(js); pg.wait_for_timeout(80); pg.screenshot(path=f'{OUT}/mes_{nome}_{w}.png')
            if J("Array.prototype.filter.call(document.querySelectorAll('#dlg.on .mb'),function(e){return e.scrollWidth>e.clientWidth+1}).length"): largas.append(nome)
            X('closeDlg()')
        checar(not largas, f'{w}px: nada passa da largura', largas)
    checar(not erros, 'nenhum erro de JavaScript', erros[:4]); nav.close()
print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas')
for f in FALHAS: print(' -', f)
sys.exit(1 if FALHAS else 0)
