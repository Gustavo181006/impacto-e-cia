"""Testes do registro pelo escritório (a produção não depende do celular dos funcionários), na DEMONSTRAÇÃO (banco simulado).
- O administrador conclui, inicia, registra conclusão parcial, corrige e reatribui tarefas iniciadas pelo pátio.
- O histórico separa quem executou, quem registrou, hora da execução, hora do registro, origem e justificativa.
- Impedimentos continuam valendo; o pátio não lê justificativas nem chama a função do escritório.
- Fila offline: um registro antigo do celular não sobrescreve uma atualização mais recente do escritório.
- Sincronização com o pátio e o painel da TV; cenário de equipe reduzida; três perfis; dados isolados.
Rode:  python3 demo/gerar_demo.py && python3 testes/teste_registro_escritorio.py"""
import functools, http.server, importlib.util, json, os, re, socketserver, subprocess, tempfile, threading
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

    def entrar(u, permanecer=False):  # só com "Permanecer conectado" a sessão vale também em outra aba
        pg.goto(BASE); pg.wait_for_selector('#lg_u'); pg.fill('#lg_u', u); pg.fill('#lg_s', 'x'); pg.set_checked('#lg_p', permanecer); pg.click('#lg_b')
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

    print('== 10. Versão anterior / aba antiga não apaga V2 e V2R ==')
    entrar('demo.admin')
    antes = J("{a:V2.ativ.length,p:V2.pend.length}")
    r = A("""(function(){var d=separar(),op=JSON.parse(JSON.stringify(d.operacional||d[0]||d.op)),rs=JSON.parse(JSON.stringify(d.restrito||d[1]||d.rest));delete op.V2;delete rs.V2R;
      return sb.from('sistema_doc').select('*').then(function(q){var v=q.data[0].versao;return sb.rpc('salvar_sistema',{p_versao:v,p_operacional:op,p_restrito:rs})}).then(function(x){return x.error?x.error.message:'ok'})})()""")
    doc = A("sb.from('sistema_doc').select('*').then(function(q){var o=q.data.find(function(x){return x.chave==='operacional'}).valor,r=q.data.find(function(x){return x.chave==='restrito'}).valor;return {a:(o.V2&&o.V2.ativ||[]).length,p:(o.V2&&o.V2.pend||[]).length,r:!!r.V2R}})")
    aud = A("sb.from('auditoria').select('*').then(function(q){return q.data.filter(function(x){return x.acao==='dados_2_0_preservados'}).length})")
    checar(r == 'ok' and doc['a'] == antes['a'] and doc['p'] == antes['p'] and doc['r'], 'salvar sem V2/V2R (cliente antigo) mantém atividades, pendências e V2R')
    checar(aud >= 1, 'auditoria registra que os dados da 2.0 foram preservados')
    # peças: grava com a 2.0, depois salva como a versão anterior (sem os campos novos), com uma chegada alterada
    r = A("""(function(){
      function ler(){return sb.from('sistema_doc').select('*').then(function(q){var d={v:q.data[0].versao};q.data.forEach(function(x){d[x.chave]=JSON.parse(JSON.stringify(x.valor))});return d})}
      function gravar(d){return sb.rpc('salvar_sistema',{p_versao:d.v,p_operacional:d.operacional,p_restrito:d.restrito}).then(function(x){if(x.error)throw Error(x.error.message)})}
      var id;
      return ler().then(function(d){var o=d.operacional.OS[0];id=o.id;
        var b={cod:'—',qtd:1,origem:'Seguradora',chegou:false,chegouEm:null};
        o.pecas=[Object.assign({nome:'Igual',situ:'pedida',forn:'Fornecedor A',pid:'a'},b),Object.assign({nome:'Igual',situ:'cancelada',forn:'Fornecedor B',pid:'b'},b),Object.assign({nome:'Chega',situ:'pedida',obs:'nota',pid:'c'},b),Object.assign({nome:'Removida',pid:'d'},b)];
        return gravar(d)}).then(ler).then(function(d){delete d.operacional.V2;delete d.restrito.V2R;
        d.operacional.OS.forEach(function(o){o.pecas=(o.pecas||[]).map(function(p){var x={cod:p.cod,nome:p.nome,qtd:p.qtd,origem:p.origem};if(p.chegou!==undefined){x.chegou=p.chegou;x.chegouEm=p.chegouEm}return x})});
        var p=d.operacional.OS[0].pecas;p.splice(3,1);p[2].chegou=true;p.unshift({cod:'—',nome:'Nova',qtd:1,origem:'Oficina'});
        return gravar(d)}).then(ler).then(function(d){return d.operacional.OS.find(function(o){return o.id===id}).pecas})})()""")
    checar([p['nome'] for p in r] == ['Nova', 'Igual', 'Igual', 'Chega'] and 'pid' not in r[0], 'peças: inclusão e remoção feitas na versão anterior são respeitadas')
    checar([(p.get('situ'), p.get('forn'), p.get('pid')) for p in r[1:3]] == [('pedida', 'Fornecedor A', 'a'), ('cancelada', 'Fornecedor B', 'b')], 'peças: situação e fornecedor voltam para a peça certa, mesmo com nomes repetidos')
    sobra = J("(DEMO.banco().docs.operacional.V2.pecasSemPar||[]).map(function(x){return [x.os,x.peca.nome,x.peca.pid]})")
    checar(len(sobra) == 1 and sobra[0][1:] == ['Removida', 'd'], 'peças: dados de peça que sumiu da lista ficam guardados para conferência, não são descartados')
    checar(r[3]['chegou'] and 'situ' not in r[3] and r[3].get('obs') == 'nota', 'peças: chegada marcada na versão anterior vence a situação antiga')
    checar(J("[et({etapa:2,etapaX:11}),et({etapa:8,etapaX:12}),et({etapa:5,etapaX:5}),et({etapa:3})]") == [11, 12, 5, 3], 'etapas da 2.0 continuam valendo quando correspondem à etapa gravada')
    checar(J("[et({etapa:10,etapaX:11}),et({etapa:6,etapaX:5})]") == [10, 6], 'etapa mudada pela versão anterior (ex.: entregue) prevalece sobre a etapa antiga da 2.0')
    sair()

    print('== 12. Página antiga DE VERDADE (publicada antes da 2.0) aberta junto com a nova ==')
    COMMIT_ANTIGO = 'b0470838f13ff2cae461b2f4d361375b1a3d2e78'
    antigo = subprocess.run(['git', '-C', os.path.join(SITE, '..'), 'show', COMMIT_ANTIGO + ':site/sistema/index.html'], capture_output=True, text=True, encoding='utf-8')
    if antigo.returncode: checar(False, 'versão antiga não encontrada no histórico do Git (clone raso?)')
    else:
        spec = importlib.util.spec_from_file_location('gerar_demo', os.path.join(SITE, '..', 'demo', 'gerar_demo.py')); gd = importlib.util.module_from_spec(spec); spec.loader.exec_module(gd)
        html = antigo.stdout
        for velho, novo, n in gd.TROCAS: html = html.replace(velho, novo)
        checar('v2-nucleo' not in html and not any(p in html for p in gd.PROIBIDO), 'página antiga ligada só ao banco simulado, sem nenhum módulo da 2.0')
        entrar('demo.admin', True)
        os_id = J("(function(){var o=OS.filter(function(o){return o.etapa<9})[0];return o.id})()")
        A(f"""(function(){{var o=getOS({os_id}),b={{cod:'—',qtd:1,custo:0,origem:'Seguradora',chegou:false,chegouEm:null}};
          o.pecas=[1,2,3].map(function(i){{return Object.assign({{nome:i<3?'Farol':'Grade',situ:'pedida',forn:'Fornecedor '+i,prev:new Date(),resp:'Resp '+i,obs:'obs '+i,pid:'p'+i,hist:[{{dt:new Date(),txt:'h'+i}}]}},b)}});
          persistir();return garantirSalvo()}})()""")
        v2_antes = J("DEMO.banco().docs.operacional.V2"); v2r_antes = J("DEMO.banco().docs.restrito.V2R")
        velha = ctx.new_page(); velha.on('pageerror', lambda e: erros.append('antiga: ' + str(e))); velha.on('dialog', lambda d: d.accept())
        velha.route('**/demo/sistema/antiga.html', lambda r: r.fulfill(body=html, content_type='text/html; charset=utf-8'))
        velha.goto(LOCAL + '/demo/sistema/antiga.html'); velha.wait_for_selector('#nav a', timeout=10000)
        checar(velha.evaluate("typeof V2") == 'undefined' and velha.evaluate(f"getOS({os_id}).pecas.length") == 3, 'aba antiga aberta e lendo os mesmos dados')
        for volta in range(10):  # salvam alternadamente; cada uma recebe a versão da outra
            velha.evaluate("carregar()")
            velha.evaluate(f"(function(){{var o=getOS({os_id});o.obs='antiga {volta}';if({volta}===3){{marcarChegada({os_id},1,true);mudarFornec({os_id},2,'Cliente')}}if({volta}===5)o.pecas[0].nome='Farol RENOMEADO';if({volta}===7)o.pecas.push({{cod:'—',nome:'Nova da antiga',qtd:1,custo:0,origem:'Cliente',chegou:false,chegouEm:null}});persistir();return garantirSalvo()}})()")
            A("carregar()"); A(f"(function(){{getOS({os_id}).cor='nova {volta}';persistir();return garantirSalvo()}})()")
        A("carregar()"); o = J(f"getOS({os_id})"); pc = o['pecas']
        checar(o['obs'] == 'antiga 9' and o['cor'] == 'nova 9', '20 gravações alternadas: as alterações das duas abas ficam')
        checar([p['nome'] for p in pc] == ['Farol RENOMEADO', 'Farol', 'Grade', 'Nova da antiga'], 'peças: renomeada, repetida e acrescentada na aba antiga')
        checar(all(pc[i][k] == v for i in range(3) for k, v in {'forn': f'Fornecedor {i+1}', 'resp': f'Resp {i+1}', 'obs': f'obs {i+1}', 'pid': f'p{i+1}'}.items()) and all(pc[i]['hist'][0]['txt'] == f'h{i+1}' and pc[i].get('prev') for i in range(3)), 'peça RENOMEADA na aba antiga mantém fornecedor, previsão, responsável, observação e histórico')
        checar(pc[0]['situ'] == 'pedida' and pc[1]['chegou'] and 'situ' not in pc[1] and pc[2]['origem'] == 'Cliente' and 'pid' not in pc[3], 'chegada e fornecimento mudados na aba antiga valem; peça nova não herda dados')
        checar(J("DEMO.banco().docs.operacional.V2") == v2_antes and J("DEMO.banco().docs.restrito.V2R") == v2r_antes, 'V2 e V2R idênticos, campo a campo, depois das 20 gravações')
        velha.evaluate("carregar()"); velha.evaluate(f"(function(){{moverEtapa({os_id},6);return garantirSalvo()}})()") if velha.evaluate("typeof moverEtapa") == 'function' else velha.evaluate(f"(function(){{getOS({os_id}).etapa=6;persistir();return garantirSalvo()}})()")
        A("carregar()"); checar(J(f"et(getOS({os_id}))") == 6, 'etapa mudada na aba antiga aparece na nova')
        # aba antiga desatualizada (não recebeu a última versão) é recusada pelo banco
        A(f"(function(){{getOS({os_id}).cor='mais nova';persistir();return garantirSalvo()}})()")
        velha.evaluate(f"(function(){{getOS({os_id}).cor='velha demais';persistir();return garantirSalvo()}})()"); velha.wait_for_timeout(300)
        A("carregar()"); checar(J(f"getOS({os_id}).cor") == 'mais nova', 'aba antiga desatualizada não sobrescreve (P0409)')
        velha.close()
        # tela de conferência das sobras
        A("(function(){V2.pecasSemPar=[{os:%d,peca:{nome:'Peça <b>x</b>',forn:'Forn Z',situ:'pedida'},em:new Date()}];page='pecas';render()})()" % os_id); pg.wait_for_timeout(200)
        checar('Dados de peças a conferir' in pg.inner_text('#view') and 'Peça <b>x</b>' in pg.inner_text('#view') and 'Forn Z' in pg.inner_text('#view'), 'tela de peças mostra os dados guardados ao administrador')
        A("dispensarPecaSemPar(0)"); checar(J("V2.pecasSemPar.length") == 0 and 'Dados de peças a conferir' not in pg.inner_text('#view'), 'depois de conferir, o administrador dispensa')
        sair()

    print('== 11. Módulo que não carrega ==')
    for mod in ('nucleo', 'producao', 'planejamento', 'gestao', 'painel'):
        c2 = nav.new_context(); p2 = c2.new_page()
        c2.route('**/*', (lambda m: lambda r: r.continue_() if r.request.url.startswith(LOCAL) and f'v2-{m}.js' not in r.request.url else r.abort())(mod))
        p2.goto(LOCAL + '/demo/sistema/'); p2.wait_for_timeout(300)
        checar(p2.locator('#faltou button').count() == 1 and p2.locator('#lg_u').count() == 0 and 'Desenvolvido por Gustavo Ferreira' in p2.inner_text('body'), f'sem v2-{mod}.js: avisa e oferece recarregar, sem abrir pela metade')
        c2.close()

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
raise SystemExit(1 if FALHAS else 0)
