"""Teste do financeiro (site/modulos/v2-financeiro.js) usando a DEMONSTRAÇÃO (banco simulado, dados fictícios).
Confere: receita, peças da seguradora, franquia, custo não informado nunca vira zero, competência x caixa, despesas
repetidas e parceladas sem duplicar, folha ligada às despesas, indicadores iguais às listas, registros antigos
preservados, anexos, pátio sem acesso e telas em celular e computador.
Rode:  python3 demo/gerar_demo.py && python3 testes/teste_financeiro.py"""
import functools, http.server, json, os, re, socketserver, sys, tempfile, threading
from playwright.sync_api import sync_playwright

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'site')
OUT = os.environ.get('SAIDA', tempfile.gettempdir())
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.daemon_threads = True; socketserver.ThreadingTCPServer.request_queue_size = 128
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=SITE)); LOCAL = f'http://127.0.0.1:{srv.server_address[1]}'
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = LOCAL + '/demo/sistema/'
FALHAS, OKS = [], []
def checar(cond, nome, det=''):
    (OKS if cond else FALHAS).append(nome); print(('  OK  ' if cond else '  FALHOU ') + nome + ('' if cond else f'  -> {det}'))

# estado pequeno e conhecido: hoje = 20/03/2026
ZERAR = """(function(h){HOJE=new Date(h[0],h[1]-1,h[2]);OS=[];FIN=[];finSeq=1;CAIXA=[];SALDO_INI=0;RECIBOS=[];recSeq=1;FUNC=[];V2=novoV2();V2R={};V2N.fin.periodo.t='mes';V2N.fin.periodo.m=null;})"""
NOVA = """(function(id,origem,cobrado,fin,entregue,extra){var o=mkOS(Object.assign({id:id,cliente:'Cliente '+id,tel:'',veiculo:'Carro '+id,placa:'AAA0A0'+id%10,cor:'—',origem:origem,sinistro:'',etapa:entregue?10:3,cobrado:cobrado,recebido:0,mo:0,entrada:new Date(2026,1,1),cadastro:new Date(2026,1,1),desdeEtapa:new Date(2026,1,1),obs:''},extra||{}));o.entregue=entregue?parseD(entregue):null;OS.push(o);if(fin){V2R.fin=V2R.fin||{os:{},rec:[],cfg:{}};V2R.fin.os[id]=fin}return id})"""

with sync_playwright() as pw:
    nav = pw.chromium.launch(args=['--no-sandbox'])
    ctx = nav.new_context(viewport={'width': 1366, 'height': 800}, locale='pt-BR', timezone_id='America/Sao_Paulo')
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith((LOCAL, 'blob:')) else r.abort())
    pg = ctx.new_page(); erros = []; aceitar = [True]
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.on('dialog', lambda d: d.accept() if aceitar[0] else d.dismiss())
    def J(js): return json.loads(pg.evaluate('JSON.stringify(' + js + ')'))
    def X(js): pg.evaluate('(function(){' + js + '})()')
    def entrar(u):
        pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.fill('#lg_u', u); pg.fill('#lg_s', 'x'); pg.click('#lg_b'); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(300)
    def zerar(a=2026, m=3, d=20): pg.evaluate(f'{ZERAR}([{a},{m},{d}])'); X('closeDlg();closeModal()')
    def nova(*a): pg.evaluate(f'(a)=>{NOVA}.apply(null,a)', list(a))
    def ap(p='null'): return J(f"(function(){{var r=V2N.fin.apurar({p});return {{fat:r.fat,bruto:r.bruto,brutoOk:r.brutoOk,liq:r.liq,ok:r.ok,margem:r.margem,desp:r.vDesp,receb:r.vReceb,pagos:r.vPagos,pecas:r.pecas,outros:r.outros,pend:r.pend.map(function(x){{return x.t}})}}}})()")
    def lucro(i): return J(f'{{l:V2N.fin.lucro(getOS({i})),r:V2N.fin.receita(getOS({i})),p:V2N.fin.pendente(getOS({i})),re:V2N.fin.recebido(getOS({i}))}}')
    def desp(**k):
        X('dlgDespesa()'); pg.select_option('#ds_c', k['cat'])
        if 'os' in k: pg.select_option('#ds_os', str(k['os']))
        if 'func' in k: pg.select_option('#ds_f', str(k['func']))
        for c, i in (('valor', '#ds_v'), ('desc', '#ds_d'), ('venc', '#ds_ve'), ('pago', '#ds_p')):
            if c in k: pg.fill(i, k[c])
        if 'mes' in k: pg.select_option('#ds_m', k['mes'])
        if 'rep' in k: pg.select_option('#ds_r', k['rep'])
        if 'n' in k: pg.fill('#ds_n', str(k['n']))
        if 'somar' in k: pg.set_checked('#ds_s', k['somar'])
        pg.evaluate('salvarDespesa(0)')
    def aberto(): return J("$('dlg').classList.contains('on')")

    pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.evaluate('DEMO.restaurar()'); entrar('demo.admin')
    X('persistir=function(){}')  # os cenários abaixo ficam só na memória

    print('== Cálculo por veículo ==')
    zerar(); nova(1, 'Particular', 10000, None, '2026-03-10')
    v = lucro(1); a = ap()
    checar(v['r'] is None and v['l'] is None, 'registro antigo: valor lançado NÃO vira aprovado, faturado nem lucro', v)
    checar(a['fat'] == 0 and not a['ok'] and a['margem'] is None, 'sem custos e aprovação não existe margem de 100%', a)
    checar(J('V2N.fin.orcado(getOS(1))') == 10000, 'valor antigo aparece como orçado')
    nova(2, 'Particular', 10000, {'aprovado': 9000}, '2026-03-10'); checar(lucro(2)['l'] is None and lucro(2)['r'] == 9000, 'custo de peças não informado: lucro a apurar')
    nova(3, 'Particular', 10000, {'aprovado': 9000, 'custoPecas': 0}, '2026-03-10'); checar(lucro(3)['l'] == 9000, 'custo informado como zero vale zero')
    nova(4, 'Porto Seguro', 0, {'aprovado': 10000, 'pecasSeg': 3000, 'segIncl': 'sim', 'custoPecas': 1000, 'outros': 250, 'franquia': 1500, 'pecasVenda': 1800}, '2026-03-11')
    v = lucro(4); checar(v['r'] == 7000 and v['l'] == 5750 and v['p'] == 7000, 'peças da seguradora dentro do aprovado são descontadas; franquia não soma', v)
    nova(5, 'Porto Seguro', 0, {'aprovado': 7000, 'pecasSeg': 3000, 'segIncl': 'nao', 'custoPecas': 1000}, '2026-03-11'); checar(lucro(5)['r'] == 7000 and lucro(5)['l'] == 6000, 'peças da seguradora à parte não são descontadas')
    nova(6, 'Porto Seguro', 0, {'aprovado': 7000, 'pecasSeg': 3000, 'segIncl': None, 'custoPecas': 1000}, '2026-03-11'); checar(lucro(6)['r'] is None and lucro(6)['l'] is None, 'sem saber se estão dentro: nada é deduzido, fica a apurar')
    X("FIN.push({id:90,t:'p',desc:'Porta (OS 7)',cat:'Peças',os:7,valor:400,venc:HOJE,pag:null,parte:'x'},{id:91,t:'p',desc:'Guincho (OS 7)',cat:'Serviços',os:7,valor:100,venc:HOJE,pag:null,parte:'x'});finSeq=92")
    nova(7, 'Particular', 0, {'aprovado': 2000, 'custoPecas': 400}, '2026-03-12', {'custos': [{'desc': 'Porta', 'valor': 400}, {'desc': 'Guincho', 'valor': 100}]})
    checar(lucro(7)['l'] == 1500, 'conta de peças antiga não é descontada duas vezes', lucro(7))
    X("V2.retrab=[{id:5,os:7}];V2R.retrab={5:{valor:50,jaNaOS:false}}"); checar(lucro(7)['l'] == 1450, 'retrabalho entra uma vez no custo')

    print('== Recebimentos e franquia ==')
    X("dlgReceb(4)"); pg.select_option('#rc_q', 'f'); checar(pg.input_value('#rc_val') == '1500,00', 'recebimento da franquia sugere o valor certo'); pg.evaluate('salvarReceb(4)')
    X("dlgReceb(4)"); checar(pg.input_value('#rc_val') == '5500,00', 'depois da franquia falta só o restante'); pg.evaluate('salvarReceb(4)')
    v = lucro(4); checar(v['re'] == 7000 and v['p'] == 0 and v['r'] == 7000, 'franquia + seguradora = receita, sem duplicar', v)
    aceitar[0] = False; X("dlgReceb(4)"); pg.fill('#rc_val', '10'); pg.evaluate('salvarReceb(4)'); checar(lucro(4)['re'] == 7000, 'recebimento acima do pendente pede confirmação'); aceitar[0] = True; X('closeDlg()')
    X("FIN.push({id:200,t:'r',desc:'Parcela',cat:'Seguradora',os:5,valor:7000,venc:HOJE,pag:null,parte:'x'})")
    checar(J("V2N.fin.aReceber().l.filter(function(x){return x.o&&x.o.id===5||x.f&&x.f.id===200}).map(function(x){return x.v})") == [7000], 'saldo do veículo e parcela prevista contam uma vez')
    X("dlgReceb(5)"); pg.fill('#rc_val', '3000'); pg.evaluate('salvarReceb(5)')
    checar(J("[FIN.find(function(f){return f.id===200}).valor,V2N.fin.pendente(getOS(5)),V2N.fin.recebido(getOS(5))]") == [4000, 4000, 3000], 'recebimento parcial baixa a parcela prevista')
    X("dlgPagar(200)"); pg.evaluate('salvarPagar(200)'); checar(J("[V2N.fin.pendente(getOS(5)),V2N.fin.recebido(getOS(5))]") == [0, 7000], 'quitar a parcela prevista zera o pendente')

    print('== Formulário do orçamento ==')
    zerar(); nova(1, 'Porto Seguro', 5000, None, None); X('dlgOrc(1)')
    for i, t in (('#oc_apr', '6.000,00'), ('#oc_pseg', '1000'), ('#oc_fra', '800'), ('#oc_pcus', '1234.56'), ('#oc_rec', '800,00')): pg.fill(i, t)
    pg.select_option('#oc_inc', 'sim'); t = pg.inner_text('#orcRes'); checar('5.000,00' in t and '3.765,44' in t, 'prévia calcula ao digitar', t); pg.evaluate('salvarOrc(1)')
    checar(J('V2R.fin.os[1]') | {'aprovDt': 0} == {'orcado': 5000, 'aprovado': 6000, 'pecasSeg': 1000, 'segIncl': 'sim', 'franquia': 800, 'pecasVenda': None, 'custoPecas': 1234.56, 'aprovDt': 0}, 'valores gravados (1234.56 e 6.000,00 lidos certo)', J('V2R.fin.os[1]'))
    checar(J("FIN.length") == 1 and lucro(1)['re'] == 800, 'valor recebido gera um recebimento'); X('dlgOrc(1);salvarOrc(1)'); checar(J('FIN.length') == 1, 'salvar de novo não duplica o recebimento')
    X('dlgOrc(1)'); pg.fill('#oc_fra', '9000'); pg.evaluate('salvarOrc(1)'); checar(aberto(), 'franquia maior que o aprovado é recusada'); pg.fill('#oc_fra', 'abc'); pg.evaluate('salvarOrc(1)'); checar(aberto(), 'texto no lugar do valor é recusado'); X('closeDlg()')
    X("nav('os');novoVeiculo()"); checar(not pg.is_visible('#oc_pcus') and pg.is_visible('#nv_val'), 'cadastro mostra só os valores principais; o resto fica recolhido')
    for i, t in (('#nv_cli', 'Fulano'), ('#nv_vei', 'Gol'), ('#nv_pla', 'aaa1a11')): pg.fill(i, t)
    pg.evaluate('salvarVeiculo()'); checar(not aberto() and J('[getOS(2).cobrado,!!(V2R.fin.os[2])]') == [0, False], 'nenhum valor é obrigatório no cadastro')

    print('== Competência, caixa e despesas ==')
    zerar(); nova(1, 'Particular', 0, {'aprovado': 10000, 'custoPecas': 2000}, '2026-03-05'); nova(2, 'Particular', 0, {'aprovado': 5000, 'custoPecas': 0, 'aprovDt': '2026-03-02T12:00:00Z'}, None)
    a = ap(); checar(a['fat'] == 10000 and a['bruto'] == 8000 and a['receb'] == 0, 'aprovado sem entrega não é faturamento; faturado não é recebido', a)
    checar(not a['ok'] and any('Nenhuma despesa' in x for x in a['pend']), 'mês sem despesas não é tratado como despesa zero', a['pend'])
    desp(cat='Aluguel', valor='3000', venc='2026-03-10', pago='2026-03-10', mes='2026-03'); desp(cat='Impostos e taxas', valor='500', venc='2026-04-20', mes='2026-03')
    a = ap(); checar(a['ok'] and a['liq'] == 4500 and a['margem'] == 45 and a['pagos'] == 3000, 'líquido = 10000 − 2000 − 3000 − 500; imposto de abril fica na competência de março', a)
    desp(cat='Peças de veículos', os=1, valor='2000', venc='2026-03-15', pago='2026-03-15', somar=False); a = ap()
    checar(a['liq'] == 4500 and a['desp'] == 3500 and a['pagos'] == 5000, 'pagar as peças do veículo sai do caixa e não desconta de novo do lucro', a)
    desp(cat='Outros custos de veículos', os=1, valor='300', venc='2026-03-15'); a = ap(); checar(a['liq'] == 4200 and a['desp'] == 3500, 'conta marcada para somar entra uma vez no custo do veículo', a)
    X("excluirL(FIN[FIN.length-1].id)"); checar(ap()['liq'] == 4500, 'excluir a conta desfaz a soma')
    X("nova=0"); nova(3, 'Particular', 0, {'aprovado': 1000}, None); desp(cat='Peças de veículos', os=3, valor='100', venc='2026-03-15', somar=True); X("dlgDespesa(FIN[FIN.length-1].id)"); pg.fill('#ds_v', '150'); pg.evaluate("salvarDespesa(FIN[FIN.length-1].id)")
    checar(J('V2R.fin.os[3].custoPecas') == 150, 'corrigir a conta corrige o custo somado', J('V2R.fin.os[3]'))
    n = J('FIN.length'); aceitar[0] = False; desp(cat='Aluguel', valor='3000', venc='2026-03-10', mes='2026-03'); checar(J('FIN.length') == n, 'despesa igual no mesmo mês pede confirmação'); aceitar[0] = True; X('closeDlg()')
    desp(cat='Água', venc='2026-03-25', mes='2026-03'); checar(not ap()['ok'] and J("FIN[FIN.length-1].semValor") is True, 'despesa sem valor é aceita e deixa o lucro a apurar')
    X("dlgPagar(FIN[FIN.length-1].id)"); pg.fill('#pg_v', '80'); pg.evaluate("salvarPagar(FIN[FIN.length-1].id)"); checar(ap()['ok'] and ap()['liq'] == 4420, 'ao pagar, o valor é informado e o lucro fecha', ap())
    f = ap("{t:'per',ini:new Date(2026,2,1),fim:new Date(2026,2,31)}"); checar(f['liq'] == ap()['liq'], 'período personalizado do mês inteiro = filtro do mês')
    y = ap("{t:'ano',a:2026}"); checar(y['fat'] == 10000, 'filtro do ano'); checar(ap("{t:'mes',m:'2026-02'}")['fat'] == 0, 'outro mês não mistura valores')

    print('== Repetição mensal e parcelas ==')
    zerar(2026, 1, 31); desp(cat='Aluguel', valor='1000', venc='2026-01-31', mes='2026-01', rep='mes')
    L = "FIN.map(function(f){return [f.comp,isoD(f.venc),f.valor]})"
    checar(J(L) == [['2026-01', '2026-01-31', 1000], ['2026-02', '2026-02-28', 1000]], 'gera o mês seguinte; dia 31 vira o último dia', J(L))
    X("V2N.fin.gerar();V2N.fin.gerar()"); checar(J('FIN.length') == 2, 'gerar de novo não duplica')
    X("HOJE=new Date(2026,3,2);V2N.fin.gerar()"); checar(J("FIN.map(function(f){return isoD(f.venc)})") == ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'], 'meses sem abrir o sistema são completados, sem repetir', J(L))
    X("excluirL(FIN.find(function(f){return f.comp==='2026-04'}).id);V2N.fin.gerar()"); checar(not J("FIN.some(function(f){return f.comp==='2026-04'})"), 'mês excluído não volta')
    X("dlgPagar(FIN[0].id)"); pg.evaluate("salvarPagar(FIN[0].id)")
    X("dlgDespesa(FIN.find(function(f){return f.comp==='2026-03'}).id)"); pg.fill('#ds_v', '1200'); pg.select_option('#ds_ap', 'prox'); pg.evaluate("salvarDespesa(FIN.find(function(f){return f.comp==='2026-03'}).id)")
    checar(J("FIN.map(function(f){return [f.comp,f.valor]})") == [['2026-01', 1000], ['2026-02', 1000], ['2026-03', 1200], ['2026-05', 1200]], 'reajuste vale deste mês em diante; o passado não muda', J(L))
    X("dlgPagar(FIN[1].id)"); pg.fill('#pg_v', '400'); pg.evaluate("salvarPagar(FIN[1].id)"); X('V2N.fin.gerar()')
    checar(J("[FIN.filter(function(f){return f.comp==='2026-02'}).length,FIN.reduce(function(t,f){return t+(f.comp==='2026-02'?f.valor:0)},0)]") == [2, 1000], 'pagamento parcial divide a conta sem mudar o total nem gerar outra')
    X("encerrarRec(1);HOJE=new Date(2026,6,1);V2N.fin.gerar()"); checar(not J("FIN.some(function(f){return f.comp>'2026-04'})"), 'despesa encerrada para de ser lançada')
    zerar(); desp(cat='Equipamentos e manutenção', valor='1000', venc='2026-01-31', mes='2026-01', rep='parc', n=3)
    checar(J(L) == [['2026-01', '2026-01-31', 333.33], ['2026-02', '2026-02-28', 333.33], ['2026-03', '2026-03-31', 333.34]], 'parcelas somam o total exato, com os centavos na última', J(L))
    checar(J("V2N.fin.fonte('cat:Equipamentos e manutenção').l.length") == 1, 'cada parcela conta no próprio mês')

    print('== Pagamento dos funcionários ==')
    zerar(); X("FUNC=[{id:1,nome:'Pessoa Um',cargo:'Pintor',adm:new Date(2025,0,1),situ:'Ativo',salario:2000,hist:[],tel:'',cpf:''},{id:2,nome:'Pessoa Dois',cargo:'Pintor',adm:new Date(2025,0,1),situ:'Ativo',salario:1500,hist:[],tel:'',cpf:''},{id:3,nome:'Parceiro',cargo:'Polidor',adm:new Date(2025,0,1),situ:'Ativo',salario:0,tipo:'parceiro',hist:[],tel:'',cpf:''}];nav('despesas');despAba('folha');gerarFolha();gerarFolha()")
    checar(J("FIN.map(function(f){return [f.func,f.valor,f.comp,isoD(f.venc)]})") == [[1, 2000, '2026-03', '2026-04-05'], [2, 1500, '2026-03', '2026-04-05']], 'folha lançada uma vez por funcionário, sem parceiros')
    checar(ap()['desp'] == 3500, 'folha já é despesa da oficina')
    def pagar(i, v, nat=None):
        X(f"dlgPagarFunc({i},'2026-03')");
        if nat: pg.select_option('#pf_n', nat)
        pg.fill('#pf_v', v); pg.evaluate(f"salvarPagarFunc({i},'2026-03',0,0)")
    pagar(1, '500'); a = ap(); checar(a['desp'] == 3500 and a['pagos'] == 500 and J("FIN.filter(function(f){return f.func===1&&!f.pag})[0].valor") == 1500, 'adiantamento: 500 pago, 1500 pendente, despesa total igual', a)
    pagar(1, '1600'); checar(aberto(), 'pagar mais que o salário é recusado (vira extra)'); X('closeDlg()'); pagar(1, '1500'); pagar(1, '200', 'extra')
    a = ap(); checar(a['desp'] == 3700 and a['pagos'] == 2200, 'extra soma à parte', a)
    desp(cat='Pagamento dos funcionários', func=1, valor='2000', mes='2026-03'); checar(aberto() and ap()['desp'] == 3700, 'lançar o mesmo salário pela Central de Despesas é recusado')
    pg.select_option('#ds_f', '*'); pg.evaluate('salvarDespesa(0)'); checar(aberto() and ap()['desp'] == 3700, 'folha inteira por cima da individual é recusada'); X('closeDlg()')
    X("RECIBOS=[{n:1,tipo:'Salário mensal',nome:'Pessoa Dois',ref:'',bruto:1500,desc:0,forma:'PIX',data:new Date(2026,2,18)}];dlgPagarFunc(2,'2026-03',0,1);salvarPagarFunc(2,'2026-03',0,1);dlgPagarFunc(2,'2026-03',0,1);salvarPagarFunc(2,'2026-03',0,1);closeDlg()")
    checar(ap()['desp'] == 3700 and ap()['pagos'] == 3700 and J('finPagoFuncMes()') == 3700, 'recibo já emitido liga ao pagamento uma única vez; RH não soma recibo de novo', ap())
    X("FIN=[{id:1,t:'p',desc:'Folha',cat:'Folha',os:null,valor:3500,venc:HOJE,pag:null,parte:'Equipe'}];render()"); checar(J("V2N.fin.catDe(FIN[0])") == 'Pagamento dos funcionários' and 'já foi lançada em um valor só' in pg.inner_text('#view') and ap()['ok'], 'folha antiga em um valor só é reconhecida e avisada')

    print('== Registros antigos e gravação ==')
    entrar('demo.admin') if False else pg.reload(); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(400)
    v0 = J('VERSAO'); pg.reload(); pg.wait_for_selector('#nav a'); pg.wait_for_timeout(900); checar(J('VERSAO') == v0, 'abrir o sistema sem nada novo a lançar não grava')
    antes = J("DEMO.banco().docs.restrito"); X("nav('fin');nav('despesas');nav('dashboard')"); depois = J('separar().restrito')
    checar(all(antes[k] == depois[k] for k in ('FIN', 'osFin', 'CAIXA', 'RECIBOS', 'FUNC', 'V2R')), 'abrir as telas não altera nenhum registro')
    checar(not re.search(r'"(aprovado|custoPecas|pecasSeg|franquia|salario|recebido|rec)":', json.dumps(J('separar().operacional'))), 'valores não vão para o documento que o pátio lê')
    X("var f=FIN.find(function(x){return !x.comp&&x.t==='p'});window.__a=JSON.stringify(f);dlgDespesa(f.id);salvarDespesa(f.id);window.__d=JSON.stringify(f)")
    a, d = J('JSON.parse(__a)'), J('JSON.parse(__d)'); checar(all(d[k] == a[k] for k in ('id', 'desc', 'valor', 'cat', 'venc', 'pag')), 'salvar um lançamento antigo sem mudar nada preserva os dados', (a, d))
    pg.evaluate('garantirSalvo()'); pg.wait_for_timeout(600)
    # dois aparelhos: o segundo gera a mesma despesa do mês com versão velha
    r = J("(function(){V2R.fin.rec.push({id:77,desc:'Teste',cat:'Boletos',valor:10,dia:5,ini:V2N.fin.compDe({venc:HOJE}),fim:null,pulados:[]});V2N.fin.gerar();return FIN.filter(function(f){return f.rec===77}).length})()"); pg.evaluate('(persistir(),garantirSalvo())'); pg.wait_for_timeout(600)
    p2 = ctx.new_page(); p2.goto(BASE); p2.wait_for_selector('#nav a,#lg_u')
    if p2.query_selector('#lg_u'): p2.fill('#lg_u', 'demo.admin'); p2.fill('#lg_s', 'x'); p2.click('#lg_b'); p2.wait_for_selector('#nav a')
    p2.wait_for_timeout(500); r2 = p2.evaluate("FIN.filter(function(f){return f.rec===77}).length"); checar(r2 == r == 2, 'outro aparelho encontra a despesa do mês pronta, sem gerar outra', (r, r2, p2.evaluate('VERSAO'), J('VERSAO'))); p2.close()

    print('== Indicadores clicáveis ==')
    X("nav('dashboard')")
    ruins = []
    for per in ("mes", "ano"):
        X(f"finPer('{per}')")
        for k in J("Array.prototype.map.call(document.querySelectorAll('#view .kpi[data-k]'),function(e){return e.dataset.k})"):
            kv = pg.inner_text(f'#view .kpi[data-k="{k}"] >> nth=0'); X(f"finFonte('{k}')"); tot = J("$('fonteTot')?+$('fonteTot').dataset.v:0"); br = pg.evaluate('brl(%r)' % tot); X('closeDlg()')
            if br.replace('\xa0', ' ') not in kv.replace('\xa0', ' '): ruins.append((per, k, kv, br))
    checar(not ruins, 'todo indicador abre a lista e o total da lista é igual ao indicador (mês e ano)', ruins)
    checar(J("Array.prototype.every.call(document.querySelectorAll('#view .kpi'),function(e){return !!e.getAttribute('onclick')})"), 'todos os indicadores do painel são clicáveis')
    X("finPer('mes')"); checar(J("Array.prototype.reduce.call(document.querySelectorAll('.fcat button b'),function(t,e){return t+Math.round(parseFloat(e.textContent.replace(/[^0-9,]/g,'').replace(',','.'))*100)},0)") == round(ap()['desp'] * 100), 'categorias somam o total de despesas')
    checar(pg.locator('#view .fvc').count() == 2 and pg.locator('#view .fcat').count() == 1, 'gráficos de faturamento, despesas, lucro, caixa e categorias')

    print('== Anexos ==')
    X("nav('despesas')"); fid = J("FIN.find(function(f){return f.t==='p'}).id"); X(f'dlgDespesa({fid})'); pg.set_input_files('#ds_a', {'name': 'boleto março.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 teste'}, ) if pg.is_visible('#ds_a') else (pg.click('#dlgBox details summary'), pg.set_input_files('#ds_a', {'name': 'boleto março.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 teste'}))
    pg.evaluate(f'salvarDespesa({fid})'); pg.wait_for_function(f"(FIN.find(function(f){{return f.id==={fid}}}).anexos||[]).length===1"); checar(J(f"FIN.find(function(f){{return f.id==={fid}}}).anexos[0].n") == 'boleto março.pdf', 'boleto anexado à despesa')
    X(f'dlgDespesa({fid})'); pg.wait_for_timeout(100); pg.evaluate(f'tirarAnexo({fid},0)'); pg.wait_for_function(f"FIN.find(function(f){{return f.id==={fid}}}).anexos.length===0"); checar(True, 'anexo removido'); X('closeDlg()')

    print('== Telas ==')
    X("var c=document.createElement('style');c.textContent='.toast{display:none!important}*{animation:none!important;transition:none!important}';document.head.append(c)")
    for w, h in ((1366, 800), (390, 844), (360, 740)):
        pg.set_viewport_size({'width': w, 'height': h}); ruins = []
        def largo(n):
            x = J("[document.documentElement.scrollWidth,innerWidth,Array.prototype.filter.call(document.querySelectorAll('#dlg.on .mb,#mdl.on .mb'),function(e){return e.scrollWidth>e.clientWidth+1}).length]")
            if x[0] > x[1] + 1 or x[2]: ruins.append((n, x))
        X("nav('dashboard')"); pg.wait_for_timeout(50); largo('painel'); X("document.getElementById('secFin').scrollIntoView()"); pg.screenshot(path=f'{OUT}/fin_painel_{w}.png')
        for t in ('resumo', 'veic', 'rec', 'fluxo', 'lucro', 'pend'):
            X(f"finTab='{t}';nav('fin')"); largo(t)
            if t in ('veic', 'pend', 'lucro'): pg.screenshot(path=f'{OUT}/fin_{t}_{w}.png')
        for t in ('contas', 'folha', 'rec'): X(f"nav('despesas');despAba('{t}')"); largo(t); pg.screenshot(path=f'{OUT}/desp_{t}_{w}.png')
        X('dlgDespesa()'); largo('despesa'); pg.screenshot(path=f'{OUT}/desp_form_{w}.png'); X('dlgOrc(1005)'); largo('orc'); pg.screenshot(path=f'{OUT}/orc_form_{w}.png'); X('closeDlg();openOS(1005)'); largo('ficha'); X("document.getElementById('fichaFin').scrollIntoView()"); pg.screenshot(path=f'{OUT}/orc_ficha_{w}.png'); X('closeModal()')
        checar(not ruins, f'{w}px: nada passa da largura da tela', ruins)
    X("nav('fin')"); checar('Desenvolvido por Gustavo Ferreira' in pg.inner_text('body'), 'rodapé presente')

    print('== Pátio ==')
    c2 = nav.new_context(locale='pt-BR'); c2.route('**/*', lambda r: r.continue_() if r.request.url.startswith(LOCAL) else r.abort()); pt = c2.new_page(); pt.goto(BASE); pt.wait_for_selector('#lg_u'); pt.fill('#lg_u', 'demo.patio'); pt.fill('#lg_s', 'x'); pt.click('#lg_b'); pt.wait_for_selector('#nav a')
    pt.evaluate("nav('despesas')"); t = pt.inner_text('body'); checar('Despesas' not in t and 'R$' not in t, 'pátio não vê Despesas nem valores')
    checar(pt.evaluate("!FIN.length&&!V2R.fin"), 'pátio não recebe os dados financeiros'); pt.evaluate("dlgDespesa();finFonte('fat')"); checar(pt.evaluate("!$('dlg').classList.contains('on')"), 'pátio não abre formulários financeiros')
    checar(pt.evaluate("sb.storage.from('financeiro').upload('despesa/x/a.pdf',new Blob(['x'])).then(function(r){return !!r.error})"), 'pátio não envia anexos')
    checar(not erros, 'nenhum erro de JavaScript', erros[:4]); nav.close()
print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas')
for f in FALHAS: print(' -', f)
sys.exit(1 if FALHAS else 0)
