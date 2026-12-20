"""Testes do registro pelo escritório (a produção não depende do celular dos funcionários), na DEMONSTRAÇÃO (banco simulado).
- O administrador conclui, inicia, registra conclusão parcial, corrige e reatribui tarefas iniciadas pelo pátio.
- O histórico separa quem executou, quem registrou, hora da execução, hora do registro, origem e justificativa.
- Impedimentos continuam valendo; o pátio não lê justificativas nem chama a função do escritório.
- Fila offline: um registro antigo do celular não sobrescreve uma atualização mais recente do escritório.
- Sincronização com o pátio e o painel da TV; cenário de equipe reduzida; três perfis; dados isolados.
Rode:  python3 demo/gerar_demo.py && python3 testes/teste_registro_escritorio.py"""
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

SQL = open(os.path.join(SITE, '..', 'supabase', 'pendentes', '20261223090000_registro_escritorio.sql'), encoding='utf-8').read()
checar('perform privado.exigir_admin()' in SQL.split('registrar_tarefa_escritorio(')[1], 'migração: registro do escritório só para administrador')
checar(SQL.count('privado.registro_superado(t.id, p_quando)') == 2 and "errcode = 'P0410'" in SQL, 'migração: pátio recusa registro antigo da fila (P0410)')
checar(re.search(r"on public\.os_tarefa_justificativas for select to authenticated\s+using \(\(select public\.meu_papel\(\)\) = 'admin'\)", SQL) is not None and 'enable row level security' in SQL.split('os_tarefa_justificativas_os')[1][:200], 'migração: justificativas só o administrador lê')
checar(SQL.split('registrar_tarefa_escritorio(')[1].count('privado.impedimento_tarefa(t.id)') == 1, 'migração: registro do escritório respeita impedimentos')
checar('drop table' not in SQL.lower() and 'delete from' not in SQL.lower(), 'migração: não apaga dados')
REV = open(os.path.join(SITE, '..', 'supabase', 'pendentes', '20261223090000_registro_escritorio_reverter.sql'), encoding='utf-8').read()
checar('drop table' not in REV.lower() and 'drop column' not in REV.lower(), 'reversão: mantém colunas, eventos e justificativas (sem perda)')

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
    def A(js): return pg.evaluate(js)
    def tarefa(i): return A(f"sb.from('os_tarefas').select('*').then(function(r){{return (r.data||[]).find(function(t){{return t.id==={i}}})||null}})")
    def eventos(i): return A(f"sb.from('os_tarefa_eventos').select('*').then(function(r){{return (r.data||[]).filter(function(e){{return e.tarefa_id==={i}}})}})")
    def reg(args): return A("sb.rpc('registrar_tarefa_escritorio'," + json.dumps(args) + ").then(function(r){return r.error?{erro:r.error.message,code:r.error.code}:{ok:true}})")

    pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.evaluate("DEMO.cenario('completa'); localStorage.removeItem('ic-fila-demo-u-rafael')")

    print('== 1. Escritório conclui tarefa iniciada pelo pátio ==')
    entrar('demo.admin')
    alvo = J("""(function(){var a=V2.ativ.find(function(x){var t=tarefaDeAtividade(x);return t&&t.situacao==='em_andamento'&&t.responsavel==='demo-u-marcos'&&!V2N.impedimentos(x).length});
      return a?{id:a.id,os:a.os,tarefa:a.tarefa}:null})()""")
    checar(alvo is not None, 'há atividade da lanternagem em andamento iniciada pelo pátio')
    r = pg.evaluate(f"Promise.resolve(atividadeAcao({alvo['id']},'concluir'))")
    pg.wait_for_timeout(300)
    t = tarefa(alvo['tarefa']); ev = [e for e in eventos(alvo['tarefa']) if e['tipo'] == 'concluida'][-1]
    checar(r is True and t['situacao'] == 'concluida', 'escritório conclui a tarefa (o banco registra)')
    checar(t['concluida_por'] == 'demo-u-marcos' and t['registrada_por'] == 'demo-u-admin' and t['origem'] == 'escritorio', 'tarefa: executou = funcionário, registrou = administrador, origem = escritório')
    checar(ev['usuario'] == 'demo-u-admin' and ev['executado_por'] == 'demo-u-marcos' and ev['origem'] == 'escritorio' and ev['executado_em'] and ev['criado_em'], 'evento: quem executou, quem registrou, hora da execução e do registro, origem')
    checar(J(f"V2N.situExec(V2N.getA({alvo['id']}))") == 'concluida', 'atividade no escritório acompanha a tarefa (concluída)')
    checar(len([e for e in eventos(alvo['tarefa']) if e['tipo'] == 'iniciada']) >= 1, 'histórico do pátio (início pelo celular) preservado')
    pv = J("projecaoPainel().pessoas")
    checar(not any(p['nome'] == 'Marcos' and p['agora'] and p['agora']['os'] == alvo['os'] for p in pv), 'painel da TV deixa de mostrar o serviço concluído pelo escritório')

    print('== 2. Início em nome do funcionário, hora passada e justificativa ==')
    pend = J("""(function(){var a=V2.ativ.find(function(x){var t=tarefaDeAtividade(x);return t&&t.situacao==='pendente'&&t.responsavel&&!V2N.impedimentos(x).length&&!V2.ativ.some(function(y){var u=tarefaDeAtividade(y);return u&&u.responsavel===t.responsavel&&u.situacao==='em_andamento'})});
      return a?{id:a.id,os:a.os,tarefa:a.tarefa,resp:tarefaDeAtividade(a).responsavel}:null})()""")
    checar(pend is not None, 'há tarefa a fazer, liberada, com responsável livre')
    duas = J("new Date(Date.now()-2*3600e3).toISOString()")
    r1 = reg({'p_tarefa': pend['tarefa'], 'p_acao': 'iniciar', 'p_quando': duas})
    checar('justificativa' in (r1.get('erro') or ''), 'hora passada sem justificativa é recusada')
    pg.evaluate(f"dlgRegistro({pend['id']},'iniciar')"); pg.wait_for_selector('#rg_q')
    pg.fill('#rg_q', J("(function(){var d=new Date(Date.now()-2*3600e3);var z=new Date(d.getTime()-d.getTimezoneOffset()*60000);return z.toISOString().slice(0,16)})()"))
    pg.click('#rg_b'); pg.wait_for_timeout(300)
    checar(tarefa(pend['tarefa'])['situacao'] == 'pendente', 'tela: sem justificativa, nada é registrado')
    pg.fill('#rg_just', 'Funcionário começou cedo; registro feito depois pelo escritório'); pg.click('#rg_b'); pg.wait_for_timeout(500)
    t = tarefa(pend['tarefa']); ev = [e for e in eventos(pend['tarefa']) if e['tipo'] == 'iniciada'][-1]
    checar(t['situacao'] == 'em_andamento' and t['responsavel'] == pend['resp'], 'escritório inicia a atividade em nome do responsável')
    checar(ev['executado_em'] < ev['criado_em'] and (J("new Date('" + ev['criado_em'] + "')-new Date('" + ev['executado_em'] + "')") > 3600e3), 'hora da execução (2 h atrás) separada da hora do registro (agora)')
    js = A(f"sb.from('os_tarefa_justificativas').select('*').then(function(r){{return r.data}})")
    checar(any(j['evento_id'] == ev['id'] and 'cedo' in j['texto'] for j in js), 'justificativa guardada e lida pelo administrador')
    hist = J(f"(function(){{var a=V2N.getA({pend['id']});return a.hist[a.hist.length-1]}})()")
    checar(hist.get('origem') == 'escritorio' and hist.get('just') and hist.get('exec') and hist.get('quem'), 'histórico da atividade: executor, registrante, origem e justificativa')
    pg.evaluate(f"EVT={{}};historicoTarefas({pend['os']})"); pg.wait_for_timeout(300)
    htm = J(f"historicoTarefas({pend['os']})")
    checar('Justificativa: Funcionário começou cedo' in htm and 'registrado ' in htm and 'escritório' in htm, 'histórico da OS mostra hora da execução, hora do registro, origem e justificativa')

    print('== 3. Conclusão parcial, correção e executor externo ==')
    r2 = reg({'p_tarefa': pend['tarefa'], 'p_acao': 'parcial', 'p_progresso': 40})
    t = tarefa(pend['tarefa'])
    checar(r2.get('ok') and t['progresso'] == 40 and t['situacao'] == 'em_andamento', 'conclusão parcial: 40% e continua em andamento')
    r3 = reg({'p_tarefa': pend['tarefa'], 'p_acao': 'corrigir', 'p_justificativa': 'teste'})
    checar('conclusão pode ser corrigido' in (r3.get('erro') or ''), 'só registro concluído pode ser corrigido')
    r4 = reg({'p_tarefa': alvo['tarefa'], 'p_acao': 'corrigir'})
    checar('justificativa' in (r4.get('erro') or ''), 'correção sem justificativa é recusada')
    uma = J("new Date(Date.now()-3600e3).toISOString()")
    r5 = reg({'p_tarefa': alvo['tarefa'], 'p_acao': 'corrigir', 'p_quando': uma, 'p_justificativa': 'Hora informada pelo funcionário'})
    t = tarefa(alvo['tarefa']); ev = [e for e in eventos(alvo['tarefa']) if e['tipo'] == 'corrigida']
    checar(r5.get('ok') and t['concluida_em'] == uma and ev and ev[-1]['detalhe'].startswith('Antes:'), 'correção muda a hora e guarda o valor anterior no histórico')
    checar(len([e for e in eventos(alvo['tarefa']) if e['tipo'] == 'concluida']) >= 1, 'a conclusão original continua no histórico após a correção')
    pol = J("""(function(){var t=TAR.lista.find(function(x){return x.funcao_id===4&&x.situacao!=='concluida'&&!x.responsavel&&!impTarefa(x)});return t?t.id:null})()""")
    if pol:
        r6 = reg({'p_tarefa': pol, 'p_acao': 'concluir', 'p_externo': 'Polidor parceiro'})
        r7 = reg({'p_tarefa': pol, 'p_acao': 'concluir', 'p_externo': 'Polidor parceiro', 'p_justificativa': 'Serviço feito pelo parceiro agendado'})
        tp = tarefa(pol)
        checar('justificativa' in (r6.get('erro') or '') and r7.get('ok') and tp['executor_externo'] == 'Polidor parceiro' and tp['concluida_por'] is None, 'executor externo (parceiro) registrado, com justificativa')
    else:
        checar(False, 'há tarefa de polimento livre para testar executor externo')

    # reatribuir: tarefa do pátio (banco) e atividade só do escritório
    ra = J("""(function(){var a=V2.ativ.find(function(x){var t=tarefaDeAtividade(x);return t&&t.situacao==='pendente'&&TAR.equipe.filter(function(u){return u.papel==='patio'&&u.ativo&&u.funcoes.indexOf(t.funcao_id)>=0}).length>1});
      if(!a)return null;var t=tarefaDeAtividade(a),u=TAR.equipe.find(function(u){return u.papel==='patio'&&u.ativo&&u.funcoes.indexOf(t.funcao_id)>=0&&u.id!==t.responsavel});return {id:a.id,tarefa:t.id,novo:u.id}})()""")
    if ra:
        pg.evaluate(f"dlgReatribuir({ra['id']})"); pg.select_option('#ra_r', ra['novo']); pg.fill('#ra_m', 'Funcionário de folga'); pg.click('button:has-text("Salvar")'); pg.wait_for_timeout(500)
        checar(tarefa(ra['tarefa'])['responsavel'] == ra['novo'] and any(e['tipo'] == 'trocada' and e['detalhe'] == 'Funcionário de folga' for e in eventos(ra['tarefa'])), 'reatribuir: tarefa do pátio muda de responsável, com motivo no histórico')
    else:
        checar(False, 'há tarefa para reatribuir')
    sl = J("V2.ativ.find(function(a){return !a.tarefa&&V2N.situExec(a)==='pendente'&&!V2N.impedimentos(a).length}).id")
    pg.evaluate(f"dlgReatribuir({sl})"); op = J("Array.prototype.map.call(document.querySelectorAll('#ra_r option'),function(o){return o.value}).filter(Boolean)")
    pg.select_option('#ra_r', op[-1]); pg.fill('#ra_m', 'Redistribuição'); pg.click('button:has-text("Salvar")'); pg.wait_for_timeout(300)
    h = J(f"(function(){{var a=V2N.getA({sl});return {{r:a.resp,h:a.hist[a.hist.length-1]}}}})()")
    checar(str(h['r']) == op[-1] and h['h']['txt'].startswith('Reatribuída') and h['h']['just'] == 'Redistribuição', 'reatribuir: atividade do escritório registra responsável e motivo')

    print('== 4. Impedimentos e permissões continuam valendo ==')
    k = J("TAR.lista.find(function(t){return t.os_id===1009&&t.situacao!=='concluida'&&t.responsavel}).id")
    r8 = reg({'p_tarefa': k, 'p_acao': 'concluir', 'p_justificativa': 'teste'})
    checar(r8.get('code') == 'P0423' and tarefa(k)['situacao'] != 'concluida', 'escritório não conclui tarefa com impedimento total (OS 1009)')
    kid = J("V2.ativ.find(function(a){return a.os===1009&&tarefaDeAtividade(a)&&tarefaDeAtividade(a).situacao!=='concluida'}).id")
    checar(J(f"atividadeAcao({kid},'concluir')") is False, 'tela do escritório também recusa (impedimento)')
    rr = J("V2.ativ.filter(function(a){return a.os===1008&&/lanterna\\b/i.test(a.desc||'')}).map(function(a){return a.id})")
    checar(rr and J(f"registrarAtividade({rr[0]},'iniciar',{{executor:null}})") is False, 'impedimento parcial (peça) também vale para o registro do escritório')
    sair()

    print('== 5. Pátio sincronizado; sem justificativas e sem a função do escritório ==')
    entrar('demo.patio')
    tr = tarefa(pend['tarefa']) if pend['resp'] == 'demo-u-rafael' else None
    js = A("sb.from('os_tarefa_justificativas').select('*').then(function(r){return r.data})")
    checar(js == [], 'pátio não lê as justificativas do escritório')
    r9 = reg({'p_tarefa': pend['tarefa'], 'p_acao': 'concluir'})
    checar(r9.get('code') == '42501', 'pátio não consegue usar a função de registro do escritório')
    rafa = J("""(function(){var t=TAR.lista.find(function(x){return x.responsavel===USUARIO.id&&x.situacao==='em_andamento'&&!impTarefa(x)});return t?t.id:null})()""")
    checar(rafa is not None, 'pintor tem uma tarefa em andamento no celular')
    sair()

    print('== 6. Conflito: registro antigo da fila offline x atualização do escritório ==')
    entrar('demo.patio')
    ctx.set_offline(True)
    pg.evaluate(f"acaoTarefa('concluir',{rafa},{{obs:''}})"); pg.wait_for_timeout(300)
    fila = J("FILA")
    checar(len(fila) == 1 and fila[0]['args'].get('p_quando'), 'sem internet: conclusão guardada no celular com a hora da ação')
    pg.evaluate("window.processarFila=function(){}")  # segura o envio até o escritório agir (simula o celular ainda sem sinal)
    ctx.set_offline(False)
    pg.evaluate("Promise.resolve(sb.auth.signOut())"); pg.goto(BASE); pg.wait_for_selector('#lg_u')
    pg.wait_for_timeout(1100)  # a atualização do escritório acontece DEPOIS do registro do celular
    entrar('demo.admin')
    rp = reg({'p_tarefa': rafa, 'p_acao': 'parcial', 'p_progresso': 50})
    checar(rp.get('ok'), 'escritório registra conclusão parcial (50%) depois')
    sair()
    entrar('demo.patio'); pg.wait_for_timeout(800)
    t = tarefa(rafa)
    checar(t['situacao'] == 'em_andamento' and t['progresso'] == 50, 'registro antigo do celular NÃO sobrescreve a atualização mais recente do escritório')
    checar(J("FILA.length") == 0, 'registro recusado sai da fila (não fica tentando)')
    checar(not any(e['tipo'] == 'concluida' and e['usuario'] == 'demo-u-rafael' and e['executado_em'] and e['executado_em'] > t['iniciada_em'] and e['criado_em'] > (t.get('atualizada_em') or '') for e in eventos(rafa)), 'nenhum evento de conclusão criado pelo registro recusado')
    card = J(f"(function(){{var c=Array.prototype.find.call(document.querySelectorAll('.tcard'),function(x){{return x.innerHTML.indexOf('dlgConcluir({rafa})')>=0}});return c?c.innerText:''}})()")
    checar('Parcial: 50%' in card, 'celular mostra a conclusão parcial registrada pelo escritório')
    # registro do celular sem conflito continua funcionando (a hora vai junto)
    ctx.set_offline(True); pg.evaluate(f"acaoTarefa('concluir',{rafa},{{obs:''}})"); pg.wait_for_timeout(200); ctx.set_offline(False)
    pg.evaluate('processarFila()'); pg.wait_for_timeout(800)
    t = tarefa(rafa); ev = [e for e in eventos(rafa) if e['tipo'] == 'concluida'][-1]
    checar(t['situacao'] == 'concluida' and ev['executado_por'] == 'demo-u-rafael' and ev['origem'] in ('patio', 'fila_offline'), 'sem conflito, o registro guardado é enviado quando a internet volta')
    sair()

    print('== 7. Painel da TV acompanha ==')
    entrar('demo.admin'); pg.evaluate("nav('tv')"); pg.click('button:has-text("Publicar agora")'); pg.wait_for_timeout(400); sair()
    entrar('demo.painel'); tv = pg.inner_text('#tv')
    pub = J("DEMO.banco().painel.dados.pessoas")
    checar('Aguardando a primeira publicação' not in tv and 'EQUIPE AGORA' in tv.upper(), 'painel abre com a publicação do escritório após os registros')
    checar(not any(p['nome'] == 'Marcos' and p['agora'] and p['agora']['os'] == alvo['os'] for p in pub), 'publicação da TV sem o serviço concluído pelo escritório')
    pg.click('.tv-sair'); pg.wait_for_selector('#lg_u', timeout=10000)

    print('== 8. Cenário de equipe reduzida (demonstração) ==')
    pg.evaluate("DEMO.cenario('reduzida')"); pg.goto(BASE); pg.wait_for_selector('#lg_u')
    checar(J("document.getElementById('demo_cen_l').value") == 'reduzida', 'tela de entrada oferece e mostra o cenário escolhido')
    entrar('demo.admin')
    eq = J("""(function(){var p=V2N.funcAtivos().filter(function(f){return f.principal||f.tipo==='parceiro'});
      return {prod:p.filter(function(f){return f.tipo!=='parceiro'}).map(function(f){return [f.principal,f.comps]}),parc:p.filter(function(f){return f.tipo==='parceiro'}).length,
        adm:V2N.funcAtivos().filter(function(f){return !f.principal&&f.tipo!=='parceiro'}).length,pint:V2N.funcAtivos().filter(function(f){return f.tipo!=='parceiro'&&f.principal==='pintura'}).length,
        jor:V2N.horasJornada(V2N.jornadaPadrao())}})()""")
    prods = sorted(x[0] for x in eq['prod'])
    checar(prods == ['higienizacao', 'lanternagem', 'montagem', 'pintura'], 'equipe: lanterneiro, pintor, montador e ajudante')
    checar(['lanternagem', ['preparacao', 'pintura']] in eq['prod'] and ['pintura', ['preparacao']] in eq['prod'] and ['montagem', ['desmontagem']] in eq['prod'] and ['higienizacao', ['lavagem', 'lixamento']] in eq['prod'], 'competências: lanterneiro prepara e pinta; pintor prepara; montador desmonta; ajudante lava e lixa')
    checar(eq['parc'] == 2 and eq['adm'] == 2 and eq['pint'] == 1 and eq['jor'] == 8.5, 'dois polidores parceiros, dois administrativos, um só pintor, 8h30 por dia')
    s = J("""(function(){var d=V2N.proximoDiaUtil(new Date(HOJE)),s=sugerirPlanejamento(d,false),dup={},at={};
      s.itens.forEach(function(i){dup[i.ativ]=(dup[i.ativ]||0)+1;if(i.papel==='atual')at[i.func]=(at[i.func]||0)+1});
      return {n:s.itens.length,dup:Object.keys(dup).filter(function(k){return dup[k]>1}).length,at:Object.keys(at).filter(function(k){return at[k]>1}).length,
        horas:s.itens.reduce(function(m,i){if(i.papel!=='alternativa'&&i.horas)m[i.func]=(m[i.func]||0)+i.horas;return m},{})}})()""")
    checar(s['n'] > 0 and s['dup'] == 0 and s['at'] == 0 and all(v <= 8.5 for v in s['horas'].values()), 'planejamento sem dupla alocação e dentro de 8h30')
    pg.evaluate("nav('plano')"); pg.click('button:has-text("Sugerir planejamento")'); pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(OUT, 'reg-reduzida-plano.png'))
    checar(J("TAR.equipe.filter(function(u){return u.ativo&&u.papel==='patio'}).length") == 4, 'logins ativos do pátio: os quatro da equipe reduzida')
    sair(); entrar('demo.patio')
    checar('Minhas tarefas' in pg.inner_text('#view'), 'cenário reduzido: perfil do pátio funciona')
    sair(); entrar('demo.painel')
    checar('Aguardando a primeira publicação' not in pg.inner_text('#tv'), 'cenário reduzido: painel da TV funciona')
    pg.click('.tv-sair'); pg.wait_for_selector('#lg_u', timeout=10000)
    pg.evaluate("DEMO.restaurar()"); pg.goto(BASE); pg.wait_for_selector('#lg_u')
    checar(J("DEMO.cenario()") == 'reduzida', '"Restaurar dados" mantém o cenário escolhido')
    pg.evaluate("DEMO.cenario('completa')"); pg.goto(BASE); pg.wait_for_selector('#lg_u')
    checar(J("DEMO.cenario()") == 'completa', 'volta para a oficina completa')

    print('== 9. Isolamento ==')
    ks = J("Object.keys(localStorage)")
    checar(all(k.startswith('icdemo-') or k.startswith('ic-') for k in ks), 'dados só no armazenamento deste navegador (chaves da demonstração)')
    cfg = open(os.path.join(SITE, 'demo', 'sistema', 'index.html'), encoding='utf-8').read()
    checar('supabase.co' not in cfg and not re.search(r'src="(\.\./)+config\.js"', cfg), 'demonstração não carrega a configuração nem o endereço do banco real')
    checar(not erros, 'sem erros de JavaScript' + (f': {erros[:3]}' if erros else ''))
    checar(not EXTERNOS, 'nada saiu do computador' + (f': {EXTERNOS[:3]}' if EXTERNOS else ''))
    nav.close()

print(f'\n{len(OKS)} ok, {len(FALHAS)} falhas')
for f in FALHAS: print(' - ', f)
