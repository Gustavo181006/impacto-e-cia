"""Testes da estabilização da 2.0 (problemas apontados na avaliação externa), na DEMONSTRAÇÃO (banco simulado).
1. Impedimento total no pátio (OS 1009): sem Iniciar/Concluir na tela, "Aguardando resolução" com motivo genérico,
   recusa também chamando a API direto, liberadas primeiro, escritório/terminal/planejamento com a mesma regra, exceção.
2. Impedimento parcial e dependências (OS 1008): "Troca de lanterna" é montagem (não lanternagem), um serviço por
   atividade, só o que depende da peça fica parado, polimento/lavagem final só depois do serviço anterior.
3. Capacidade: atividade sem estimativa não vale zero hora; saldo provisório não aparece como garantido.
4. Painel da TV: primeiro acesso, publicação após planejamento, atualização, Sair, queda e volta da conexão.
5. Levantamento: implantação 21/12/2026, carro antigo não é entrada nova, carro sem atividade pede avaliação.
6. Cenário de equipe reduzida (nomes fictícios): sem dupla alocação e sobrecarga na pintura sem tirar a lanternagem.
7. Módulos: sem configuração, só a fase 1 aparece.
O que só um banco de homologação confirma (SQL real, RLS) está em DESENVOLVIMENTO.md.
Rode:  python3 demo/gerar_demo.py && python3 testes/teste_estabilizacao.py"""
import functools, http.server, json, os, re, socketserver, tempfile, threading
from playwright.sync_api import sync_playwright

SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'site')
OUT = tempfile.gettempdir()

class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.daemon_threads = True
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=SITE)); PORTA = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
LOCAL = f'http://127.0.0.1:{PORTA}'
BASE = LOCAL + '/demo/sistema/'

FALHAS, OKS, EXTERNOS = [], [], []
def checar(cond, nome):
    (OKS if cond else FALHAS).append(nome); print(('  OK  ' if cond else '  FALHOU ') + nome)

# a migração pendente usa a mesma lista de motivos e bloqueia iniciar e concluir
SQL = open(os.path.join(SITE, '..', 'supabase', 'pendentes', '20261222090000_impedimentos_patio.sql'), encoding='utf-8').read()
checar(SQL.count("privado.impedimento_tarefa(t.id)") == 2 and "errcode = 'P0423'" in SQL, 'migração: iniciar_tarefa e concluir_tarefa consultam o impedimento')
checar("'desc'" not in SQL and 'motivo_patio' in SQL, 'migração: pátio recebe só motivo da lista fechada (sem descrição livre)')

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
    pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and 'Failed to fetch' not in m.text and erros.append('console: ' + m.text))
    pg.on('dialog', lambda d: d.accept())

    def entrar(u):
        pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.fill('#lg_u', u); pg.fill('#lg_s', 'x'); pg.click('#lg_b')
        pg.wait_for_selector('#tv .tv-top' if u == 'demo.painel' else '#nav a', timeout=10000); pg.wait_for_timeout(600)
    def sair():
        pg.evaluate('sair()'); pg.wait_for_selector('#lg_u', timeout=10000)
    def J(js): return json.loads(pg.evaluate('JSON.stringify(' + js + ')'))
    def A(js): return pg.evaluate(js)  # promessas (rpc)
    def osp(i): return A(f"sb.from('os_patio').select('*').then(function(r){{return (r.data||[]).find(function(o){{return o.id==={i}}})}})")

    pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.evaluate('DEMO.restaurar()')

    print('== 1. Impedimento total no pátio (OS 1009) ==')
    entrar('demo.patio')
    cards = J("""Array.prototype.map.call(document.querySelectorAll('.tcard'),function(c){return {txt:c.innerText,imp:c.classList.contains('imp'),
      ini:!!Array.prototype.some.call(c.querySelectorAll('button'),function(b){return /Iniciar|Concluir|Pegar/.test(b.innerText)})}})""")
    kwid = [c for c in cards if 'OS 1009' in c['txt']]
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(200); pg.screenshot(path=os.path.join(OUT, 'estab-patio.png'), full_page=True); pg.set_viewport_size({'width': 1366, 'height': 768})
    checar(kwid and all(c['imp'] and not c['ini'] for c in kwid), 'pátio: OS 1009 sem botões Iniciar/Concluir')
    checar(kwid and all('Aguardando resolução' in c['txt'] and 'Aguardando cliente' in c['txt'] for c in kwid), 'pátio: mostra "Aguardando resolução" e o motivo')
    checar(kwid and not any(re.search(r'decide|troca ou repara|Sérgio|Paula|R\$', c['txt']) for c in kwid), 'pátio: motivo sem descrição livre, nomes ou valores')
    ordem = [c['imp'] for c in cards if 'Livres para' not in c['txt']]
    checar(ordem == sorted(ordem), 'pátio: tarefas liberadas aparecem antes das impedidas')
    hilux = [c for c in cards if 'OS 1008' in c['txt']]
    checar(hilux and all(not c['imp'] and c['ini'] for c in hilux), 'pátio: pintura da Hilux (independente da lanterna) continua liberada')
    t1009 = J("TAR.lista.filter(function(t){return t.os_id===1009&&t.situacao!=='concluida'&&t.responsavel===USUARIO.id}).map(function(t){return t.id})")
    errI = A(f"sb.rpc('iniciar_tarefa',{{p_tarefa:{t1009[0]}}}).then(function(r){{return r.error&&r.error.message}})") if t1009 else None
    errC = A(f"sb.rpc('concluir_tarefa',{{p_tarefa:{t1009[0]}}}).then(function(r){{return r.error&&r.error.message}})") if t1009 else None
    checar(bool(errI) and 'Aguardando resolução' in errI, 'API: iniciar tarefa impedida é recusado mesmo chamando direto')
    checar(bool(errC) and 'Aguardando resolução' in errC, 'API: concluir tarefa impedida é recusado mesmo chamando direto')
    checar(J(f"TAR.lista.find(function(t){{return t.id==={t1009[0] if t1009 else 0}}})||{{}}").get('situacao') == 'pendente', 'API: a tarefa continua pendente depois da recusa')
    o9 = osp(1009); o8 = osp(1008)
    checar(o9 and o9.get('impedimento') == 'Aguardando cliente' and 'decide' not in json.dumps(o9, ensure_ascii=False), 'os_patio: motivo genérico, sem a descrição da pendência')
    concl = A("sb.from('os_tarefas').select('*').then(function(r){return r.data.filter(function(t){return t.os_id===1009&&t.situacao==='concluida'}).length})")
    checar(concl >= 1, 'tarefas já concluídas da OS 1009 continuam concluídas (histórico preservado)')
    sair()

    print('== 2. Impedimento parcial e dependências (OS 1008) ==')
    entrar('demo.admin')
    tipos = J("[V2N.tipoDe('Troca de lanterna'),V2N.tipoDe('Lanternagem caçamba'),V2N.tipoDe('Lavagem intermediária'),V2N.tipoDe('Lavagem final'),V2N.tipoDe('Troca de farol')]")
    checar(tipos == ['montagem', 'lanternagem', 'lavagem', 'higienizacao', 'montagem'], '"lanterna"/"farol" são montagem; lavagem intermediária ≠ lavagem final')
    h = J("""V2N.atividadesDaOS(1008).filter(function(a){return !a.virtual}).map(function(a){return {id:a.id,tipo:a.tipo,desc:a.desc,s:V2N.situAtividade(a),imp:V2N.impedimentos(a).length,tarefa:a.tarefa||null}})""")
    checar(not any(';' in (a['desc'] or '') for a in h), 'Hilux: nenhuma atividade agrupa serviços diferentes')
    lan = [a for a in h if a['desc'] == 'Troca de lanterna']; lt = [a for a in h if a['tipo'] == 'lanternagem']
    checar(lan and lan[0]['tipo'] == 'montagem' and lan[0]['s'] == 'resolucao', 'Hilux: "Troca de lanterna" é montagem e aguarda resolução (peça)')
    checar(lt and lt[0]['imp'] == 0, 'Hilux: lanternagem da caçamba segue liberada')
    pl = J("""(function(){var d=V2N.proximoDiaUtil(new Date(HOJE));var s=sugerirPlanejamento(d,false);return s.itens.map(function(i){var a=V2N.getA(i.ativ);return {d:a.desc,tipo:a.tipo,imp:V2N.impedimentos(a).length,s:V2N.situAtividade(a)}})})()""")
    checar(pl and not any(re.search(r'\blanterna\b', (x['d'] or '').lower()) and x['tipo'] != 'montagem' or ';' in (x['d'] or '') for x in pl), 'planejamento: não sugere "Lanternagem — …; Troca de lanterna"')
    checar(pl and all(x['imp'] == 0 for x in pl), 'planejamento: nenhuma atividade impedida (total ou parcial)')
    checar(pl and all(x['s'] not in ('anterior', 'resolucao', 'avaliacao') for x in pl), 'planejamento: nada que aguarda serviço anterior')
    # escritório e terminal: mesma regra
    kid = J("V2N.atividadesDaOS(1009).filter(function(a){return !a.virtual&&V2N.situExec(a)==='pendente'})[0].id")
    r = J(f"atividadeAcao({kid},'iniciar')"); checar(r is False and J(f"V2N.getA({kid}).situ") == 'pendente', 'escritório: atividade impedida não inicia')
    pg.evaluate("nav('terminal')"); pg.wait_for_timeout(200)
    term = J("Array.prototype.map.call(document.querySelectorAll('.tcard'),function(c){return {t:c.innerText,b:Array.prototype.map.call(c.querySelectorAll('button'),function(b){return b.innerText})}})")
    checar(all(not ('OS 1009' in c['t'] and any(x in ('Iniciar', 'Concluir') for x in c['b'])) for c in term), 'terminal: OS 1009 sem Iniciar/Concluir')
    # serviços novos: uma atividade por serviço; peça citada liga a atividade à peça
    nova = J("""(function(){var o=mkOS({id:1901,cliente:'Cliente Teste',tel:'',veiculo:'Carro Teste 2020',placa:'TST1A23',cor:'Azul',origem:'Particular',etapa:2,entrada:new Date(HOJE),previsao:null,
      sol:['Lanternagem da porta','Troca de farol','Pintura da porta']});o.pecas=[{cod:'—',nome:'Farol direito',qtd:1,origem:'Oficina',chegou:false}];OS.push(o);gerarAtividades(1901);
      return V2N.atividadesDaOS(1901).map(function(a){return {tipo:a.tipo,desc:a.desc,pecas:a.pecas||null,s:V2N.situAtividade(a),imp:V2N.impedimentos(a).map(function(i){return i.txt})}})})()""")
    far = [a for a in nova if a['desc'] == 'Troca de farol']
    checar(len([a for a in nova if a['desc'] in ('Lanternagem da porta', 'Troca de farol', 'Pintura da porta')]) == 3, 'gerar atividades: uma por serviço pedido')
    checar(far and far[0]['tipo'] == 'montagem' and far[0]['pecas'] == ['Farol direito'] and far[0]['s'] == 'resolucao', 'gerar atividades: troca de farol ligada à peça e aguardando')
    checar(any(a['tipo'] == 'lanternagem' and not a['imp'] for a in nova), 'gerar atividades: lanternagem independente não fica impedida pela peça')
    fin = J("""(function(){return V2N.atividadesDaOS(1901).filter(function(a){return V2N.FINAIS[a.tipo]}).map(function(a){return V2N.situAtividade(a)})})()""")
    checar(fin and all(s == 'anterior' for s in fin), 'lavagem final aguarda o serviço anterior')
    pol = J("""(function(){var o=mkOS({id:1902,cliente:'Cliente Teste',tel:'',veiculo:'Carro Teste 2021',placa:'TST2B34',cor:'Preto',origem:'Particular',etapa:3,entrada:new Date(HOJE),previsao:null,sol:['Polimento geral']});
      OS.push(o);var a=criarAtividade(o,{tipo:'polimento',desc:'Polimento geral'});var s1=V2N.situAtividade(a);a.excecao={motivo:'Teste',quem:'Teste',dt:new Date()};var s2=V2N.situAtividade(a);return [s1,s2]})()""")
    checar(pol[0] == 'anterior', 'polimento sem serviço anterior registrado não é liberado antes da pintura (etapa)')
    checar(pol[1] != 'anterior', 'exceção registrada pelo administrador libera a atividade')
    # exceção chega ao pátio (tarefa liberada)
    tid = lan[0]['tarefa'] if lan else None
    pg.evaluate(f"(function(){{var a=V2N.getA({lan[0]['id'] if lan else 0});a.excecao={{motivo:'Lanterna provisória aprovada',quem:'Teste',dt:new Date()}};refresh()}})()"); pg.wait_for_timeout(900)
    pg.evaluate('garantirSalvo()'); pg.wait_for_timeout(400)
    o8 = osp(1008)
    checar(tid and not any(x.get('id') == tid and x.get('motivo') for x in (o8 or {}).get('tarefas_impedidas', [])) and not (o8 or {}).get('impedimento'), 'exceção registrada libera a tarefa do pátio')
    pg.evaluate(f"(function(){{var a=V2N.getA({lan[0]['id'] if lan else 0});a.excecao=null;refresh()}})()"); pg.wait_for_timeout(900)
    pg.evaluate('garantirSalvo()'); pg.wait_for_timeout(400)
    o8 = osp(1008)
    checar(tid and any(x.get('id') == tid and x.get('motivo') == 'Aguardando peça' for x in (o8 or {}).get('tarefas_impedidas', [])), 'sem exceção, a troca da lanterna volta a aguardar a peça no pátio')

    print('== 3. Capacidade com atividade sem estimativa ==')
    cap = J("""(function(){var d=V2N.proximoDiaUtil(new Date(HOJE));var f=V2N.funcAtivos().find(function(x){return x.principal&&x.tipo!=='parceiro'&&V2N.horasDisponiveis(x,d)===8.5});
      var as=V2.ativ.filter(function(a){return V2N.situExec(a)==='pendente'}).slice(0,2);as[0].estH=5;as[1].estH=null;
      V2.plano[isoD(d)]={itens:[{func:f.id,ativ:as[0].id,papel:'atual',horas:5},{func:f.id,ativ:as[1].id,papel:'proxima',horas:null}],naoAlocadas:[],gerado:new Date(),aprovado:null,fech:{}};
      planoDia(isoD(d));nav('plano');var c=Array.prototype.find.call(document.querySelectorAll('.pl-func'),function(x){return x.innerText.indexOf(f.nome)>=0});
      return {card:c?c.innerText:'',kpis:document.querySelector('.kpis').innerText}})()""")
    checar('saldo provisório 3,5 h' in cap['card'] and 'incerto' in cap['card'], 'cartão: 8,5 h − 5 h com 1 sem estimativa = saldo provisório, marcado como incerto')
    checar('restante' not in cap['card'] and 'confirmado' not in cap['card'], 'cartão: não apresenta 3,5 h como restante garantido')
    checar('Saldo provisório' in cap['kpis'] and 'Disponibilidade confirmada' not in cap['kpis'] and 'Sem estimativa' in cap['kpis'] and 'Disponível antes do planejamento' in cap['kpis'],
           'resumo: teórica, disponível antes, planejado com estimativa, sem estimativa e saldo provisório separados')
    un = J("""(function(){var d=V2N.proximoDiaUtil(new Date(HOJE));var s=sugerirPlanejamento(d,false),ruim=[];var por={};
      s.itens.forEach(function(i){(por[i.func]=por[i.func]||[]).push(i)});
      Object.keys(por).forEach(function(k){var l=por[k],inc=false;l.forEach(function(i){if(i.papel==='alternativa')return;if(inc)ruim.push(i);if(i.horas==null)inc=true})});return ruim.length})()""")
    checar(un == 0, 'sugestão: depois de uma atividade sem estimativa, a pessoa só recebe alternativas')
    pg.screenshot(path=os.path.join(OUT, 'estab-capacidade.png'), full_page=False)

    print('== 5. Levantamento e implantação ==')
    impl = J("(function(){var v=V2.cfg.implantacao;delete V2.cfg.implantacao;var r=isoD(V2N.implantacao());V2.cfg.implantacao=v;return r})()")
    checar(impl == '2026-12-21', 'data de implantação padrão: 21/12/2026 (configurável)')
    pg.evaluate("nav('levantamento')"); pg.wait_for_timeout(150)
    antes = J("OS.filter(FILTROS.oficina.fn).length")
    ent0 = J("OS.filter(function(o){return o.entrada&&o.entrada>=new Date(HOJE.getFullYear(),HOJE.getMonth(),1)}).length")
    pg.fill('#lv_pla', 'LEV9Z99'); pg.fill('#lv_vei', 'Carro Antigo 2015'); pg.select_option('#lv_et', '2'); pg.click('text=Salvar e cadastrar próximo'); pg.wait_for_timeout(300)
    novo = J("(function(){var o=OS.find(function(x){return x.placa==='LEV9Z99'});return {ent:o.entrada,pre:o.preImpl,s:V2N.situOS(o).k,disp:FILTROS.disponiveis.fn(o),sem:FILTROS.semplano.fn(o)}})()")
    ent1 = J("OS.filter(function(o){return o.entrada&&o.entrada>=new Date(HOJE.getFullYear(),HOJE.getMonth(),1)}).length")
    checar(novo['ent'] is None and novo['pre'] and ent1 == ent0, 'carro anterior à implantação não vira entrada nova')
    checar(novo['s'] == 'avaliacao' and not novo['disp'] and novo['sem'], 'carro sem atividades: "Aguardando avaliação", não "disponível"')
    checar(J("OS.filter(FILTROS.oficina.fn).length") == antes + 1, 'carro do levantamento conta como presente na oficina')

    print('== 7. Ativação gradual (módulos) ==')
    mods = J("(function(){var m=V2.cfg.modulos;delete V2.cfg.modulos;render();var menu=Array.prototype.map.call(document.querySelectorAll('#nav a'),function(a){return a.getAttribute('onclick')});nav('plano');var t=document.getElementById('view').innerText;nav('indicadores');var ind=document.getElementById('view').innerText;V2.cfg.modulos=m;render();return {menu:menu.join(' '),plano:t,ind:ind}})()")
    checar(all(f"'{p}'" in mods['menu'] for p in ['producao', 'kanban', 'resolucao', 'levantamento', 'indicadores']), 'fase 1 sempre ligada: Central, Quadro, Aguardando resolução, Levantamento, Indicadores')
    checar(not any(f"'{p}'" in mods['menu'] for p in ['plano', 'cabine', 'qualidade', 'tv', 'encerramento', 'parceiros']), 'sem configuração, módulos da fase 2 ficam fora do menu')
    checar('desligado' in mods['plano'] and 'Indicadores básicos' in mods['ind'] and 'Financeiro' not in mods['ind'], 'tela desligada avisa; indicadores ficam só nos básicos')

    print('== 6. Cenário de equipe reduzida (fictício) ==')
    cen = J("""(function(){
      var jor=V2N.horasJornada(V2N.jornadaPadrao());
      FUNC=[{id:201,nome:'Profissional A',situ:'Ativo',tipo:'interno',principal:'lanternagem',comps:['preparacao','pintura']},
            {id:202,nome:'Profissional B',situ:'Ativo',tipo:'interno',principal:'pintura',comps:['preparacao']},
            {id:203,nome:'Profissional C',situ:'Ativo',tipo:'interno',principal:'montagem',comps:['desmontagem']},
            {id:204,nome:'Profissional D',situ:'Ativo',tipo:'interno',principal:'higienizacao',comps:['lavagem','lixamento']},
            {id:205,nome:'Polidor Externo E',situ:'Ativo',tipo:'parceiro',principal:'polimento',comps:[]},
            {id:206,nome:'Administrativo F',situ:'Ativo',tipo:'interno'},{id:207,nome:'Administrativo G',situ:'Ativo',tipo:'interno'}];
      OS.forEach(function(o){if(emProducao(o))o.comercial={situ:'recusado',dt:new Date()}});V2.ativ=[];V2.pend=[];V2.cabine=[];V2.agParc=[];
      var d=V2N.proximoDiaUtil(new Date(HOJE));
      function carro(id,serv){var o=mkOS({id:id,cliente:'Cliente',tel:'',veiculo:'Carro '+id,placa:'CEN'+id,cor:'Branco',origem:'Particular',etapa:2,entrada:new Date(HOJE),previsao:null,sol:[]});OS.push(o);
        serv.forEach(function(s){criarAtividade(o,{tipo:s[0],desc:s[0],estH:s[1]})})}
      carro(3001,[['lanternagem',4]]);carro(3002,[['lanternagem',4]]);carro(3003,[['pintura',5]]);carro(3004,[['pintura',5]]);carro(3005,[['pintura',5]]);carro(3006,[['pintura',5]]);
      carro(3007,[['montagem',2]]);carro(3008,[['lavagem',1]]);
      var s=sugerirPlanejamento(d,false),por={},dup={},atual={};
      s.itens.forEach(function(i){var a=V2N.getA(i.ativ);dup[i.ativ]=(dup[i.ativ]||0)+1;if(i.papel==='atual')atual[i.func]=(atual[i.func]||0)+1;
        if(i.papel!=='alternativa')(por[i.func]=por[i.func]||[]).push({tipo:a.tipo,h:i.horas})});
      var carga=cargaPorSetor(d),pin=carga.find(function(x){return x.tipo==='pintura'}),lan=carga.find(function(x){return x.tipo==='lanternagem'});
      var h={};Object.keys(por).forEach(function(k){h[k]=por[k].reduce(function(t,x){return t+(x.h||0)},0)});
      planoDia(isoD(d));V2.plano[isoD(d)]={itens:s.itens,naoAlocadas:[],gerado:new Date(),aprovado:null,fech:{}};nav('plano');
      return {jor:jor,A:por[201]||[],B:por[202]||[],dup:Object.keys(dup).filter(function(k){return dup[k]>1}).length,atual2:Object.keys(atual).filter(function(k){return atual[k]>1}).length,
        pin:pin,lan:lan,h:h,tela:document.getElementById('view').innerText,adm:s.itens.filter(function(i){return i.func>=206}).length}})()""")
    checar(cen['jor'] == 8.5, 'jornada de 8h30 por dia')
    checar(cen['dup'] == 0 and cen['atual2'] == 0, 'nenhuma atividade alocada duas vezes; ninguém com duas atividades atuais')
    checar(cen['A'] and all(x['tipo'] == 'lanternagem' for x in cen['A']), 'o lanterneiro que também pinta fica na lanternagem (não é puxado para a pintura)')
    checar(all(v <= 8.5 for v in cen['h'].values()), 'ninguém com mais horas planejadas que a jornada')
    checar(cen['pin'] and cen['pin']['sobrecarga'] and cen['pin']['est'] == 20 and cen['pin']['cap'] == 8.5, 'sobrecarga na pintura identificada (20 h para 8,5 h do único pintor)')
    checar(cen['lan'] and not cen['lan']['sobrecarga'], 'lanternagem sem sobrecarga (não é comprometida)')
    checar('Sobrecarga por setor' in cen['tela'] and 'Pintura' in cen['tela'], 'tela do planejamento mostra a sobrecarga na pintura')
    checar(cen['adm'] == 0, 'profissionais administrativos não entram no planejamento da produção')
    pg.screenshot(path=os.path.join(OUT, 'estab-equipe-reduzida.png'), full_page=False)
    sair()

    print('== 4. Painel da TV ==')
    pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.evaluate('DEMO.restaurar()')
    entrar('demo.painel'); pg.wait_for_timeout(500)
    tv = pg.inner_text('#tv')
    checar('Aguardando a primeira publicação' not in tv and 'OS 10' in tv, 'primeiro acesso do painel: mostra os veículos (publicação simulada da demonstração)')
    checar('publicação simulada' in tv, 'painel avisa que a publicação é simulada na demonstração')
    pg.click('.tv-sair'); pg.wait_for_selector('#lg_u', timeout=10000)
    checar(J("document.body.classList.contains('modo-tv')") is False, 'botão Sair do painel volta para a tela de entrada')
    entrar('demo.admin')
    pg.evaluate("nav('plano')"); pg.click('button:has-text("Sugerir planejamento")'); pg.wait_for_timeout(300); pg.click('button:has-text("Aprovar planejamento")'); pg.wait_for_timeout(200)
    aprovado = J("(function(){var p=V2.plano[isoD(new Date(HOJE))]||V2.plano[Object.keys(V2.plano)[0]];return !!(p&&p.aprovado)})()")
    checar(aprovado, 'administrador gera e aprova o planejamento')
    # muda uma atividade: alguém conclui o serviço atual (sem impedimento)
    lig = J("""(function(){var a=V2.ativ.find(function(x){return x.resp&&V2N.situExec(x)==='execucao'&&V2N.noPatio(x)});return a?{r:atividadeAcao(a.id,'concluir'),s:V2N.situExec(a)}:null})()""")
    checar(lig and lig['r'] is False and lig['s'] == 'execucao', 'escritório não conclui pelo funcionário uma tarefa registrada no celular do pátio')
    mud = J("""(function(){var ocup=V2N.contexto().ocupados,par=null;
      V2.ativ.some(function(a){var s=V2N.situAtividade(a);if((s!=='disponivel'&&s!=='fila')||V2N.noPatio(a))return false;
        var f=V2N.funcAtivos().find(function(f){return f.tipo!=='parceiro'&&V2N.podeFazer(f,a.tipo)&&!ocup[f.id]});if(f)par={a:a,f:f};return !!f});
      if(!par)return null;par.a.resp=par.f.id;atividadeAcao(par.a.id,'iniciar');return {nome:V2N.primeiroNome(par.f.id),os:par.a.os,s:V2N.situExec(par.a)}})()""")
    pg.evaluate("nav('tv')"); pg.click('button:has-text("Publicar agora")'); pg.wait_for_timeout(600)
    checar('Painel publicado' in pg.inner_text('body') or J("!!V2.cfg.tvPublicar"), 'publicação para o painel')
    sair(); entrar('demo.painel'); pg.wait_for_timeout(400)
    tv = pg.inner_text('#tv')
    checar('publicação simulada' not in tv, 'painel mostra a publicação real do escritório (não a simulada)')
    linha = J(f"(function(){{var l=Array.prototype.find.call(document.querySelectorAll('.tv-pessoa'),function(x){{return x.querySelector('b').innerText==='{mud['nome'] if mud else '-'}'}});return l?l.innerText:''}})()")
    checar(mud and mud['s'] == 'execucao' and f"OS {mud['os']}" in linha, 'painel atualiza depois que uma atividade começa (pessoa aparece no novo serviço)')
    # conexão cai e volta
    ctx.set_offline(True); pg.evaluate('TV_TEMPOS.semConexao=0'); pg.evaluate('tvAtualizarAgora()'); pg.wait_for_timeout(400)
    tv = pg.inner_text('#tv')
    checar('Sem conexão' in tv and 'OS 10' in tv, 'sem internet: avisa "sem conexão" e mantém os últimos dados')
    ctx.set_offline(False); pg.wait_for_timeout(800)
    checar('Sem conexão' not in pg.inner_text('#tv'), 'internet volta: o aviso some sozinho')
    pg.screenshot(path=os.path.join(OUT, 'estab-tv.png'))
    pg.click('.tv-sair'); pg.wait_for_selector('#lg_u', timeout=10000)

    checar(not erros, 'sem erros de JavaScript' + (f': {erros[:3]}' if erros else ''))
    checar(not EXTERNOS, 'nada saiu do computador' + (f': {EXTERNOS[:3]}' if EXTERNOS else ''))
    nav.close()

print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas')
for f in FALHAS: print(' - ', f)
