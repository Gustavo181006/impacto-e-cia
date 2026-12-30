/* Impacto e Cia — DEMONSTRAÇÃO
   Substitui o supabase-js por um banco SIMULADO que vive só no navegador de quem abre a demonstração
   (localStorage, chaves "icdemo-…"). Não há nenhuma chamada de rede: nada vai para o Supabase de produção,
   nenhuma mensagem, notificação ou cobrança é enviada e nenhuma API externa é usada.
   As regras de acesso imitam as do banco de produção (supabase/migrations e supabase/functions/admin):
   papéis admin/pátio, o pátio nunca recebe os documentos do sistema, tarefas só pelas funções, etc.
   Os dados fictícios são criados na primeira visita, com datas relativas ao dia de hoje. */
(function () {
  'use strict';
  var BANCO = 'icdemo-banco', SESSAO = 'icdemo-sessao', GUARDA = null, FOTO = 'icdemo-foto-', CEN = 'icdemo-cenario', SEMENTE = 6;
  var CENARIOS = { completa: 'Oficina completa', reduzida: 'Equipe reduzida', mes: 'Mês financeiro (exemplo)' };
  function cenario() { var c = ler(CEN); return CENARIOS[c] ? c : 'completa'; }
  var mem = {};
  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return mem[k] || null; } }
  function gravar(k, v) { try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; } }
  function apagar(k) { try { localStorage.removeItem(k); } catch (e) {} delete mem[k]; }
  function agora() { return new Date().toISOString(); }
  function copia(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function depois(v) { return new Promise(function (r) { setTimeout(function () { r(v); }, 25); }); }

  /* ---------------- banco ---------------- */
  var DB = null;
  function abrir() {
    var t = ler(BANCO);
    if (t) { try { var d = JSON.parse(t); if (d && d.semente === SEMENTE && (d.cenario || 'completa') === cenario()) { DB = d; return DB; } } catch (e) {} }
    DB = semente(cenario()); salvar(); return DB;
  }
  function salvar() { gravar(BANCO, JSON.stringify(DB)); }
  function restaurar(novo) {
    var c = novo || cenario(), ks = []; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf('icdemo-') === 0) ks.push(k); } } catch (e) {}
    ks.forEach(apagar); mem = {}; if (c !== 'completa') gravar(CEN, c); // "Restaurar dados" mantém o cenário escolhido
  }

  function Erro(msg, code, status) { var e = new Error(msg); e.code = code || '22023'; e.status = status || 400; e.details = null; e.hint = null; return e; }
  function usuario(id) { return DB.usuarios.find(function (u) { return u.id === id; }); }
  function funcoesDe(id) { return DB.usuario_funcoes.filter(function (f) { return f.usuario_id === id; }).map(function (f) { return f.funcao_id; }); }
  function pub(u) { var c = {}; ['id', 'usuario', 'nome', 'papel', 'ativo', 'deve_trocar_senha', 'senha_provisoria_ate', 'ultimo_acesso', 'criado_em'].forEach(function (k) { c[k] = u[k]; }); return c; }
  function papel(uid) { var u = usuario(uid); return u && u.ativo && !u.deve_trocar_senha ? u.papel : null; }
  function auditar(uid, perfil, acao, alvo) { DB.auditoria.unshift({ id: ++DB.seq.aud, criado_em: agora(), usuario: uid, perfil: perfil, acao: acao, alvo: alvo || null }); DB.auditoria = DB.auditoria.slice(0, 400); }

  /* sessão do navegador */
  function sessaoAtual() {
    var s = null; try { s = JSON.parse((GUARDA ? GUARDA.getItem(SESSAO) : ler(SESSAO)) || 'null'); } catch (e) {}
    if (s && DB.sessoes[s.access_token]) return s;
    if (s && GUARDA) GUARDA.removeItem(SESSAO); // sessão de antes de "Restaurar dados": o simulador a esquece, como o Supabase faria
    return null;
  }
  function uidAtual() { var s = sessaoAtual(); return s ? DB.sessoes[s.access_token] : null; }
  function novoToken(uid) { var t = 'demo.' + uid + '.' + Math.random().toString(36).slice(2); DB.sessoes[t] = uid; return t; }

  /* cópia técnica das OS para o pátio (mesma lista fechada de campos de privado.sincronizar_os_patio) */
  // cliente antigo deixa de fora os campos da 2.0 dentro das peças: recoloca pela posição (ele nunca remove nem reordena);
  // lista deslocada: por código + nome; o que não tiver par é devolvido para ficar em V2.pecasSemPar (nada é descartado)
  function manterCamposPecas(novas, guardadas) {
    var C = ['situ', 'forn', 'prev', 'resp', 'obs', 'pid', 'hist'], sobras = [];
    function ch(p) { return JSON.stringify([p && p.cod, p && p.nome]); }
    (novas || []).forEach(function (o) {
      var g = (guardadas || []).find(function (x) { return x.id === o.id; }), V = (g && g.pecas) || [], N = o.pecas || []; if (!V.length) return;
      var pos = N.length >= V.length && !V.some(function (v, k) { return ch(N[k]) !== ch(v) && V.some(function (y) { return ch(y) === ch(N[k]); }); }), us = {};
      N.forEach(function (p, i) {
        var j = pos ? (i < V.length ? i : -1) : V.findIndex(function (v, k) { return !us[k] && ch(v) === ch(p); }); if (j < 0) return;
        us[j] = 1;
        C.forEach(function (k) { if (k === 'situ' && V[j].chegou !== p.chegou) return; if (V[j][k] !== undefined && p[k] === undefined) p[k] = copia(V[j][k]); });
      });
      V.forEach(function (v, k) { if (!us[k] && C.some(function (c) { return v[c] !== undefined; })) sobras.push({ os: o.id, peca: copia(v), em: agora() }); });
    });
    return sobras;
  }
  function sincronizarPatio(op) {
    DB.os_patio = (op.OS || []).filter(function (o) { return o && /^\d{1,9}$/.test(String(o.id)); }).map(function (o) {
      return { id: +o.id, veiculo: o.veiculo || null, placa: o.placa || null, cor: o.cor || null, etapa: Math.min(+o.etapa || 0, 10),
        entrada: o.entrada || null, previsao: o.previsao || null, desde_etapa: o.desdeEtapa || null, entregue: o.entregue || null,
        servicos: (o.sol || []).filter(function (s) { return typeof s === 'string'; }),
        pecas: (o.pecas || []).map(function (p) { var x = { nome: p.nome, qtd: typeof p.qtd === 'number' ? p.qtd : 0, origem: ['Oficina', 'Seguradora', 'Cliente'].indexOf(p.origem) >= 0 ? p.origem : 'Oficina' };
          if (p.orc === true) x.orc = true; if (typeof p.chegou === 'boolean') x.chegou = p.chegou; if (p.chegouEm) x.chegouEm = p.chegouEm; return x; }),
        etapa_x: [11, 12].indexOf(+o.etapaX) >= 0 ? +o.etapaX : null,
        impedimento: o.bloq && o.bloq.total ? motivoPermitido(o.bloq.total) : null,
        tarefas_impedidas: o.bloq && Array.isArray(o.bloq.tarefas) ? o.bloq.tarefas.filter(function (x) { return x && /^\d{1,12}$/.test(String(x.id)); }).slice(0, 200)
          .map(function (x) { return x.livre === true ? { id: +x.id, livre: true } : { id: +x.id, motivo: motivoPermitido(x.motivo) }; }) : [],
        atualizado_em: agora() };
    });
  }
  // mesma lista de privado.motivo_patio (migração 20261222090000): texto livre nunca chega ao pátio
  var MOTIVOS_OK = ['Aguardando peça', 'Aguardando seguradora', 'Autorização complementar', 'Aguardando cliente', 'Falta de material', 'Aguardando outro setor', 'Equipamento indisponível',
    'Aguardando serviço terceirizado', 'Pendência de documentação', 'Necessidade de retrabalho', 'Outros', 'Aguardando autorização', 'Orçamento recusado'];
  function motivoPermitido(m) { return MOTIVOS_OK.indexOf(m) >= 0 ? m : 'Outros'; }
  // como privado.impedimento_tarefa: motivo se a tarefa não pode andar, null se pode
  function impedimentoTarefa(t) {
    var o = DB.os_patio.find(function (x) { return x.id === t.os_id; }); if (!o) return null;
    var l = o.tarefas_impedidas || [];
    if (l.some(function (x) { return x.id === t.id && x.livre; })) return null;
    if (o.impedimento) return o.impedimento;
    var x = l.find(function (y) { return y.id === t.id && y.motivo; }); return x ? x.motivo : null;
  }

  /* ---------------- tabelas (leitura conforme o papel, como as regras RLS) ---------------- */
  function linhas(t, uid) {
    var p = papel(uid);
    if (t === 'usuarios') return DB.usuarios.filter(function (u) { return p === 'admin' || u.id === uid; }).map(pub);
    if (t === 'usuario_funcoes') return DB.usuario_funcoes.filter(function (f) { return p === 'admin' || f.usuario_id === uid; });
    if (!p || p === 'painel') return [];
    if (t === 'sistema_doc') return p === 'admin' ? ['operacional', 'restrito'].map(function (k) { return { chave: k, valor: DB.docs[k], versao: DB.versao }; }) : [];
    if (t === 'funcoes') return DB.funcoes;
    if (t === 'os_patio') return DB.os_patio;
    if (t === 'os_tarefas') return DB.os_tarefas;
    if (t === 'os_tarefa_eventos') return DB.os_tarefa_eventos;
    if (t === 'os_tarefa_justificativas') return p === 'admin' ? (DB.os_tarefa_justificativas || []) : []; // texto livre do escritório: o pátio não lê
    if (t === 'auditoria') return p === 'admin' ? DB.auditoria : [];
    return [];
  }
  function Consulta(t) { this.t = t; this.op = 'select'; this.cols = '*'; this.filtros = []; this.ordens = []; this.lim = null; this.um = false; this.dados = null; }
  Consulta.prototype.select = function (c) { this.cols = c || '*'; return this; };
  Consulta.prototype.eq = function (c, v) { this.filtros.push([c, v]); return this; };
  Consulta.prototype.order = function (c, o) { this.ordens.push([c, !(o && o.ascending === false)]); return this; };
  Consulta.prototype.limit = function (n) { this.lim = n; return this; };
  Consulta.prototype.maybeSingle = function () { this.um = true; return this; };
  Consulta.prototype.insert = function (d) { this.op = 'insert'; this.dados = d; return this; };
  Consulta.prototype.update = function (d) { this.op = 'update'; this.dados = d; return this; };
  Consulta.prototype.then = function (ok, falha) { return depois(semRede() ? { data: null, error: new TypeError('Failed to fetch') } : executar(this)).then(ok, falha); };
  function semRede() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function executar(q) {
    abrir();
    var uid = uidAtual();
    try {
      if (q.op === 'select') {
        var r = linhas(q.t, uid).filter(function (l) { return q.filtros.every(function (f) { return String(l[f[0]]) === String(f[1]); }); });
        r = r.slice().sort(function (a, b) {
          for (var i = 0; i < q.ordens.length; i++) { var c = q.ordens[i][0], x = a[c], y = b[c], s = q.ordens[i][1] ? 1 : -1;
            if (x == null && y == null) continue; if (x == null) return 1; if (y == null) return -1;
            var d = typeof x === 'string' ? x.localeCompare(y, 'pt-BR') : x - y; if (d) return d * s; }
          return 0;
        });
        if (q.lim != null) r = r.slice(0, q.lim);
        if (q.cols !== '*') { var cs = q.cols.split(',').map(function (c) { return c.trim(); }); r = r.map(function (l) { var c = {}; cs.forEach(function (k) { c[k] = l[k]; }); return c; }); }
        r = copia(r);
        return { data: q.um ? (r[0] || null) : r, error: null };
      }
      if (q.t !== 'funcoes' || papel(uid) !== 'admin') throw Erro('permission denied for table ' + q.t, '42501', 403);
      var nome = q.dados.nome !== undefined ? String(q.dados.nome).trim() : null;
      if (nome !== null && (nome.length < 2 || nome.length > 40)) throw Erro('Nome da função: de 2 a 40 caracteres.');
      var repetida = function (id) { return nome !== null && DB.funcoes.some(function (f) { return f.id !== id && f.nome.toLowerCase() === nome.toLowerCase(); }); };
      if (q.op === 'insert') {
        if (repetida(null)) throw Erro('duplicate key value violates unique constraint "funcoes_nome_unico"', '23505', 409);
        DB.funcoes.push({ id: ++DB.seq.funcao, nome: nome, ativo: true });
      } else {
        var id = +((q.filtros.find(function (f) { return f[0] === 'id'; }) || [])[1]), f = DB.funcoes.find(function (x) { return x.id === id; });
        if (!f) return { data: null, error: null };
        if (repetida(id)) throw Erro('duplicate key value violates unique constraint "funcoes_nome_unico"', '23505', 409);
        if (nome !== null) f.nome = nome; if (q.dados.ativo !== undefined) f.ativo = !!q.dados.ativo;
      }
      salvar(); return { data: null, error: null };
    } catch (e) { return { data: null, error: e }; }
  }

  /* ---------------- funções do banco (rpc) ---------------- */
  function evento(t, tipo, uid, para, det, ex) {
    var e = { id: ++DB.seq.evento, tarefa_id: t.id, os_id: t.os_id, tipo: tipo, usuario: uid, para: para || null, detalhe: det || null, criado_em: agora() };
    if (ex) { e.executado_por = ex.por || null; e.executor_externo = ex.externo || null; e.executado_em = ex.em || null; e.origem = ex.origem || null; }
    DB.os_tarefa_eventos.push(e); return e;
  }
  // mesmas regras de supabase/pendentes/20261223090000_registro_escritorio.sql
  function superado(t, quando, uid) { return !!quando && DB.os_tarefa_eventos.some(function (e) { return e.tarefa_id === t.id && e.usuario !== uid && e.criado_em > quando; }); }
  function horaExec(quando, minimo) { var q = quando && quando < agora() ? quando : agora(); return minimo && q < minimo ? minimo : q; }
  function origemPatio(quando) { return quando && Date.now() - new Date(quando).getTime() > 120000 ? 'fila_offline' : 'patio'; }
  function registrarEscritorio(t, a, uid) {
    var acao = a.p_acao, origem = a.p_origem || 'escritorio';
    if (['iniciar', 'concluir', 'parcial', 'corrigir'].indexOf(acao) < 0) throw Erro('Ação inválida.');
    if (['escritorio', 'terminal'].indexOf(origem) < 0) throw Erro('Origem inválida.');
    var just = String(a.p_justificativa || '').trim() || null, obs = String(a.p_observacao || '').trim() || null, ext = String(a.p_externo || '').trim() || null;
    if (just && (just.length < 3 || just.length > 300)) throw Erro('Justificativa entre 3 e 300 caracteres.');
    if (obs && obs.length > 500) throw Erro('Observação muito longa (máximo 500 caracteres).');
    if (ext && (ext.length < 2 || ext.length > 80)) throw Erro('Nome do executor externo entre 2 e 80 caracteres.');
    if (a.p_executor && ext) throw Erro('Informe o funcionário ou o executor externo, não os dois.');
    var exe = ext ? null : (a.p_executor || t.responsavel);
    if (!exe && !ext) throw Erro('Informe quem executou o serviço.');
    if (exe && !responsavelValido(exe, t.funcao_id)) throw Erro('Este funcionário não está ativo ou não tem essa função.');
    var quando = a.p_quando ? new Date(a.p_quando).toISOString() : agora();
    if (new Date(quando).getTime() > Date.now() + 300000) throw Erro('A hora da execução não pode estar no futuro.');
    if (quando < t.criado_em) throw Erro('A execução não pode ser anterior à criação da tarefa.');
    if (!just && (acao === 'corrigir' || Date.now() - new Date(quando).getTime() > 1800000 || ext || (t.responsavel && exe !== t.responsavel)))
      throw Erro('Informe a justificativa (correção, hora passada ou execução por outra pessoa).');
    if (acao !== 'corrigir') {
      if (t.situacao === 'concluida') throw Erro('Esta tarefa já foi concluída. Use “Corrigir registro”.');
      var imp = impedimentoTarefa(t); if (imp) throw Erro('Aguardando resolução: ' + imp + '. Resolva a pendência ou registre uma exceção.', 'P0423', 409);
    }
    var tipo, det = null, ant = { por: t.concluida_por, ext: t.executor_externo, em: t.concluida_em };
    if (acao === 'iniciar') {
      if (t.situacao === 'em_andamento') throw Erro('Esta tarefa já está em andamento.');
      t.situacao = 'em_andamento'; t.iniciada_em = quando; tipo = 'iniciada';
    } else if (acao === 'parcial') {
      var pr = +a.p_progresso; if (!(pr >= 1 && pr <= 99)) throw Erro('Informe quanto foi feito (1 a 99%).');
      t.situacao = 'em_andamento'; t.iniciada_em = t.iniciada_em || quando; t.progresso = pr; tipo = 'parcial'; det = pr + '% feito';
    } else if (acao === 'concluir') {
      t.situacao = 'concluida'; t.iniciada_em = t.iniciada_em || quando; t.concluida_em = quando; t.concluida_por = exe; t.progresso = 100; if (obs) t.observacao = obs; tipo = 'concluida';
    } else {
      if (t.situacao !== 'concluida') throw Erro('Só um registro de conclusão pode ser corrigido.');
      var un = usuario(ant.por); det = 'Antes: ' + (un ? un.nome : ant.ext || '—') + ', ' + (ant.em ? new Date(ant.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
      t.concluida_em = quando; if (!t.iniciada_em || t.iniciada_em > quando) t.iniciada_em = quando; t.concluida_por = exe; tipo = 'corrigida';
    }
    if (exe) t.responsavel = exe; t.executor_externo = ext; t.registrada_por = uid; t.origem = origem; t.atualizada_em = agora();
    var e = evento(t, tipo, uid, null, det || obs, { por: exe, externo: ext, em: quando, origem: origem });
    if (just) (DB.os_tarefa_justificativas = DB.os_tarefa_justificativas || []).push({ evento_id: e.id, os_id: t.os_id, texto: just, criado_em: e.criado_em });
    return null;
  }
  function responsavelValido(uid, funcao) { var u = usuario(uid); return !!(u && u.ativo && u.papel === 'patio' && funcoesDe(uid).indexOf(funcao) >= 0); }
  function rpc(nome, a, uid) {
    var p = papel(uid), u = usuario(uid);
    if (nome === 'meu_estado') { if (!u) return null; var d = pub(u); d.funcoes = funcoesDe(uid); return d; }
    if (nome === 'registrar_evento') {
      if (!u || !u.ativo) throw Erro('Sem permissão.', '42501', 403);
      if (['login', 'sair'].indexOf(a.p_acao) < 0) throw Erro('Evento inválido.');
      auditar(uid, u.papel, a.p_acao, a.p_alvo); return null;
    }
    if (!p) throw Erro('Sem permissão.', '42501', 403);
    if (nome === 'equipe' && p === 'painel') throw Erro('Sem permissão.', '42501', 403); // como na migração do painel
    if (nome === 'equipe') return DB.usuarios.filter(function (x) { return x.ativo; }).map(function (x) { return { id: x.id, nome: x.nome, papel: x.papel, funcoes: funcoesDe(x.id) }; });
    if (nome === 'publicar_painel') { if (p !== 'admin') throw Erro('Somente o administrador pode publicar o painel.', '42501', 403); DB.painel = { dados: a.p_dados || null, atualizado_em: agora() }; return null; }
    if (nome === 'ler_painel') { if (p !== 'painel' && p !== 'admin') throw Erro('Sem permissão.', '42501', 403); return DB.painel ? DB.painel.dados : null; }
    if (p === 'painel') throw Erro('O login do painel é só leitura.', '42501', 403);
    if (nome === 'salvar_sistema') {
      if (p !== 'admin') throw Erro('Somente o administrador pode alterar os dados.', '42501', 403);
      if (!a.p_operacional || typeof a.p_operacional !== 'object') throw Erro('Documento operacional inválido.');
      if (!a.p_restrito || typeof a.p_restrito !== 'object') throw Erro('Documento restrito inválido.');
      if (a.p_versao !== DB.versao) throw Erro('Os dados foram alterados em outro aparelho. Recarregue para ver a versão mais recente.', 'P0409', 409);
      // como em supabase/pendentes/20261224090000_preservar_v2.sql: cliente antigo (sem V2/V2R) não apaga os dados da 2.0
      var op = copia(a.p_operacional), rs = copia(a.p_restrito), pres = [];
      if (!('V2' in op) && DB.docs.operacional && 'V2' in DB.docs.operacional) { op.V2 = copia(DB.docs.operacional.V2); pres.push('V2'); var sob = manterCamposPecas(op.OS, DB.docs.operacional.OS); if (sob.length) { op.V2.pecasSemPar = (op.V2.pecasSemPar || []).concat(sob); pres.push('pecasSemPar'); } }
      if (!('V2R' in rs) && DB.docs.restrito && 'V2R' in DB.docs.restrito) { rs.V2R = copia(DB.docs.restrito.V2R); pres.push('V2R'); }
      DB.docs.operacional = op; DB.docs.restrito = rs; DB.versao++;
      sincronizarPatio(DB.docs.operacional); auditar(uid, 'admin', 'sistema_salvo', 'versao:' + DB.versao);
      if (pres.length) auditar(uid, 'admin', 'dados_2_0_preservados', 'versao:' + DB.versao + ' chaves:' + pres.join(' '));
      return DB.versao;
    }
    if (nome === 'criar_tarefa') {
      if (p !== 'admin') throw Erro('Somente o administrador pode fazer isso.', '42501', 403);
      var desc = String(a.p_descricao || '').trim();
      if (desc.length < 2) throw Erro('Descreva a tarefa.');
      if (desc.length > 120) throw Erro('Descrição muito longa (máximo 120 caracteres).');
      if (!DB.os_patio.some(function (o) { return o.id === a.p_os; })) throw Erro('OS não encontrada. Salve a OS antes de criar tarefas.');
      var fn = DB.funcoes.find(function (f) { return f.id === a.p_funcao && f.ativo; }); if (!fn) throw Erro('Função inválida.');
      if (a.p_responsavel && !responsavelValido(a.p_responsavel, a.p_funcao)) throw Erro('Este funcionário não está ativo ou não tem essa função.');
      var nt = { id: ++DB.seq.tarefa, os_id: a.p_os, ordem: DB.os_tarefas.filter(function (x) { return x.os_id === a.p_os; }).length + 1, descricao: desc, funcao_id: a.p_funcao,
        responsavel: a.p_responsavel || null, situacao: 'pendente', iniciada_em: null, concluida_em: null, concluida_por: null, observacao: null, fotos: [], criado_em: agora(), criado_por: uid };
      DB.os_tarefas.push(nt); evento(nt, 'criada', uid); if (nt.responsavel) evento(nt, 'designada', uid, nt.responsavel);
      return nt.id;
    }
    var t = DB.os_tarefas.find(function (x) { return x.id === a.p_tarefa; });
    if (!t) throw Erro('Tarefa não encontrada.');
    if (nome === 'designar_tarefa') {
      if (p !== 'admin') throw Erro('Somente o administrador pode fazer isso.', '42501', 403);
      if (t.situacao === 'concluida') throw Erro('Esta tarefa já foi concluída.');
      if (a.p_responsavel && !responsavelValido(a.p_responsavel, t.funcao_id)) throw Erro('Este funcionário não está ativo ou não tem essa função.');
      var ant = t.responsavel; t.responsavel = a.p_responsavel || null; t.situacao = 'pendente'; t.iniciada_em = null;
      evento(t, !t.responsavel ? 'liberada' : ant ? 'trocada' : 'designada', uid, t.responsavel, a.p_motivo); return null;
    }
    if (nome === 'excluir_tarefa') {
      if (p !== 'admin') throw Erro('Somente o administrador pode fazer isso.', '42501', 403);
      DB.os_tarefas = DB.os_tarefas.filter(function (x) { return x !== t; }); DB.os_tarefa_eventos = DB.os_tarefa_eventos.filter(function (e) { return e.tarefa_id !== t.id; });
      auditar(uid, 'admin', 'tarefa_excluida', 'OS ' + t.os_id + ': ' + t.descricao); return null;
    }
    if (nome === 'reabrir_tarefa') {
      if (p !== 'admin') throw Erro('Somente o administrador pode fazer isso.', '42501', 403);
      if (t.situacao !== 'concluida') throw Erro('Só é possível reabrir uma tarefa concluída.');
      t.situacao = 'em_andamento'; t.concluida_em = null; t.concluida_por = null; evento(t, 'reaberta', uid, null, a.p_motivo); return null;
    }
    if (nome === 'registrar_tarefa_escritorio') {
      if (p !== 'admin') throw Erro('Somente o administrador pode fazer isso.', '42501', 403);
      return registrarEscritorio(t, a, uid);
    }
    if (p !== 'patio') throw Erro('Sem permissão.', '42501', 403);
    if (nome === 'pegar_tarefa') {
      if (funcoesDe(uid).indexOf(t.funcao_id) < 0) throw Erro('Esta tarefa é de outra função.', '42501', 403);
      if (t.responsavel) throw Erro('Outra pessoa já pegou esta tarefa.');
      t.responsavel = uid; evento(t, 'pegou', uid, uid); return null;
    }
    if (t.responsavel !== uid) throw Erro('Esta tarefa está designada a outro funcionário.', '42501', 403);
    var qd = a.p_quando ? new Date(a.p_quando).toISOString() : null;
    if ((nome === 'iniciar_tarefa' || nome === 'concluir_tarefa') && superado(t, qd, uid))
      throw Erro('O escritório atualizou esta tarefa depois deste registro guardado no celular. Ele foi descartado; confira a situação atual.', 'P0410', 409);
    var imp = impedimentoTarefa(t);
    if ((nome === 'iniciar_tarefa' || nome === 'concluir_tarefa') && imp && t.situacao !== 'concluida') throw Erro('Aguardando resolução: ' + imp + '. Fale com o escritório.', 'P0423', 409);
    if (nome === 'iniciar_tarefa') {
      if (t.situacao === 'concluida') throw Erro('Esta tarefa já foi concluída.');
      if (t.situacao === 'em_andamento') return null;
      var qi = horaExec(qd, t.criado_em), oi = origemPatio(qd);
      t.situacao = 'em_andamento'; t.iniciada_em = qi; t.registrada_por = uid; t.origem = oi; t.atualizada_em = agora();
      evento(t, 'iniciada', uid, null, null, { por: uid, em: qi, origem: oi }); return null;
    }
    if (nome === 'concluir_tarefa') {
      if (t.situacao === 'concluida') throw Erro('Esta tarefa já foi concluída.');
      if (String(a.p_observacao || '').length > 500) throw Erro('Observação muito longa (máximo 500 caracteres).');
      var fotos = a.p_fotos || []; if (fotos.length > 6) throw Erro('No máximo 6 fotos por tarefa.');
      fotos.forEach(function (f) { if (f.indexOf(t.os_id + '/' + t.id + '/') !== 0 || !temFoto(f)) throw Erro('Foto inválida.'); });
      var qc = horaExec(qd, t.iniciada_em || t.criado_em), oc = origemPatio(qd);
      t.situacao = 'concluida'; t.iniciada_em = t.iniciada_em || qc; t.concluida_em = qc; t.concluida_por = uid; t.executor_externo = null; t.progresso = 100; t.observacao = a.p_observacao || null; t.fotos = fotos;
      t.registrada_por = uid; t.origem = oc; t.atualizada_em = agora();
      evento(t, 'concluida', uid, null, a.p_observacao || null, { por: uid, em: qc, origem: oc }); return null;
    }
    throw Erro('Função desconhecida: ' + nome, '42883', 404);
  }

  /* ---------------- fotos (Storage "fotos-os") ---------------- */
  function temFoto(p) { return !!ler(FOTO + p); }
  function lerArquivo(blob) { return new Promise(function (ok, falha) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = falha; r.readAsDataURL(blob); }); }

  /* ---------------- função de servidor "admin" (login, senhas, usuários) ---------------- */
  var COMUNS = ['123456', 'senha', 'password', 'qwerty', 'admin', 'impacto', 'oficina', 'escritorio', 'patio', '102030', 'abcdef', 'iloveyou'];
  function senhaForte(s, login) {
    if (typeof s !== 'string' || s.length < 12) return 'A senha precisa ter pelo menos 12 caracteres.';
    if (new TextEncoder().encode(s).length > 72) return 'A senha pode ter no máximo 72 bytes.';
    if ([/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(function (r) { return r.test(s); }).length < 3) return 'Use pelo menos três destes: letra minúscula, letra maiúscula, número e símbolo.';
    var b = s.toLowerCase();
    if (login && b.indexOf(login.toLowerCase()) >= 0) return 'A senha não pode conter o nome do usuário.';
    if (COMUNS.some(function (c) { return b.indexOf(c) >= 0; })) return 'A senha contém uma sequência muito comum. Escolha outra.';
    if (/(.)\1{3,}/.test(s)) return 'A senha não pode repetir o mesmo caractere 4 vezes seguidas.';
    return null;
  }
  function sortear(n) { var lim = Math.floor(0x100000000 / n) * n, b = new Uint32Array(1); for (;;) { crypto.getRandomValues(b); if (b[0] < lim) return b[0] % n; } }
  function provisoria() {
    var G = ['abcdefghijkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '#$%&*+-=?@'], todos = G.join(''), c = G.map(function (g) { return g[sortear(g.length)]; });
    while (c.length < 12) c.push(todos[sortear(todos.length)]);
    for (var i = c.length - 1; i > 0; i--) { var j = sortear(i + 1), x = c[i]; c[i] = c[j]; c[j] = x; }
    return c.join('');
  }
  function confere(u, s) { return u.senha == null ? !!s : u.senha === s; } // usuários de demonstração: qualquer senha
  var RE_USUARIO = /^[a-z0-9._-]{3,30}$/;
  function funcoesValidas(l) {
    if (!Array.isArray(l)) return 'Funções inválidas.';
    var ids = l.map(Number);
    if (ids.some(function (i) { return !DB.funcoes.some(function (f) { return f.id === i && f.ativo; }); })) return 'Uma das funções escolhidas não existe ou está desativada.';
    return ids.filter(function (v, i) { return ids.indexOf(v) === i; });
  }
  function gravarFuncoes(id, ids) { DB.usuario_funcoes = DB.usuario_funcoes.filter(function (f) { return f.usuario_id !== id; }).concat(ids.map(function (f) { return { usuario_id: id, funcao_id: f }; })); }
  function encerrarSessoes(id) { Object.keys(DB.sessoes).forEach(function (t) { if (DB.sessoes[t] === id) delete DB.sessoes[t]; }); }
  function admin(c, uid) {
    var ac = c.acao;
    if (ac === 'estado') return [200, { configurado: true }];
    if (ac === 'entrar') {
      var login = String(c.usuario || '').trim().toLowerCase(), senha = String(c.senha || ''), ERRADO = [400, { erro: 'Usuário ou senha incorretos.' }];
      if (!RE_USUARIO.test(login) || !senha || senha.length > 200) return ERRADO;
      var falhas = (DB.falhas[login] || []).filter(function (t) { return Date.now() - t < 15 * 60000; });
      var x = DB.usuarios.find(function (y) { return y.usuario === login; });
      if (falhas.length >= 5) { auditar(x ? x.id : null, x ? x.papel : null, 'login_bloqueado', login); return [429, { erro: 'Muitas tentativas erradas. Este usuário fica bloqueado por 15 minutos.' }]; }
      if (!x || !confere(x, senha)) { falhas.push(Date.now()); DB.falhas[login] = falhas; return ERRADO; }
      if (!x.ativo) return [403, { erro: 'Este login está desativado. Fale com o administrador.' }];
      if (x.deve_trocar_senha && x.senha_provisoria_ate && new Date(x.senha_provisoria_ate) < new Date()) return [403, { erro: 'A senha provisória venceu. Peça uma nova ao administrador.' }];
      delete DB.falhas[login]; x.ultimo_acesso = agora(); auditar(x.id, x.papel, 'login', login);
      var tok = novoToken(x.id);
      return [200, { access_token: tok, refresh_token: tok, deve_trocar_senha: x.deve_trocar_senha }];
    }
    var eu = usuario(uid);
    if (!eu || !eu.ativo) return [401, { erro: 'Sessão inválida. Entre novamente.' }];
    if (ac === 'trocar_senha_inicial') {
      if (!eu.deve_trocar_senha) return [409, { erro: 'Sua senha já foi definida.' }];
      var e1 = senhaForte(c.nova_senha, eu.usuario); if (e1) return [400, { erro: e1 }];
      if (confere(eu, c.nova_senha) && eu.senha != null) return [400, { erro: 'A nova senha precisa ser diferente da provisória.' }];
      eu.senha = String(c.nova_senha); eu.deve_trocar_senha = false; eu.senha_provisoria_ate = null; auditar(eu.id, eu.papel, 'senha_definida', eu.usuario);
      return [200, { ok: true }];
    }
    if (ac === 'minha_senha') {
      if (eu.deve_trocar_senha) return [401, { erro: 'Sessão inválida. Entre novamente.' }];
      var e2 = senhaForte(c.nova_senha, eu.usuario); if (e2) return [400, { erro: e2 }];
      if (!confere(eu, String(c.senha_atual || ''))) { auditar(eu.id, eu.papel, 'senha_troca_recusada', eu.usuario); return [403, { erro: 'A senha atual está incorreta.' }]; }
      if (String(c.nova_senha) === String(c.senha_atual)) return [400, { erro: 'A nova senha precisa ser diferente da atual.' }];
      eu.senha = String(c.nova_senha); auditar(eu.id, eu.papel, 'senha_alterada', eu.usuario); return [200, { ok: true }];
    }
    if (eu.papel !== 'admin' || eu.deve_trocar_senha) return [403, { erro: 'Somente o administrador geral pode fazer isso.' }];
    var ate = function () { return new Date(Date.now() + 72 * 3600000).toISOString(); };
    if (ac === 'criar_usuario') {
      var nu = String(c.usuario || '').trim().toLowerCase(), nn = String(c.nome || '').trim(), np = String(c.papel || '');
      if (!RE_USUARIO.test(nu)) return [400, { erro: 'Usuário: use de 3 a 30 letras minúsculas, números, ponto, hífen ou sublinhado.' }];
      if (nn.length < 2 || nn.length > 80) return [400, { erro: 'Informe o nome completo (2 a 80 caracteres).' }];
      if (['admin', 'patio', 'painel'].indexOf(np) < 0) return [400, { erro: 'Papel inválido.' }];
      var fs = np === 'patio' ? funcoesValidas(c.funcoes || []) : [];
      if (typeof fs === 'string') return [400, { erro: fs }];
      if (np === 'patio' && !fs.length) return [400, { erro: 'Escolha pelo menos uma função para o funcionário do pátio.' }];
      if (DB.usuarios.some(function (y) { return y.usuario === nu; })) return [409, { erro: 'Esse usuário já existe. Escolha outro.' }];
      var sp = provisoria(), id = 'demo-' + nu;
      DB.usuarios.push({ id: id, usuario: nu, nome: nn, papel: np, ativo: true, deve_trocar_senha: true, senha_provisoria_ate: ate(), criado_em: agora(), ultimo_acesso: null, senha: sp });
      gravarFuncoes(id, fs); auditar(eu.id, 'admin', 'usuario_criado', nu + ' (' + np + ')');
      return [200, { ok: true, id: id, senha_provisoria: sp, validade_horas: 72 }];
    }
    var alvo = usuario(String(c.id || ''));
    if ((ac === 'redefinir_senha' || ac === 'alterar_usuario') && !alvo) return [404, { erro: 'Usuário não encontrado.' }];
    if (ac === 'redefinir_senha') {
      if (alvo.id === eu.id) return [400, { erro: 'Para trocar a sua própria senha, use “Minha senha”.' }];
      var s2 = provisoria(); alvo.senha = s2; alvo.deve_trocar_senha = true; alvo.senha_provisoria_ate = ate(); encerrarSessoes(alvo.id);
      auditar(eu.id, 'admin', 'senha_provisoria_gerada', alvo.usuario); return [200, { ok: true, senha_provisoria: s2, validade_horas: 72 }];
    }
    if (ac === 'alterar_usuario') {
      var mud = {};
      if (c.nome !== undefined) { var nome = String(c.nome).trim(); if (nome.length < 2 || nome.length > 80) return [400, { erro: 'Informe o nome completo (2 a 80 caracteres).' }]; if (nome !== alvo.nome) mud.nome = nome; }
      var pp = c.papel === undefined ? alvo.papel : String(c.papel); if (['admin', 'patio', 'painel'].indexOf(pp) < 0) return [400, { erro: 'Papel inválido.' }]; if (pp !== alvo.papel) mud.papel = pp;
      var at = c.ativo === undefined ? alvo.ativo : c.ativo === true; if (at !== alvo.ativo) mud.ativo = at;
      if (alvo.id === eu.id && (mud.papel !== undefined || mud.ativo !== undefined)) return [400, { erro: 'Você não pode desativar nem mudar o papel do seu próprio login.' }];
      if (alvo.papel === 'admin' && alvo.ativo && (pp !== 'admin' || !at) && !DB.usuarios.some(function (y) { return y.id !== alvo.id && y.papel === 'admin' && y.ativo; }))
        return [400, { erro: 'É preciso ter sempre pelo menos um administrador geral ativo.' }];
      var fl = null;
      if (c.funcoes !== undefined || pp === 'patio') { fl = pp === 'patio' ? funcoesValidas(c.funcoes !== undefined ? c.funcoes : funcoesDe(alvo.id)) : []; if (typeof fl === 'string') return [400, { erro: fl }]; if (pp === 'patio' && !fl.length) return [400, { erro: 'Escolha pelo menos uma função para o funcionário do pátio.' }]; }
      Object.keys(mud).forEach(function (k) { alvo[k] = mud[k]; }); if (fl) gravarFuncoes(alvo.id, fl);
      if (mud.ativo === false) encerrarSessoes(alvo.id);
      auditar(eu.id, 'admin', mud.ativo === false ? 'usuario_desativado' : mud.ativo === true ? 'usuario_reativado' : 'usuario_alterado', alvo.usuario);
      return [200, { ok: true }];
    }
    return [400, { erro: 'Ação desconhecida.' }];
  }

  /* Só na demonstração: o login demo.painel pode ser aberto antes de alguém entrar como escritório. Nesse caso a tela da TV
     usa estes dois atalhos para simular a publicação do escritório com os dados fictícios deste navegador. */
  window.demoEscritorioSimulado = {
    operacional: function () { abrir(); return copia(DB.docs.operacional); },
    publicar: function (p) { abrir(); DB.painel = { dados: copia(p), atualizado_em: agora() }; salvar(); }
  };

  /* ---------------- cliente no formato do supabase-js ---------------- */
  var ouvintes = [];
  function cliente() {
    return {
      from: function (t) { return new Consulta(t); },
      rpc: function (nome, args) {
        return depois(null).then(function () {
          if (semRede()) return { data: null, error: new TypeError('Failed to fetch') };
          abrir(); var uid = uidAtual();
          try { var d = rpc(nome, args || {}, uid); salvar(); return { data: copia(d), error: null }; }
          catch (e) { salvar(); return { data: null, error: e }; }
        });
      },
      functions: {
        invoke: function (nome, op) {
          return depois(null).then(function () {
            abrir(); var r;
            try { r = nome === 'admin' ? admin((op && op.body) || {}, uidAtual()) : [404, { erro: 'Função não encontrada.' }]; }
            catch (e) { r = [500, { erro: 'Não foi possível concluir.' }]; }
            salvar();
            if (r[0] < 300) return { data: r[1], error: null };
            return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: r[0], json: function () { return Promise.resolve(r[1]); } } } };
          });
        }
      },
      auth: {
        setSession: function (s) {
          return depois(null).then(function () {
            abrir(); var uid = DB.sessoes[s && s.access_token];
            if (!uid) return { data: { session: null }, error: { message: 'Sessão inválida.' } };
            var ses = { access_token: s.access_token, refresh_token: s.access_token, user: { id: uid } };
            if (GUARDA) GUARDA.setItem(SESSAO, JSON.stringify(ses)); else gravar(SESSAO, JSON.stringify(ses)); return { data: { session: ses, user: ses.user }, error: null };
          });
        },
        getSession: function () { return depois(null).then(function () { abrir(); return { data: { session: sessaoAtual() }, error: null }; }); },
        getUser: function () { return depois(null).then(function () { abrir(); var u = uidAtual(); return u ? { data: { user: { id: u } }, error: null } : { data: { user: null }, error: { status: 403, code: 'session_not_found', message: 'Session not found' } }; }); },
        refreshSession: function () { return this.getSession(); },
        stopAutoRefresh: function () { return Promise.resolve(); },
        signOut: function () {
          return depois(null).then(function () {
            abrir(); var s = sessaoAtual(); if (s) { delete DB.sessoes[s.access_token]; salvar(); }
            if (GUARDA) GUARDA.removeItem(SESSAO); else apagar(SESSAO); ouvintes.forEach(function (f) { try { f('SIGNED_OUT', null); } catch (e) {} }); return { error: null };
          });
        },
        onAuthStateChange: function (f) { ouvintes.push(f); return { data: { subscription: { unsubscribe: function () { ouvintes = ouvintes.filter(function (x) { return x !== f; }); } } } }; }
      },
      storage: {
        from: function (balde) {
          if (balde === 'financeiro') { // só o administrador, como no banco
            var fora = function () { abrir(); return papel(uidAtual()) === 'admin' ? null : { data: null, error: { statusCode: '403', message: 'new row violates row-level security policy' } }; };
            return {
              upload: function (p, a) { return depois(null).then(function () { return fora() || new Promise(function (ok, no) { var l = new FileReader(); l.onload = function () { gravar(FOTO + 'fin-' + p, l.result); ok({ data: { path: p }, error: null }); }; l.onerror = no; l.readAsDataURL(a); }); }); },
              createSignedUrl: function (p) { return depois(null).then(function () { return fora() || fetch(ler(FOTO + 'fin-' + p)).then(function (x) { return x.blob(); }).then(function (b) { return { data: { signedUrl: URL.createObjectURL(b) }, error: null }; }); }); },
              remove: function (l) { return depois(null).then(function () { return fora() || (l.forEach(function (p) { try { localStorage.removeItem(FOTO + 'fin-' + p); } catch (e) {} }), { data: [], error: null }); }); }
            };
          }
          return {
            upload: function (path, blob) {
              return depois(null).then(function () {
                abrir(); var uid = uidAtual();
                var t = DB.os_tarefas.find(function (x) { return path.indexOf(x.os_id + '/' + x.id + '/') === 0; });
                if (!t || t.responsavel !== uid) return { data: null, error: { statusCode: '403', message: 'new row violates row-level security policy' } };
                return lerArquivo(blob).then(function (url) { gravar(FOTO + path, url); return { data: { path: path }, error: null }; });
              });
            },
            createSignedUrls: function (paths) {
              return depois(null).then(function () {
                abrir(); if (!papel(uidAtual())) return { data: null, error: { message: 'Sem permissão.' } };
                return { data: paths.map(function (p) { return { path: p, signedUrl: ler(FOTO + p) || '', error: null }; }), error: null };
              });
            }
          };
        }
      },
      channel: function () { return { on: function () { return this; }, subscribe: function (f) { if (f) setTimeout(function () { f('SUBSCRIBED'); }, 0); return this; }, unsubscribe: function () {} }; },
      removeChannel: function () { return Promise.resolve('ok'); }
    };
  }
  window.supabase = { createClient: function (url, chave, op) { var a = (op && op.auth) || {}; if (a.storage) { GUARDA = a.storage; SESSAO = a.storageKey || SESSAO; } abrir(); return cliente(); } };
  window.DEMO = { restaurar: function () { restaurar(); }, banco: function () { return abrir(); }, cenario: function (c) { if (c) { if (!CENARIOS[c]) throw new Error('Cenário inválido'); restaurar(c); } return cenario(); }, CENARIOS: CENARIOS };

  /* ---------------- aviso de demonstração na tela ---------------- */
  var css = '.demo-tag{display:inline-flex;align-items:center;gap:8px;background:#fff4d6;color:#6b4a00;border:1px solid #f0cf7a;border-radius:99px;padding:3px 6px 3px 12px;font-size:12.5px;font-weight:600}' +
    '.demo-tag select,.demo-dica select{border:1px solid #c99a2e;border-radius:99px;background:#fff;color:#4d3600;font:inherit;font-size:12px;padding:2px 6px}' +
    '.demo-tag button{border:0;background:#6b4a00;color:#fff;border-radius:99px;padding:4px 10px;font:inherit;font-size:12px;cursor:pointer}' +
    '.demo-dica{background:#fff4d6;color:#4d3600;border:1px solid #f0cf7a;border-radius:10px;padding:10px 12px;font-size:13.5px;line-height:1.45}' +
    '.demo-dica b{font-weight:700}.demo-dica button{margin:6px 6px 0 0;border:1px solid #c99a2e;background:#fff;color:#4d3600;border-radius:8px;padding:6px 10px;font:inherit;font-size:13px;cursor:pointer}';
  function restaurarComAviso() { if (window.confirm('Apagar tudo o que foi feito nesta demonstração e voltar aos dados fictícios iniciais?')) { restaurar(); location.hash = ''; location.reload(); } }
  window.demoRestaurar = restaurarComAviso;
  window.demoTrocarCenario = function (c) {
    if (c === cenario()) return;
    if (!window.confirm('Trocar para o cenário "' + CENARIOS[c] + '"? O que foi feito nesta demonstração será apagado e os dados fictícios do cenário serão carregados.')) { var s = document.getElementById('demo_cen'); if (s) s.value = cenario(); return; }
    restaurar(c); location.hash = ''; location.reload();
  };
  function seletorCenario() { return '<select id="demo_cen" aria-label="Cenário da demonstração" onchange="demoTrocarCenario(this.value)">' + Object.keys(CENARIOS).map(function (k) { return '<option value="' + k + '"' + (k === cenario() ? ' selected' : '') + '>' + CENARIOS[k] + '</option>'; }).join('') + '</select>'; }
  window.demoUsuario = function (u) { var i = document.getElementById('lg_u'), s = document.getElementById('lg_s'); if (i) i.value = u; if (s) { s.value = 'demonstracao'; s.focus(); } };
  function dicaLogin() {
    var f = document.querySelector('#login form'); if (!f || f.querySelector('.demo-dica') || !document.getElementById('lg_u')) return;
    var d = document.createElement('div'); d.className = 'demo-dica';
    d.innerHTML = '<b>Ambiente de demonstração</b> com dados fictícios, salvos só neste navegador. Nada é enviado a ninguém.<br>' +
      'Usuários: <b>demo.admin</b> (administrador geral, vê tudo), <b>demo.patio</b> (pátio, pintor) e <b>demo.painel</b> (TV da oficina, só leitura; mostra o que o escritório publicou). Nos usuários de demonstração qualquer senha serve.<br>' +
      'Cenário: ' + seletorCenario().replace('id="demo_cen"', 'id="demo_cen_l"') + ' <span style="font-size:12.5px">(equipe reduzida: um lanterneiro que também prepara e pinta, um pintor, um montador, um ajudante, polidores parceiros; sem segundo pintor; 8h30 por dia)</span><br>' +
      '<button type="button" onclick="demoUsuario(\'demo.admin\')">Usar demo.admin</button><button type="button" onclick="demoUsuario(\'demo.patio\')">Usar demo.patio</button><button type="button" onclick="demoUsuario(\'demo.painel\')">Usar demo.painel (TV)</button>';
    var mb = f.querySelector('.mb'); if (mb) mb.insertBefore(d, mb.firstChild);
  }
  document.addEventListener('DOMContentLoaded', function () {
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    var top = document.querySelector('.top');
    if (top) { var tag = document.createElement('span'); tag.className = 'demo-tag'; tag.innerHTML = 'Demonstração · dados fictícios ' + seletorCenario() + ' <button type="button" onclick="demoRestaurar()">Restaurar dados</button>'; top.insertBefore(tag, top.children[1] || null); }
    var L = document.getElementById('login'); if (L) { new MutationObserver(dicaLogin).observe(L, { childList: true, subtree: true }); dicaLogin(); }
  });

  // tipo de serviço pelo texto (mesmas palavras-chave do sistema)
  function tipoServ(s) { s = String(s).toLowerCase();
    if (/lavagem interm/.test(s)) return 'lavagem'; if (/lavagem final/.test(s)) return 'higienizacao';
    if (/desmont/.test(s)) return 'desmontagem'; if (/lanterna\b|farol|retrovisor/.test(s)) return 'montagem'; if (/lanternag|martelinho|funil|solda/.test(s)) return 'lanternagem'; if (/prepar|massa|lix/.test(s)) return 'preparacao';
    if (/pint|retoque|verniz/.test(s)) return 'pintura'; if (/polim|vitrif|cristaliz/.test(s)) return 'polimento'; if (/higien|lavag|limpez/.test(s)) return 'higienizacao';
    if (/troca|mont|alinham|friso|lanterna|retrovisor/.test(s)) return 'montagem'; return 'outro'; }

  /* ================= dados fictícios iniciais ================= */
  function semente(cen) {
    var RED = cen === 'reduzida'; // equipe reduzida: sem segundo pintor, ninguém exclusivo de preparação ou polimento
    var H = new Date(); H.setHours(0, 0, 0, 0);
    function dia(n, h, m) { var x = new Date(H); x.setDate(x.getDate() + n); if (h != null) x.setHours(h, m || 0, 0, 0); return x; }
    function iso(n, h, m) { return dia(n, h, m).toISOString(); }
    function fdBR(n) { return dia(n).toLocaleDateString('pt-BR'); }
    var ADM = 'demo-u-admin';
    // logins (usuários e acesso)
    var U = [
      [ADM, 'demo.admin', 'Paula Mendes', 'admin', [], true, false],
      ['demo-u-rafael', 'demo.patio', 'Rafael Costa', 'patio', [3], true, false],
      ['demo-u-marcos', 'marcos.lima', 'Marcos Lima', 'patio', [1, 5], true, false],
      ['demo-u-joao', 'joao.pereira', 'João Pereira', 'patio', [2], true, false],
      ['demo-u-diego', 'diego.santos', 'Diego Santos', 'patio', [4], true, false],
      ['demo-u-luis', 'luis.ferreira', 'Luís Ferreira', 'patio', [7], true, false],
      ['demo-u-andre', 'andre.rocha', 'André Rocha', 'patio', [6, 5], true, false],
      ['demo-u-bruno', 'bruno.alves', 'Bruno Alves', 'patio', [3], true, true],
      ['demo-u-carla', 'carla.nunes', 'Carla Nunes', 'patio', [7], false, false],
      ['demo-u-tv', 'demo.painel', 'TV da oficina', 'painel', [], true, false]
    ];
    if (RED) U.forEach(function (u) {
      if (u[0] === 'demo-u-marcos') u[4] = [1, 2, 3];      // lanterneiro que também prepara e pinta
      if (u[0] === 'demo-u-rafael') u[4] = [3, 2];         // pintor que faz a própria preparação
      if (u[0] === 'demo-u-andre') u[4] = [5];             // montador e desmontador
      if (u[0] === 'demo-u-luis') u[4] = [7];              // ajudante geral (lava; ajuda no lixamento)
      if (['demo-u-joao', 'demo-u-diego', 'demo-u-bruno'].indexOf(u[0]) >= 0) { u[5] = false; u[6] = false; } // fora deste cenário
    });
    var usuarios = U.map(function (u, i) {
      return { id: u[0], usuario: u[1], nome: u[2], papel: u[3], ativo: u[5], deve_trocar_senha: u[6], senha_provisoria_ate: u[6] ? iso(2, 18) : null,
        criado_em: iso(-200 + i * 9, 9), ultimo_acesso: u[5] && !u[6] ? iso(-(i % 3), 7 + i, 10) : null, senha: null };
    });
    var uf = []; U.forEach(function (u) { u[4].forEach(function (f) { uf.push({ usuario_id: u[0], funcao_id: f }); }); });
    var funcoes = ['Funileiro', 'Preparador', 'Pintor', 'Polidor', 'Montador', 'Eletricista', 'Lavador'].map(function (n, i) { return { id: i + 1, nome: n, ativo: true }; });

    // equipe (RH)
    var FUNC = [
      ['Paula Mendes', 'Administração', -1460, 4200, 0], ['Fernanda Dias', 'Recepção', -610, 2300, 0], ['Rafael Costa', 'Pintor', -1180, 3600, 41],
      ['Bruno Alves', 'Pintor', -12, 2900, 0], ['Marcos Lima', 'Lanternagem', -2150, 3800, 57], ['João Pereira', 'Preparador de superfícies', -890, 2800, 38],
      ['Diego Santos', 'Polidor', -520, 2700, 29], ['Luís Ferreira', 'Lavador', -300, 1900, 44], ['André Rocha', 'Lanternagem', -760, 3100, 22], ['Carla Nunes', 'Lavador', -400, 1900, 18]
    ].map(function (f, i) {
      var adm = dia(f[2]);
      if (RED) f[1] = { 1: 'Administrativo', 2: 'Pintor', 4: 'Lanterneiro (prepara e pinta)', 7: 'Ajudante geral', 8: 'Montador e desmontador' }[i] || f[1];
      return { id: i + 1, nome: f[0], cargo: f[1], adm: adm.toISOString(), situ: i === 9 || (RED && (i === 3 || i === 5 || i === 6)) ? 'Desligado' : 'Ativo',
        tarefas: f[4], salario: f[3], cpf: '—', tel: '(33) 90000-02' + String(10 + i), hist: ['Admitido(a) como ' + f[1] + ' (' + adm.getFullYear() + ')'] };
    });

    // clientes
    var CLI = ['Marcelo Andrade', 'Juliana Ribeiro', 'Roberto Carvalho', 'Eduardo Martins', 'Sérgio Barbosa', 'Luciana Freitas', 'Thiago Moreira', 'Vanessa Cardoso',
      'Fábio Teixeira', 'Cristina Lopes', 'Rodrigo Pinto', 'Aline Correia', 'Leandro Batista', 'Transportadora Exemplo Ltda', 'Mariana Duarte', 'Henrique Prado'];
    var CIDADES = ['Governador Valadares', 'Governador Valadares', 'Governador Valadares', 'Itanhomi', 'Governador Valadares', 'Conselheiro Pena', 'Governador Valadares', 'Engenheiro Caldas'];
    var CLIENTES = CLI.map(function (n, i) {
      return { nome: n, tel: '(33) 90000-01' + String(10 + i), email: n.split(' ')[0].toLowerCase().normalize('NFD').replace(/[^a-z]/g, '') + '@example.com', cidade: CIDADES[i % CIDADES.length] + ' - MG', desde: iso(-40 - i * 23) };
    });

    // 20 veículos: [cliente, veículo, placa, cor, origem, etapa, entrou há (dias), previsão (dias a partir de hoje), dias na etapa atual, serviços, valor, mão de obra]
    var V = [
      [0, 'Onix 1.0 LT 2021', 'DMO1A01', 'Branco', 'Particular', 0, 1, 9, 1, ['Lanternagem para-choque traseiro', 'Pintura para-choque traseiro'], 1650, 900],
      [1, 'HB20 Vision 2020', 'DMO2B02', 'Prata', 'Porto Seguro', 0, 2, 12, 2, ['Lanternagem porta dianteira direita', 'Pintura porta e paralama', 'Polimento lateral'], 3420, 1500],
      [2, 'Corolla XEi 2019', 'DMO3C03', 'Preto', 'Particular', 0, 4, 11, 4, ['Pintura do capô', 'Polimento geral'], 2280, 1300],
      [3, 'Strada Volcano 2022', 'DMO4D04', 'Vermelho', 'Azul Seguros', 1, 6, 5, 5, ['Troca do para-choque dianteiro', 'Lanternagem paralama esquerdo', 'Pintura frente'], 5870, 2100],
      [4, 'Compass Longitude 2021', 'DMO5E05', 'Cinza', 'Bradesco Seguros', 1, 12, -2, 9, ['Troca da tampa traseira', 'Pintura traseira', 'Alinhamento do porta-malas'], 7940, 2600],
      [5, 'Gol 1.6 2018', 'DMO6F06', 'Branco', 'Particular', 2, 5, 6, 1, ['Martelinho de ouro no teto', 'Polimento'], 980, 750],
      [6, 'Argo Drive 2022', 'DMO7G07', 'Azul', 'Tokio Marine', 3, 9, 4, 2, ['Lanternagem lateral esquerda', 'Pintura duas portas', 'Polimento lateral'], 4650, 2200],
      [7, 'Hilux SRV 2020', 'DMO8H08', 'Prata', 'Particular', 3, 16, -3, 6, ['Lanternagem caçamba', 'Pintura caçamba', 'Troca de lanterna'], 6120, 2800],
      [8, 'Kwid Zen 2023', 'DMO9J09', 'Laranja', 'HDI Seguros', 4, 8, 3, 1, ['Lanternagem para-lama dianteiro', 'Pintura frente'], 2890, 1350],
      [9, 'Renegade Sport 2019', 'DMO0K10', 'Verde', 'Particular', 4, 10, 2, 2, ['Repintura do teto', 'Polimento'], 3150, 1700],
      [13, 'Cruze LT 2018', 'DMO1L11', 'Preto', 'Porto Seguro', 5, 14, 1, 1, ['Lanternagem porta traseira', 'Pintura lateral direita', 'Polimento'], 4380, 1900],
      [10, 'T-Cross Comfortline 2022', 'DMO2M12', 'Branco', 'Particular', 5, 13, -1, 4, ['Pintura completa do para-choque', 'Retoque de riscos'], 1890, 1100],
      [11, 'Toro Freedom 2021', 'DMO3N13', 'Cinza', 'Azul Seguros', 6, 15, 2, 1, ['Lanternagem paralama traseiro', 'Pintura traseira', 'Polimento geral'], 5230, 2300],
      [12, 'Civic EXL 2017', 'DMO4P14', 'Prata', 'Particular', 7, 18, -4, 5, ['Troca do retrovisor', 'Pintura do retrovisor', 'Montagem de friso'], 1460, 700],
      [14, 'Polo TSI 2023', 'DMO5Q15', 'Vermelho', 'Bradesco Seguros', 8, 17, 1, 1, ['Lanternagem porta dianteira', 'Pintura porta', 'Higienização interna'], 3760, 1650],
      [15, 'Creta Action 2022', 'DMO6R16', 'Azul', 'Particular', 9, 20, 0, 1, ['Polimento técnico', 'Vitrificação'], 1580, 1580],
      [0, 'Saveiro Robust 2020', 'DMO7S17', 'Branco', 'Particular', 10, 34, -24, 0, ['Lanternagem caçamba', 'Pintura caçamba'], 2650, 1400],
      [4, 'Sandero Stepway 2019', 'DMO8T18', 'Marrom', 'Tokio Marine', 10, 52, -38, 0, ['Troca do capô', 'Pintura frente', 'Polimento'], 5480, 2100],
      [6, 'Tracker Premier 2023', 'DMO9U19', 'Preto', 'Particular', 10, 75, -63, 0, ['Repintura do para-choque', 'Polimento geral'], 2150, 1250],
      [8, 'Fiesta SE 2016', 'DMO0V20', 'Prata', 'Particular', 10, 21, -16, 0, ['Lanternagem porta traseira esquerda', 'Pintura porta'], 0, 0]
    ];
    var NOMES_ETAPA = ['Aguardando autorização', 'Aguardando peças', 'Aguardando início', 'Em lanternagem', 'Em preparação', 'Em pintura', 'Em polimento', 'Em montagem', 'Acabamento e higienização', 'Pronto para entrega', 'Entregue ao cliente'];
    var ESTOQUE = [
      ['P-1001', 'Massa poliéster 800 g', 14, 6, 38.9, 'Distribuidora de Tintas Exemplo'], ['P-1002', 'Primer PU cinza 900 ml', 4, 5, 96.5, 'Distribuidora de Tintas Exemplo'],
      ['P-1003', 'Verniz alto sólido 5 L', 3, 2, 412, 'Distribuidora de Tintas Exemplo'], ['P-1004', 'Catalisador de verniz 2,5 L', 2, 2, 198, 'Distribuidora de Tintas Exemplo'],
      ['P-1005', 'Thinner 5 L', 9, 4, 89.9, 'Comercial Automotivo Exemplo'], ['P-1006', 'Lixa d’água 1200 (folha)', 120, 50, 2.4, 'Comercial Automotivo Exemplo'],
      ['P-1007', 'Disco de lixa P320', 35, 40, 3.1, 'Comercial Automotivo Exemplo'], ['P-1008', 'Fita crepe 48 mm', 18, 10, 11.5, 'Comercial Automotivo Exemplo'],
      ['P-1009', 'Papel de mascaramento 40 cm', 6, 4, 74, 'Comercial Automotivo Exemplo'], ['P-1010', 'Tinta base prata (litro)', 5, 3, 186, 'Distribuidora de Tintas Exemplo'],
      ['P-1011', 'Tinta base branca (litro)', 7, 3, 168, 'Distribuidora de Tintas Exemplo'], ['P-1012', 'Boina de lã para polimento', 3, 4, 62, 'Polimentos Exemplo'],
      ['P-1013', 'Massa de polir nº 2 1 kg', 5, 3, 79, 'Polimentos Exemplo'], ['P-1014', 'Desengraxante 5 L', 4, 2, 55, 'Comercial Automotivo Exemplo'],
      ['P-1015', 'Clipes de para-choque (pacote 50)', 8, 3, 34, 'Auto Peças Exemplo']
    ].map(function (p) { return { cod: p[0], nome: p[1], qtd: p[2], min: p[3], custo: p[4], forn: p[5], origem: 'Oficina' }; });
    var EQUIPE_ETAPA = { 3: 'Marcos Lima', 4: 'João Pereira', 5: 'Rafael Costa', 6: 'Diego Santos', 7: 'André Rocha', 8: 'Luís Ferreira' };
    var ocupadoT = {}, OS = [], osFin = {}, MOVS = [], TAR = [], EVT = [], seqT = 0, seqE = 0, FIN = [], fin = 0;
    var PECAS_OS = { 3: [['Para-choque dianteiro', 'Seguradora', false], ['Grade do para-choque', 'Seguradora', true]], 4: [['Tampa traseira', 'Seguradora', false], ['Emblema traseiro', 'Seguradora', false], ['Lanterna traseira direita', 'Cliente', true]],
      7: [['Lanterna traseira esquerda', 'Oficina', false]], 13: [['Retrovisor direito', 'Cliente', true]], 17: [['Capô', 'Seguradora', true]], 14: [['Moldura da porta', 'Seguradora', true]] };
    V.forEach(function (v, i) {
      var id = 1001 + i, e = v[5], cli = CLI[v[0]], ent = -v[6], seg = v[4] !== 'Particular', recusado = i === 19;
      var o = { id: id, cliente: cli, tel: CLIENTES[v[0]].tel, veiculo: v[1], placa: v[2], cor: v[3], origem: v[4], sinistro: seg ? 'DEMO-' + (48210 + i * 7) : '', etapa: e,
        entrada: iso(ent), previsao: iso(v[7]), desdeEtapa: iso(-v[8]), entregue: e === 10 ? iso(v[7] + (i === 18 ? 1 : 0)) : null, sol: v[9], obs: '', hist: [], tempos: [], pecas: [],
        previsaoConfirmada: e >= 3 && i % 2 === 0 };
      if (recusado) o.obs = 'Orçamento recusado pelo cliente. Veículo devolvido sem reparo.';
      if (i === 4) o.obs = 'Aguardando a seguradora enviar a tampa traseira (pedido feito em ' + fdBR(-8) + ').';
      if (i === 7) o.obs = 'Cliente pediu para priorizar: viagem marcada.';
      // linha do tempo das etapas
      var t = ent;
      o.hist.push({ dt: iso(ent, 8, 15), quem: 'Fernanda Dias', txt: 'Veículo recebido na oficina' });
      var dur = Math.max(e, 1), total = Math.max(v[6] - v[8], 0);
      for (var k = 0; k < e; k++) {
        var dd = e === 10 ? Math.max(1, Math.round((v[6] - Math.max(-v[7], 0)) / 10)) : Math.round(total / dur);
        if (recusado) dd = k === 0 ? 3 : 0;
        o.tempos.push(dd); t += dd;
        if (recusado && k > 0) continue;
        o.hist.push({ dt: iso(Math.min(t, 0), 9 + (k % 7), 30), quem: k < 2 || k >= 9 ? 'Paula Mendes' : EQUIPE_ETAPA[k] || 'Paula Mendes', txt: 'Etapa alterada: ' + NOMES_ETAPA[k] + ' → ' + NOMES_ETAPA[recusado ? 10 : k + 1] });
        if (recusado) break;
      }
      if (recusado) { o.tempos = [3, 0, 0, 0, 0, 0, 0, 0, 0, 0]; o.desdeEtapa = iso(ent + 3); o.entregue = iso(ent + 3); }
      (PECAS_OS[i] || []).forEach(function (p, j) { o.pecas.push({ cod: '—', nome: p[0], qtd: 1, origem: p[1], orc: seg, chegou: p[2], chegouEm: p[2] ? iso(Math.min(ent + 2 + j, 0)) : null }); });
      if (e >= 4 && !recusado) { var pe = ESTOQUE[i % 3 === 0 ? 0 : 1]; o.pecas.push({ cod: pe.cod, nome: pe.nome, qtd: 1, origem: 'Oficina' }); MOVS.push({ dt: iso(ent + 3, 10, 20), cod: pe.cod, nome: pe.nome, tipo: 'Saída', qtd: 1, os: id, quem: 'João Pereira' }); }
      if (seg && !recusado) { o.orcNum = String(3120450 + i * 37); o.orcData = fdBR(ent); }
      OS.push(o);
      var custos = []; if (i === 7) custos.push({ desc: 'Solda da caçamba (terceirizado)', valor: 380 }); if (i === 17) custos.push({ desc: 'Guincho até a oficina', valor: 250 });
      var recebido = e === 10 && !recusado ? v[10] : e === 9 ? Math.round(v[10] * 0.5) : (i === 12 || i === 10) && !seg ? Math.round(v[10] * 0.3) : 0;
      osFin[id] = { cobrado: v[10], recebido: recebido, mo: v[11], custos: custos,
        pecasCusto: o.pecas.map(function (p) { return p.origem === 'Oficina' ? (ESTOQUE.find(function (x) { return x.cod === p.cod; }) || { custo: 120 }).custo : 0; }),
        pecasPreco: o.pecas.map(function (p) { return p.origem === 'Seguradora' ? 420 + (i * 37) % 600 : 0; }),
        orc: seg && !recusado ? { totalPecas: Math.round(v[10] - v[11]), totalMO: v[11], totalGeral: v[10], horasMO: Math.round(v[11] / 95 * 10) / 10 } : null };
      // recebimentos no financeiro
      if (recebido) FIN.push({ id: ++fin, t: 'r', desc: 'Recebimento OS ' + id + ' — ' + v[1].split(' ').slice(0, 2).join(' '), parte: seg ? v[4] : cli, cat: seg ? 'Seguradora' : 'Serviços', os: id, valor: recebido,
        venc: e === 10 ? o.entregue : iso(-2), pag: e === 10 ? o.entregue : iso(-2), forma: seg ? 'Transferência' : ['PIX', 'Cartão de crédito', 'Dinheiro'][i % 3] });
      if (seg && e >= 5 && e < 10) FIN.push({ id: ++fin, t: 'r', desc: 'Franquia/reparo OS ' + id + ' — ' + v[4], parte: v[4], cat: 'Seguradora', os: id, valor: v[10], venc: iso(v[7] + 20), pag: null, forma: 'Transferência' });
      if (custos.length) FIN.push({ id: ++fin, t: 'p', desc: custos[0].desc + ' (OS ' + id + ')', parte: i === 7 ? 'Solda Exemplo' : 'Guincho Exemplo', cat: 'Serviços', os: id, valor: custos[0].valor, venc: iso(i === 7 ? 4 : -30), pag: i === 7 ? null : iso(-30), forma: 'Boleto' });
      // tarefas do pátio (quem fez cada parte)
      if (e >= 2 && !recusado) {
        var PARTES = [['Lanternagem', 1, 'demo-u-marcos', 3], ['Preparação', 2, RED ? 'demo-u-rafael' : 'demo-u-joao', 4], ['Pintura', 3, 'demo-u-rafael', 5], ['Polimento', 4, RED ? null : 'demo-u-diego', 6], ['Montagem', 5, 'demo-u-andre', 7], ['Lavagem e higienização', 7, 'demo-u-luis', 8]];
        PARTES.forEach(function (pa, j) {
          var etapaParte = pa[3], sit = e > etapaParte ? 'concluida' : e === etapaParte ? 'em_andamento' : 'pendente';
          if (sit === 'em_andamento') { if (!pa[2] || ocupadoT[pa[2]] || i === 8) sit = 'pendente'; else ocupadoT[pa[2]] = 1; } // uma tarefa em andamento por pessoa (polimento sem login: parceiro)
          var livre = sit === 'pendente' && j % 2 === 1;
          var base = ent + 1 + j * Math.max(1, Math.floor(v[6] / 8));
          var tt = { id: ++seqT, os_id: id, ordem: j + 1, descricao: pa[0] + (function () { var s = v[9].filter(function (x) { return tipoServ(x) === tipoServ(pa[0]); })[0]; return s ? ' — ' + s.toLowerCase() : ''; })(), funcao_id: pa[1], responsavel: livre ? null : pa[2], situacao: sit,
            iniciada_em: sit !== 'pendente' ? iso(Math.min(base, 0), 8, 10 + j) : null, concluida_em: sit === 'concluida' ? iso(Math.min(base + 1, 0), 16, 5 * j) : null, concluida_por: sit === 'concluida' ? pa[2] : null,
            observacao: sit === 'concluida' && j === 2 ? 'Cor conferida com o padrão do fabricante.' : null, fotos: [], criado_em: iso(ent, 9, 0), criado_por: ADM };
          if (i === 7 && j === 0 && !ocupadoT['demo-u-marcos-h']) { tt.situacao = 'pendente'; tt.iniciada_em = null; } // Hilux atrasada: lanternagem ainda em andamento
          TAR.push(tt);
          var ev = function (tipo, quando, por, para, det) { EVT.push({ id: ++seqE, tarefa_id: tt.id, os_id: id, tipo: tipo, usuario: por, para: para || null, detalhe: det || null, criado_em: quando }); };
          ev('criada', tt.criado_em, ADM);
          if (tt.responsavel) ev('designada', tt.criado_em, ADM, tt.responsavel);
          if (tt.iniciada_em) ev('iniciada', tt.iniciada_em, tt.responsavel);
          if (tt.concluida_em) ev('concluida', tt.concluida_em, tt.responsavel);
        });
      }
    });
    // movimentações de estoque: compras
    ESTOQUE.forEach(function (p, i) { if (i % 2 === 0) MOVS.push({ dt: iso(-25 + i, 11, 0), cod: p.cod, nome: p.nome, tipo: 'Entrada', qtd: Math.max(2, Math.round(p.min * 1.5)), os: null, quem: 'Paula Mendes' }); });
    MOVS.sort(function (a, b) { return a.dt < b.dt ? 1 : -1; });

    // financeiro fictício: despesas por mês de competência, folha por funcionário e receitas avulsas
    var ymx = function (n, dd) { var x = new Date(H.getFullYear(), H.getMonth() + n, 1), u = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); if (dd) x.setDate(Math.min(dd, u)); return x; };
    var cmp = function (n) { var x = ymx(n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); };
    var REC = [], despesa = function (d) { var f = Object.assign({ id: ++fin, t: 'p', os: null, pag: null, forma: 'Boleto', parte: '—', obs: '' }, d); f.venc = f.venc.toISOString(); if (f.pag) f.pag = f.pag.toISOString(); FIN.push(f); return f; };
    var hoje0 = new Date(H.getFullYear(), H.getMonth(), H.getDate()), seVenceu = function (x) { return x <= hoje0 ? x : null; };
    [['Aluguel do galpão', 'Aluguel', 'Imobiliária Exemplo', 3800, 10], ['Internet e telefone', 'Internet e telefone', 'Provedor de internet', 189.9, 15], ['Contador', 'Outras despesas', 'Escritório de contabilidade', 650, 10], ['Energia elétrica (cabine de pintura)', 'Energia elétrica', 'Companhia de energia', null, 20]].forEach(function (c, i) {
      REC.push({ id: i + 1, desc: c[0], cat: c[1], valor: c[3], dia: c[4], dm: 0, parte: c[2], forma: 'Boleto', tipo: null, ini: cmp(-3), fim: null, pulados: [] });
      for (var n = -3; n <= 1; n++) { var x = ymx(n, c[4]), v = c[3] != null ? c[3] : n < 1 ? 1460 + n * 45 : null, f = despesa({ desc: c[0], cat: c[1], parte: c[2], comp: cmp(n), venc: x, valor: v || 0, pag: v ? seVenceu(x) : null, rec: i + 1 }); if (v == null) f.semValor = true; }
    });
    for (var mm = -3; mm <= 0; mm++) {
      [['Água e esgoto', 'Água', 'Serviço de água', 310, 12], ['Compra de tintas e vernizes', 'Materiais e insumos', 'Distribuidora de Tintas Exemplo', 2380 + mm * 110, 8], ['Imposto mensal (exemplo)', 'Impostos e taxas', '—', 2900 + mm * 60, 20]].forEach(function (c) { var x = ymx(mm, c[4]); despesa({ desc: c[0], cat: c[1], parte: c[2], comp: cmp(mm), venc: x, valor: c[3], pag: seVenceu(x) }); });
      FUNC.forEach(function (f) { if (f.situ !== 'Ativo' || new Date(f.adm) >= ymx(mm + 1)) return; var x = ymx(mm + 1, 5); despesa({ desc: 'Salário — ' + f.nome, cat: 'Pagamento dos funcionários', parte: f.nome, func: f.id, nat: 'salario', comp: cmp(mm), venc: x, valor: f.salario, pag: seVenceu(x), forma: 'PIX' }); });
    }
    (function () { var dt = dia(-15), c = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0'), s = FIN.find(function (f) { return f.func === 5 && f.comp === c; }); // adiantamento já pago (recibo nº 1)
      if (s) { s.valor -= 1500; despesa({ desc: s.desc, cat: s.cat, parte: s.parte, func: 5, nat: 'salario', comp: c, venc: new Date(s.venc), valor: 1500, pag: dt, forma: 'PIX', recibo: 1, obs: 'Recibo nº 0001' }); } })();
    [0, 1, 2].forEach(function (k) { var x = ymx(k - 1, 25); despesa({ desc: 'Compressor novo (' + (k + 1) + '/3)', cat: 'Equipamentos e manutenção', parte: 'Compressores Exemplo', comp: cmp(k - 1), venc: x, valor: 540, pag: k ? null : seVenceu(x), parc: { n: k + 1, de: 3, g: 1 } }); });
    despesa({ desc: 'Lixas, fitas e mascaramento', cat: 'Peças', parte: 'Comercial Automotivo Exemplo', venc: dia(-1), valor: 860, forma: 'PIX' }); // lançamento no formato antigo, sem competência
    var CONTAS = [
      ['r', 'Polimento avulso — balcão', 'Cliente de balcão', 'Serviços', 350, -5, -5, 'PIX'], ['r', 'Retoque de riscos — balcão', 'Cliente de balcão', 'Serviços', 220, -11, -11, 'Dinheiro'],
      ['r', 'Reparo de frota (3 vans)', 'Transportadora Exemplo Ltda', 'Serviços', 4800, -4, null, 'Boleto'], ['r', 'Reparo de frota (2 caminhonetes)', 'Transportadora Exemplo Ltda', 'Serviços', 3900, 18, null, 'Boleto']
    ];
    CONTAS.forEach(function (c) { FIN.push({ id: ++fin, t: c[0], desc: c[1], parte: c[2], cat: c[3], os: null, valor: c[4], venc: iso(c[5]), pag: c[6] == null ? null : iso(c[6]), forma: c[7] }); });
    for (mm = -3; mm <= 0; mm++) { var xf = ymx(mm, 3); FIN.push({ id: ++fin, t: 'r', desc: 'Contrato mensal de frota (exemplo)', parte: 'Transportadora Exemplo Ltda', cat: 'Serviços', os: null, valor: 44500 + mm * 1300, venc: xf.toISOString(), pag: seVenceu(xf) && xf.toISOString(), forma: 'Transferência' }); }
    var CAIXA = [{ dt: iso(-20, 10), desc: 'Aporte para capital de giro', tipo: 'e', valor: 5000 }, { dt: iso(-9, 15), desc: 'Compra de material de limpeza', tipo: 's', valor: 186.4 }, { dt: iso(-2, 17), desc: 'Lanche da equipe (meta batida)', tipo: 's', valor: 142 }];
    var hojeISO = iso(0);
    var RECIBOS = [
      { n: 1, tipo: 'Adiantamento', nome: 'Marcos Lima', ref: 'adiantamento quinzenal', bruto: 1500, desc: 0, forma: 'PIX', data: iso(-15) },
      { n: 2, tipo: 'Salário mensal', nome: 'João Pereira', ref: 'salário do mês anterior', bruto: 2800, desc: 224, forma: 'Transferência', data: iso(-14) },
      { n: 3, tipo: 'Recibo de cliente', nome: 'Sérgio Barbosa', ref: 'OS 1017 — lanternagem e pintura da caçamba', bruto: 2650, desc: 0, forma: 'PIX', data: OS[16].entregue },
      { n: 4, tipo: 'Pagamento a fornecedor', nome: 'Comercial Automotivo Exemplo', ref: 'lixas, fitas e mascaramento', bruto: 860, desc: 0, forma: 'PIX', data: hojeISO },
      { n: 5, tipo: 'Bônus', nome: 'Rafael Costa', ref: 'meta de produção do mês', bruto: 300, desc: 0, forma: 'PIX', data: hojeISO, corrigido: iso(0, 9, 40),
        hist: [{ dt: iso(0, 9, 40), antes: { tipo: 'Bônus', nome: 'Rafael Costa', ref: 'meta de produção do mês', bruto: 250, desc: 0, forma: 'PIX', data: hojeISO } }] },
      { n: 6, tipo: 'Recibo de serviço prestado', nome: 'Transportadora Exemplo Ltda', ref: 'reparo de frota (3 vans), parcela 1', bruto: 2400, desc: 0, forma: 'Boleto', data: hojeISO }
    ];
    var AVAL = [[16, 5, 'Serviço impecável, a caçamba ficou como nova.'], [17, 5, 'Atendimento rápido e a seguradora resolveu tudo com a oficina.'], [18, 4, 'Ficou ótimo, só demorou um dia a mais.'],
      [16, 5, 'Equipe atenciosa e preço justo.'], [17, 4, 'Pintura perfeita na cor.'], [18, 3, 'Bom serviço, mas a comunicação sobre o prazo podia ser melhor.']]
      .map(function (a, i) { var o = OS[a[0]]; return { cliente: o.cliente, os: o.id, nota: a[1], coment: a[2], data: iso(-2 - i * 9) }; });
    var AGENDA = [{ tpl: 'Pintura automotiva', leg: 'Cor exata, brilho de fábrica. #pinturaautomotiva #impactoecia', dt: iso(2, 18) }, { tpl: 'Polimento', leg: 'Polimento técnico que devolve o brilho. #polimento #impactoecia', dt: iso(6, 12) }];
    var OCORR = [{ func: 'Bruno Alves', tipo: 'Atraso', data: iso(-3), desc: 'Chegou 40 minutos atrasado; avisou por mensagem.' }, { func: 'André Rocha', tipo: 'Falta justificada', data: iso(-17), desc: 'Consulta médica com atestado.' },
      { func: 'Carla Nunes', tipo: 'Falta injustificada', data: iso(-60), desc: 'Não compareceu e não avisou.' }];
    var DOCS = [{ id: 1, func: 'Carla Nunes', tipo: 'Advertência por falta', data: iso(-60), motivo: 'Falta sem aviso prévio', dias: 1, assinado: true, criado: iso(-59) },
      { id: 2, func: 'Bruno Alves', tipo: 'Advertência por atraso', data: iso(-3), motivo: 'Atraso de 40 minutos sem justificativa formal', dias: 1, assinado: false, criado: iso(-2) }];
    var ATIV = [['🧾', 'Recibo nº 5 corrigido — Rafael Costa', 0, 9, 40], ['🧾', 'Recibo nº 6 emitido — Transportadora Exemplo Ltda', 0, 9, 5], ['▶️', 'OS 1016 (Creta Action 2022) avançou para Pronto para entrega', -1, 16, 20],
      ['💰', 'Recebimento de R$ 790,00 na OS 1016', -2, 11, 0], ['▶️', 'OS 1015 (Polo TSI 2023) avançou para Acabamento e higienização', -1, 10, 45], ['📦', 'Saída de Primer PU cinza 900 ml para a OS 1009', -3, 14, 10],
      ['👥', 'Cliente cadastrado: Henrique Prado', -4, 9, 30], ['⭐', 'Sérgio Barbosa avaliou com 5 estrelas', -2, 18, 0], ['📄', 'Advertência por atraso gerada para Bruno Alves', -2, 8, 50]]
      .map(function (a) { return { dt: iso(a[2], a[3], a[4]), ico: a[0], txt: a[1] }; });

    /* ---------- versão 2.0: atividades, pendências, cabine, qualidade, seguradoras, parceiros ---------- */
    function util(n) { var x = new Date(H), k = 0; while (k < n) { x.setDate(x.getDate() + 1); if (x.getDay() > 0 && x.getDay() < 6) k++; } return x; }
    function isoU(n, h, m) { var x = util(n); x.setHours(h, m || 0, 0, 0); return x.toISOString(); }
    var ymd = function (x) { return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    // competências (equipe fictícia): o lanterneiro Marcos também pinta; André sai em 10 dias; Diego tem férias programadas
    var COMP = RED ? { 3: ['pintura', ['preparacao']], 5: ['lanternagem', ['preparacao', 'pintura']], 8: ['higienizacao', ['lavagem', 'lixamento']], 9: ['montagem', ['desmontagem']] }
      : { 3: ['pintura', ['preparacao']], 4: ['pintura', []], 5: ['lanternagem', ['pintura', 'desmontagem']], 6: ['preparacao', ['lixamento']], 7: ['polimento', []],
      8: ['higienizacao', []], 9: ['lanternagem', ['montagem', 'desmontagem', 'eletrica']] };
    FUNC.forEach(function (f) { var c = COMP[f.id]; if (c) { f.principal = c[0]; f.comps = c[1]; f.tipo = 'interno'; } });
    if (!RED) { FUNC[6].ausencias = [{ ini: ymd(util(3)), fim: ymd(util(7)), tipo: 'Férias' }]; FUNC[8].dispFim = ymd(util(10)); FUNC[5].usuario = 'demo-u-joao'; }
    FUNC[2].usuario = 'demo-u-rafael'; FUNC[4].usuario = 'demo-u-marcos';
    if (RED) { FUNC[7].usuario = 'demo-u-luis'; FUNC[8].usuario = 'demo-u-andre'; }
    FUNC.push({ id: 11, nome: 'Polidor Parceiro Exemplo', cargo: 'Polidor (parceiro)', adm: iso(-90), situ: 'Ativo', tarefas: 0, salario: 0, cpf: '—', tel: '—', hist: ['Parceiro externo'], tipo: 'parceiro', principal: 'polimento', comps: [] });
    if (RED) FUNC.push({ id: 12, nome: 'Polidora Parceira Exemplo', cargo: 'Polidora (parceira)', adm: iso(-60), situ: 'Ativo', tarefas: 0, salario: 0, cpf: '—', tel: '—', hist: ['Parceira externa, sob agendamento'], tipo: 'parceiro', principal: 'polimento', comps: [] });
    var ORD = [0, 1, 2, 11, 3, 4, 5, 7, 6, 8, 12, 9, 10], EST = { desmontagem: 11, lanternagem: 3, lixamento: 4, preparacao: 4, pintura: 5, montagem: 7, polimento: 6, eletrica: 7, higienizacao: 8, conferencia: 12 };
    var RESP = RED ? { desmontagem: 9, lanternagem: 5, preparacao: 3, pintura: 3, montagem: 9, polimento: null, higienizacao: 8, lavagem: 8 }
      : { desmontagem: 9, lanternagem: 5, preparacao: 6, pintura: 3, montagem: 9, polimento: 7, higienizacao: 8 }, EH = { lanternagem: 6, preparacao: 4, pintura: 5, montagem: 2, higienizacao: 1.5 };
    var V2 = { cfg: { implantacao: ymd(dia(-3)), checkpoints: { pintura: true }, feriados: [], tvPublicar: true,
      modulos: { planejamento: true, cabine: true, qualidade: true, pecas: true, seguradoras: true, parceiros: true, indicadores: true, encerramento: true, tv: true } }, pend: [], ativ: [], cabine: [], plano: {}, qual: [], retrab: [], fech: [], agParc: [], seq: 1 };
    function nid() { return V2.seq++; }
    var emExec = {};
    OS.forEach(function (o, i) {
      if (i === 19) { o.comercial = { situ: 'recusado', dt: o.entregue, motivo: 'Cliente achou o valor alto' }; o.saida = o.entregue; }
      if (i === 7) o.prioridade = 2; if (i === 10) o.prioridade = 1;
      if (o.etapa === 10 && i !== 19) { var c = -V[i][6], lg = []; o.tempos.forEach(function (dd, k) { lg.push({ e: k, ini: iso(c), fim: iso(c + dd), quem: 'Paula Mendes' }); c += dd; }); o.log = lg; }
      if (o.etapa < 2 || o.etapa > 8 || i === 19) return;
      // uma atividade por serviço pedido (serviços independentes não são agrupados) + etapas exigidas, uma vez por OS
      var lista = o.sol.map(function (s) { return { tp: tipoServ(s), desc: s }; }), tem = {};
      lista.forEach(function (x) { tem[x.tp] = 1; });
      (tem.pintura ? ['preparacao', 'higienizacao'] : []).concat(tem.lanternagem ? ['higienizacao'] : []).forEach(function (tp) { if (!tem[tp]) { tem[tp] = 1; lista.push({ tp: tp, desc: '' }); } });
      var ORDT = ['desmontagem', 'lanternagem', 'lavagem', 'preparacao', 'pintura', 'montagem', 'polimento', 'higienizacao', 'outro'];
      lista.sort(function (x, y) { return ORDT.indexOf(x.tp) - ORDT.indexOf(y.tp); });
      lista.forEach(function (x, ix) {
        var tp = x.tp, st = EST[tp], pos = st == null ? -1 : ORD.indexOf(st), atual = ORD.indexOf(o.etapa);
        var situ = st == null ? 'pendente' : pos < atual ? 'concluida' : pos === atual ? 'execucao' : 'pendente';
        if (situ === 'execucao' && (emExec[RESP[tp]] || i === 8)) situ = 'pendente'; // ninguém em dois carros ao mesmo tempo; Kwid parado pelo cliente
        if (situ === 'execucao') emExec[RESP[tp]] = 1;
        if (tp === 'polimento' && situ === 'execucao' && i === 12) situ = 'pendente'; // Toro: polimento aguarda o parceiro
        var a = { id: nid(), os: o.id, tipo: tp, desc: x.desc, resp: situ === 'pendente' && i % 3 === 0 ? null : RESP[tp] || null,
          estH: i % 2 === 0 ? (EH[tp] || null) : null, situ: situ, deps: [], ordem: ix + 1, regs: [], hist: [{ dt: o.entrada, quem: 'Paula Mendes', txt: 'Atividade criada' }] };
        var pcs = o.pecas.filter(function (pc) { var w = pc.nome.toLowerCase().split(' ')[0]; return x.desc && w.length >= 4 && new RegExp('(^|[^a-z])' + w + 's?([^a-z]|$)').test(x.desc.toLowerCase()); }).map(function (pc) { return pc.nome; });
        if (pcs.length) a.pecas = pcs;
        if (situ !== 'pendente') a.ini = iso(-Math.max(1, V[i][8]), 8, 0); if (situ === 'concluida') { a.fim = iso(-Math.max(0, V[i][8] - 1), 16, 0); if (a.resp) a.regs.push({ dt: a.fim, func: a.resp, h: a.estH || 4, tipo: 'registrado' }); }
        var tf = TAR.find(function (y) { return y.os_id === o.id && tipoServ(y.descricao.split(' — ')[0]) === tp && !V2.ativ.some(function (z) { return z.tarefa === y.id; }); });
        if (tf) { a.tarefa = tf.id; if (tf.situacao === 'em_andamento') { a.situ = 'execucao'; } }
        V2.ativ.push(a);
      });
    });
    // levantamento inicial: dois carros que já estavam na oficina antes da implantação (entrada desconhecida)
    [8, 13].forEach(function (i) { var o = OS[i]; o.entrada = null; o.preImpl = true; o.cadastro = iso(-3, 8, 30); o.acompIni = iso(-3); o.desdeEtapa = null;
      o.hist.unshift({ dt: iso(-3, 8, 30), quem: 'Paula Mendes', txt: 'Cadastrado no levantamento inicial (entrada desconhecida)' }); });
    OS[13].cor = '—'; // cadastro incompleto de propósito
    // pendências: total (cliente) e parcial (peça que só impede a montagem)
    V2.pend.push({ id: nid(), os: 1008, motivo: 'Aguardando peça', desc: 'Lanterna traseira esquerda (fornecedor)', total: false, afeta: [], ativs: V2.ativ.filter(function (a) { return a.os === 1008 && /lanterna\b/i.test(a.desc); }).map(function (a) { return a.id; }), resp: 'Administrativo', depende: 'Auto Peças Exemplo', prev: iso(2), prox: 'Confirmar envio', prio: 2, aberta: iso(-4, 10), ult: iso(-1, 15), resolvida: null, hist: [{ dt: iso(-4, 10), quem: 'Paula Mendes', txt: 'Pendência aberta: Aguardando peça' }] });
    V2.pend.push({ id: nid(), os: 1009, motivo: 'Aguardando cliente', desc: 'Cliente decide se troca ou repara o para-lama', total: true, afeta: [], resp: 'Paula Mendes', depende: 'Cliente', prev: iso(-1), prox: 'Ligar de novo pela manhã', prio: 1, aberta: iso(-2, 9), ult: iso(-2, 9), resolvida: null, hist: [{ dt: iso(-2, 9), quem: 'Paula Mendes', txt: 'Pendência aberta: Aguardando cliente' }] });
    V2.pend.push({ id: nid(), os: 1012, motivo: 'Falta de material', desc: 'Verniz chegou', total: false, afeta: ['pintura'], resp: 'Administrativo', prio: 1, aberta: iso(-6, 9), ult: iso(-5, 11), resolvida: iso(-5, 11), hist: [{ dt: iso(-6, 9), quem: 'Paula Mendes', txt: 'Pendência aberta' }, { dt: iso(-5, 11), quem: 'Paula Mendes', txt: 'Resolvida' }] });
    // seguradoras
    OS.forEach(function (o, i) { if (o.origem === 'Particular' || i === 19) return; var ent = -V[i][6];
      o.seg = { vistoria: iso(ent + 1), envio: iso(ent + 1), situAut: o.etapa === 0 ? 'pendente' : 'autorizado', autorizacao: o.etapa === 0 ? null : iso(ent + 3), compl: [] };
      if (o.etapa === 10) { o.seg.faturamento = o.entregue; if (i === 17) o.seg.recebimento = iso(-10); } });
    OS[6].seg.compl.push({ desc: 'Moldura da porta traseira', dt: iso(-2), situ: 'solicitado' });
    OS[3].seg.compl.push({ desc: 'Suporte do para-choque', dt: iso(-5), situ: 'autorizado', resp: iso(-3) });
    // peças: situação detalhada
    OS.forEach(function (o, i) { o.pecas.forEach(function (pc) { if (pc.origem === 'Oficina' && pc.cod !== '—') return; pc.situ = pc.chegou ? 'recebida' : 'pedida'; pc.forn = pc.origem === 'Seguradora' ? 'Fornecedor da seguradora' : 'Auto Peças Exemplo'; pc.prev = pc.chegou ? null : iso(i === 4 ? -1 : 3); }); });
    OS[3].pecas[0].situ = 'retirada'; OS[3].pecas[0].forn = 'Auto Peças Exemplo';
    // cabine: pintura concluída (real x previsto), reservas nos próximos dias úteis e uma manutenção
    V2.cabine.push({ id: nid(), tipo: 'pintura', os: 1012, ini: iso(-2, 8), fim: iso(-2, 11), realIni: iso(-2, 8, 10), realFim: iso(-2, 11, 40), situ: 'concluido', hist: [] });
    V2.cabine.push({ id: nid(), tipo: 'pintura', os: 1011, ini: isoU(1, 8), fim: isoU(1, 11), situ: 'reservado', hist: [] });
    V2.cabine.push({ id: nid(), tipo: 'cura', os: 1011, ini: isoU(1, 11), fim: isoU(1, 11, 30), situ: 'reservado', hist: [] });
    V2.cabine.push({ id: nid(), tipo: 'pintura', os: 1010, ini: isoU(1, 13), fim: isoU(1, 16), situ: 'reservado', hist: [] });
    V2.cabine.push({ id: nid(), tipo: 'manutencao', os: null, ini: isoU(4, 16), fim: isoU(4, 18), obs: 'Troca de filtros', situ: 'reservado', hist: [] });
    // qualidade: conferências e retrabalhos (sem culpados)
    V2.qual.push({ id: nid(), os: 1017, ativ: null, tipo: 'conferencia', dt: iso(-24, 16), quem: 'Paula Mendes', res: 'aprovado', itens: {}, obs: '' });
    V2.qual.push({ id: nid(), os: 1018, ativ: null, tipo: 'pintura', dt: iso(-40, 15), quem: 'Paula Mendes', res: 'reprovado', itens: {}, obs: 'Tonalidade diferente no capô' });
    V2.qual.push({ id: nid(), os: 1012, ativ: null, tipo: 'pintura', dt: iso(-2, 15), quem: 'Paula Mendes', res: 'aprovado', itens: {}, obs: '' });
    V2.retrab.push({ id: nid(), os: 1018, servico: 'pintura', problema: 'Tonalidade diferente no capô', causa: 'Diferença de cor', detectado: 'Conferência interna', situ: 'concluido', horas: 3, dt: iso(-40, 15), fim: iso(-39, 12), quem: 'Paula Mendes', obs: '', hist: [] });
    V2.retrab.push({ id: nid(), os: 1015, servico: 'pintura', problema: 'Pequeno escorrimento na porta', causa: '', detectado: 'Conferência interna', situ: 'aberto', horas: null, dt: iso(-1, 16), quem: 'Paula Mendes', obs: '', hist: [] });
    // parceiro: polimento agendado no próximo dia útil
    V2.agParc.push({ id: nid(), func: 11, data: ymd(util(1)), horas: 6, os: 1013, servico: 'Polimento geral', situ: 'confirmado', hist: [] });
    if (RED) V2.agParc.push({ id: nid(), func: 12, data: ymd(util(3)), horas: 4, os: 1011, servico: 'Polimento da lateral', situ: 'agendado', hist: [] });
    // impedimentos vistos pelo pátio (o sistema recalcula a cada gravação do escritório; aqui, a mesma regra para o primeiro acesso)
    OS.forEach(function (o) {
      if (o.etapa === 10 && !o.comercial) return;
      if (o.comercial) { o.bloq = { total: 'Orçamento recusado', tarefas: [] }; return; }
      var tot = o.etapa === 0 || (o.seg && o.seg.situAut === 'pendente') ? 'Aguardando autorização' : (V2.pend.filter(function (p) { return p.os === o.id && p.total && !p.resolvida; })[0] || {}).motivo || null;
      var tar = [];
      if (!tot) V2.ativ.forEach(function (a) {
        if (a.os !== o.id || !a.tarefa || a.situ === 'concluida') return;
        var p = V2.pend.filter(function (x) { return x.os === o.id && !x.resolvida && ((x.afeta || []).indexOf(a.tipo) >= 0 || (x.ativs || []).indexOf(a.id) >= 0); })[0];
        var falta = o.pecas.filter(function (pc) { return pc.chegou === false; }).map(function (pc) { return pc.nome; });
        var pecaFalta = a.pecas ? a.pecas.some(function (n) { return falta.indexOf(n) >= 0; }) : a.tipo === 'montagem' && falta.length > 0;
        if (p) tar.push({ id: a.tarefa, motivo: p.motivo }); else if (pecaFalta) tar.push({ id: a.tarefa, motivo: 'Aguardando peça' });
      });
      o.bloq = { total: tot, tarefas: tar };
    });
    var V2R = { retrab: {}, parc: {} }; V2R.retrab[V2.retrab[0].id] = { valor: 180, jaNaOS: false }; V2R.parc[V2.agParc[0].id] = { valor: 350 };

    // valores totais por veículo: uns completos, outros com informação faltando (de propósito)
    V2R.fin = { os: {}, rec: REC, seq: REC.length, cfg: { folhaAuto: true, diaFolha: 5 } };
    OS.forEach(function (o, i) {
      if (i === 19 || o.etapa < 1) return; var v = V[i][10], f = V2R.fin.os[o.id] = { orcado: v, aprovado: v, aprovDt: (o.seg && o.seg.autorizacao) || iso(Math.min(0, -V[i][6] + 2)) };
      var x = { 3: { pecasSeg: 1450, segIncl: 'sim', franquia: 900 }, 4: { pecasSeg: 3100, segIncl: null, franquia: 1500 }, 5: { custoPecas: 0 }, 7: { pecasVenda: 900, custoPecas: 520, outros: 380 }, 11: { custoPecas: 210 }, 12: { franquia: 1100, custoPecas: 480 }, 14: { franquia: 950, pecasSeg: 640, segIncl: 'nao' }, 15: { custoPecas: 0 }, 16: { pecasVenda: 610, custoPecas: 380 }, 17: { pecasSeg: 1320, segIncl: 'nao', franquia: 1200 }, 18: { custoPecas: 290 } }[i];
      Object.assign(f, x || {});
    });

    var op = { V2: V2, OS: OS, ESTOQUE: ESTOQUE.map(function (p) { var c = Object.assign({}, p); delete c.custo; return c; }), FUNC: FUNC.map(function (f) { var c = { id: f.id, nome: f.nome, cargo: f.cargo, situ: f.situ }; ['comps', 'principal', 'tipo', 'dispIni', 'dispFim', 'jornada', 'ausencias', 'usuario'].forEach(function (k) { if (f[k] != null) c[k] = f[k]; }); return c; }),
      MOVS: MOVS, CLIENTES: CLIENTES, AVAL: AVAL, AGENDA: AGENDA, EMPRESA: { nome: 'Impacto e Cia', cnpj: '', endereco: 'Endereço de demonstração', cidade: 'Governador Valadares - MG' } };
    var estC = {}; ESTOQUE.forEach(function (p) { estC[p.cod] = p.custo; });
    var rest = { V2R: V2R, osFin: osFin, estoqueCusto: estC, FUNC: FUNC, FIN: FIN, CAIXA: CAIXA, SALDO_INI: 15000, RECIBOS: RECIBOS, OCORR: OCORR, DOCS: DOCS, ATIV: ATIV, finSeq: fin + 1, docSeq: 3, recSeq: 7 };
    var aud = [];
    usuarios.forEach(function (u, i) { if (u.ultimo_acesso) aud.push({ id: i + 1, criado_em: u.ultimo_acesso, usuario: u.id, perfil: u.papel, acao: 'login', alvo: u.usuario }); });
    aud.push({ id: 50, criado_em: iso(-12, 10), usuario: ADM, perfil: 'admin', acao: 'usuario_criado', alvo: 'bruno.alves (patio)' });
    aud.push({ id: 51, criado_em: iso(-30, 9), usuario: ADM, perfil: 'admin', acao: 'usuario_desativado', alvo: 'carla.nunes' });
    aud.sort(function (a, b) { return a.criado_em < b.criado_em ? 1 : -1; });
    var db = { semente: SEMENTE, cenario: cen || 'completa', criado_em: agora(), versao: 1, docs: { operacional: op, restrito: rest }, usuarios: usuarios, usuario_funcoes: uf, funcoes: funcoes,
      os_patio: [], os_tarefas: TAR, os_tarefa_eventos: EVT, auditoria: aud, sessoes: {}, falhas: {},
      seq: { tarefa: seqT, evento: seqE, funcao: funcoes.length, aud: 100 } };
    if (cen === 'mes') mesFinanceiro(db);
    DB = db; sincronizarPatio(db.docs.operacional);
    return db;
  }
  // Cenário "Mês financeiro": um mês fechado, pequeno o bastante para conferir na calculadora (tudo fictício).
  // O mês é o de 15 dias atrás. Pagamentos ficam dentro dele; contas em aberto vencem em datas relativas a hoje.
  function mesFinanceiro(db) {
    var op = db.docs.operacional, rs = db.docs.restrito, H = new Date(); H.setHours(0, 0, 0, 0);
    var ref = new Date(H); ref.setDate(ref.getDate() - 15);
    var Y = ref.getFullYear(), M = ref.getMonth(), comp = function (n) { var x = new Date(Y, M + (n || 0), 1); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); };
    var noMes = function (d) { var x = new Date(Y, M, d, 10); return (x > H ? H : x).toISOString(); }; // dia do mês do exemplo, nunca no futuro
    var rel = function (n) { var x = new Date(H); x.setDate(x.getDate() + n); return x.toISOString(); };
    var OS = [], osFin = {}, FIN = [], vals = {}, fin = 0;
    var lanc = function (f) { var x = Object.assign({ id: ++fin, t: 'p', os: null, pag: null, forma: 'PIX', parte: '—', obs: '' }, f); FIN.push(x); return x; };
    function carro(id, veiculo, placa, cliente, origem, etapa, valores, rec, extra) {
      var o = { id: id, cliente: cliente, tel: '(33) 9 0000-0000', veiculo: veiculo, placa: placa, cor: 'Prata', origem: origem, sinistro: origem === 'Particular' ? '' : 'DEMO-' + id, etapa: etapa,
        entrada: noMes(2), previsao: noMes(20), desdeEtapa: noMes(10), entregue: etapa === 10 ? noMes(18) : null, sol: ['Lanternagem e pintura'], obs: '', hist: [], tempos: [], pecas: (extra && extra.pecas) || [], previsaoConfirmada: false };
      OS.push(o);
      var total = 0; (rec || []).forEach(function (x) { total += x[0]; lanc({ t: 'r', desc: (x[1] ? 'Franquia OS ' : 'Recebimento OS ') + id + ' — ' + veiculo.split(' ')[0], cat: origem === 'Particular' || x[1] ? 'Serviços' : 'Seguradora', parte: x[1] || origem === 'Particular' ? cliente : origem, os: id, valor: x[0], venc: noMes(19), pag: noMes(19), franq: !!x[1] }); });
      osFin[id] = { cobrado: valores.aprovado != null ? valores.aprovado : valores.orcado, recebido: total, mo: 0, custos: [], pecasCusto: o.pecas.map(function () { return 0; }), pecasPreco: o.pecas.map(function () { return 0; }), orc: null };
      vals[id] = Object.assign({}, valores, valores.aprovado != null ? { aprovDt: noMes(3) } : {});
      return o;
    }
    // A: todas as peças da seguradora; franquia paga e pagamento parcial da seguradora
    carro(2001, 'Onix LT 2021 (peças da seguradora)', 'DMM1A01', 'Ana Exemplo', 'Porto Seguro', 10, { orcado: 6000, aprovado: 6000, pecasSeg: 2500, segIncl: 'sim', franquia: 900, custoPecas: 0 }, [[900, 1], [1600]]);
    // B: todas as peças compradas pela oficina, em 3 parcelas
    carro(2002, 'HB20 2020 (peças da oficina, parceladas)', 'DMM2B02', 'Bruno Exemplo', 'Particular', 10, { orcado: 4200, aprovado: 4200, custoPecas: 1500 }, [[4200]]);
    [0, 1, 2].forEach(function (k) { lanc({ desc: 'Peças HB20 (' + (k + 1) + '/3)', cat: 'Peças', parte: 'Auto Peças Exemplo', os: 2002, valor: 500, somou: 500, comp: comp(k), venc: k === 0 ? noMes(8) : rel(k === 1 ? 10 : 40), pag: k === 0 ? noMes(8) : null, forma: 'Boleto', parc: { n: k + 1, de: 3, g: 9001 } }); });
    // C: peças das duas origens; entregue com pagamento pendente
    carro(2003, 'Corolla 2019 (duas origens, falta receber)', 'DMM3C03', 'Carla Exemplo', 'Azul Seguros', 10, { orcado: 8000, aprovado: 8000, pecasSeg: 2000, segIncl: 'sim', franquia: 1000, custoPecas: 1200, prevRec: rel(25) }, [[1000, 1]]);
    lanc({ desc: 'Peças Corolla', cat: 'Peças', parte: 'Auto Peças Exemplo', os: 2003, valor: 1200, somou: 1200, comp: comp(0), venc: noMes(9), pag: noMes(9) });
    // D: orçamento complementar
    carro(2004, 'Strada 2022 (com complemento)', 'DMM4D04', 'Diego Exemplo', 'Bradesco Seguros', 10, { orcado: 3800, aprovado: 3800, custoPecas: 600, outros: 150, compl: [{ dt: noMes(11), v: 800, p: null, desc: 'Reparo do para-lama', apr: true }] }, [[3800]]);
    lanc({ desc: 'Peças Strada', cat: 'Peças', os: 2004, valor: 600, somou: 600, comp: comp(0), venc: noMes(9), pag: noMes(9) });
    lanc({ desc: 'Guincho Strada', cat: 'Serviços', os: 2004, valor: 150, somou: 150, comp: comp(0), venc: noMes(4), pag: noMes(4) });
    // E: em execução, com adiantamento; ainda não é faturamento
    carro(2005, 'Argo 2023 (em execução, adiantou)', 'DMM5E05', 'Elisa Exemplo', 'Particular', 5, { orcado: 2500, aprovado: 2500, custoPecas: 400 }, [[1000]]);
    lanc({ desc: 'Peças Argo', cat: 'Peças', os: 2005, valor: 400, somou: 400, comp: comp(0), venc: noMes(10), pag: noMes(10) });
    lanc({ t: 'r', desc: 'Saldo combinado OS 2005', cat: 'Serviços', parte: 'Elisa Exemplo', os: 2005, valor: 1500, venc: rel(20) });
    // F: faturado antes da entrega
    carro(2006, 'Kicks 2021 (faturado, ainda na oficina)', 'DMM6F06', 'Fábio Exemplo', 'Tokio Marine', 6, { orcado: 5000, aprovado: 5000, custoPecas: 700, fat: 'data', fatDt: noMes(12), prevRec: rel(12) }, []);
    lanc({ desc: 'Peças Kicks', cat: 'Peças', os: 2006, valor: 700, somou: 700, comp: comp(0), venc: noMes(10), pag: noMes(10) });
    // G: serviço que deu prejuízo
    carro(2007, 'Gol 2015 (deu prejuízo)', 'DMM7G07', 'Gabi Exemplo', 'Particular', 10, { orcado: 1200, aprovado: 1200, custoPecas: 900, outros: 500 }, [[1200]]);
    lanc({ desc: 'Peças Gol', cat: 'Peças', os: 2007, valor: 900, somou: 900, comp: comp(0), venc: noMes(6), pag: noMes(6) });
    lanc({ desc: 'Solda terceirizada Gol', cat: 'Serviços', os: 2007, valor: 500, somou: 500, comp: comp(0), venc: noMes(7), pag: noMes(7) });
    // H: orçamento cancelado depois de comprar peça; o adiantamento foi devolvido
    var h = carro(2008, 'Fiesta 2014 (cancelado)', 'DMM8H08', 'Hugo Exemplo', 'Particular', 1, { orcado: 1800, aprovado: 1800, custoPecas: 300 }, [[500]]);
    h.comercial = { situ: 'recusado', dt: noMes(14), motivo: 'Cliente desistiu' }; h.saida = noMes(14);
    lanc({ desc: 'Peça Fiesta', cat: 'Peças', os: 2008, valor: 300, somou: 300, comp: comp(0), venc: noMes(5), pag: noMes(5) });
    // I: entregue, mas ainda não faturado
    carro(2009, 'Mobi 2022 (entregue, a faturar)', 'DMM9I09', 'Iara Exemplo', 'Porto Seguro', 10, { orcado: 2000, aprovado: 2000, custoPecas: 0, fat: 'nao' }, []);
    // J: aguardando aprovação
    carro(2010, 'Renegade 2020 (aguardando aprovação)', 'DMM0J10', 'João Exemplo', 'Particular', 0, { orcado: 3300 }, []);

    // equipe: três com salário; um já pago
    var sal = [2800, 2500, 2200];
    rs.FUNC.forEach(function (f, i) { if (i < 3) { f.salario = sal[i]; f.adm = '2025-01-06T12:00:00.000Z'; delete f.semSalario; } else { f.salario = 0; f.semSalario = true; } });
    rs.FUNC.slice(0, 3).forEach(function (f, i) { lanc({ desc: 'Salário — ' + f.nome, cat: 'Pagamento dos funcionários', parte: f.nome, func: f.id, nat: 'salario', comp: comp(0), valor: sal[i], venc: i ? rel(5) : noMes(5), pag: i ? null : noMes(5) }); });
    // contas do mês
    var REC = [{ id: 1, desc: 'Aluguel do galpão', cat: 'Aluguel', valor: 3000, dia: 10, dm: 0, parte: 'Imobiliária Exemplo', forma: 'Boleto', tipo: null, ini: comp(0), fim: null, pulados: [] }];
    lanc({ desc: 'Aluguel do galpão', cat: 'Aluguel', parte: 'Imobiliária Exemplo', valor: 3000, comp: comp(0), rec: 1, rm: comp(0), venc: noMes(10), pag: noMes(10), forma: 'Boleto' });
    [['Água e esgoto', 'Água', 180, noMes(12), noMes(12)], ['Tintas e vernizes', 'Materiais e insumos', 2100, noMes(8), noMes(8)],
      ['Boleto da distribuidora (vencido)', 'Boletos', 640, rel(-3), null], ['Internet (vence hoje)', 'Internet e telefone', 150, rel(0), null],
      ['Energia da cabine', 'Energia elétrica', 900, rel(2), null], ['Simples Nacional (exemplo)', 'Impostos e taxas', 1300, rel(10), null]]
      .forEach(function (c) { lanc({ desc: c[0], cat: c[1], valor: c[2], comp: comp(0), venc: c[3], pag: c[4], forma: 'Boleto' }); });
    lanc({ t: 'r', desc: 'Polimento de balcão', cat: 'Serviços', parte: 'Cliente de balcão', valor: 300, venc: noMes(16), pag: noMes(16) });

    op.OS = OS; op.MOVS = []; op.AGENDA = [];
    var V2 = op.V2; ['ativ', 'pend', 'retrab', 'agParc'].forEach(function (k) { if (V2[k]) V2[k] = []; });
    db.os_tarefas = []; db.os_tarefa_eventos = []; db.seq.tarefa = 0; db.seq.evento = 0;
    rs.osFin = osFin; rs.FIN = FIN; rs.finSeq = 9100; rs.SALDO_INI = 8000; rs.RECIBOS = []; rs.ATIV = []; rs.OCORR = []; rs.DOCS = [];
    rs.CAIXA = [{ id: 'mdemo1', dt: noMes(2), desc: 'Aporte do dono', tipo: 'e', valor: 5000, nat: 'aporte' }, { id: 'mdemo2', dt: noMes(20), desc: 'Retirada do dono', tipo: 's', valor: 2000, nat: 'retirada' },
      { id: 'mdemo3', dt: noMes(13), desc: 'Transferência entre contas', tipo: 't', valor: 1000, nat: 'transf' }, { id: 'mdemo4', dt: noMes(15), desc: 'Devolução ao cliente — OS 2008', tipo: 's', valor: 500, nat: 'devol', os: 2008 }];
    rs.V2R = { retrab: {}, parc: {}, fin: { os: vals, rec: REC, seq: 1, cfg: { folhaAuto: false, diaFolha: 5, saldoAj: 0 } } };
  }
})();
