/* Impacto e Cia 2.0 — núcleo
   Modelo operacional novo (sem migração para o escritório): atividades, pendências, situação operacional,
   calendário/capacidade, ícones e menu agrupado. Os dados ficam em V2 (documento operacional) e V2R (restrito).
   Regras gerais: nada de datas inventadas; tudo o que é mostrado é calculado dos registros. */
(function () {
'use strict';

/* ---------- tipos de atividade (competências) ---------- */
// [chave, nome, etapa onde acontece, usa cabine]
var TIPOS = [
  ['desmontagem', 'Desmontagem', 11], ['lanternagem', 'Lanternagem', 3], ['lixamento', 'Lixamento', 4],
  ['preparacao', 'Preparação', 4], ['pintura', 'Pintura', 5, 1], ['montagem', 'Montagem', 7], ['polimento', 'Polimento', 6],
  ['eletrica', 'Elétrica', 7], ['lavagem', 'Lavagem intermediária', 4], ['higienizacao', 'Lavagem final e higienização', 8], ['conferencia', 'Conferência', 12], ['outro', 'Outro serviço', null]
];
// tipos de acabamento: só depois de TODO o serviço de produção da OS (inclusive tarefas do pátio sem atividade)
var FINAIS = { polimento: 1, higienizacao: 1, conferencia: 1 };
// dependências padrão dentro da mesma OS (o que precisa estar concluído antes)
var DEPENDE = { lanternagem: ['desmontagem'], lixamento: ['lanternagem'], lavagem: ['lanternagem'], preparacao: ['lanternagem', 'lixamento', 'lavagem'], pintura: ['preparacao'],
  montagem: ['pintura'], polimento: ['desmontagem', 'lanternagem', 'lixamento', 'preparacao', 'pintura'],
  higienizacao: ['desmontagem', 'lanternagem', 'lixamento', 'lavagem', 'preparacao', 'pintura', 'montagem', 'polimento', 'eletrica', 'outro'],
  conferencia: ['desmontagem', 'lanternagem', 'lixamento', 'lavagem', 'preparacao', 'pintura', 'montagem', 'polimento', 'eletrica', 'higienizacao', 'outro'] };
var MOTIVOS = ['Aguardando peça', 'Aguardando seguradora', 'Autorização complementar', 'Aguardando cliente', 'Falta de material',
  'Aguardando outro setor', 'Equipamento indisponível', 'Aguardando serviço terceirizado', 'Pendência de documentação', 'Necessidade de retrabalho', 'Outros'];
var SITU = { // situação operacional (calculada)
  disponivel: ['Disponível', 'ok', 'Pode começar agora'], fila: ['Na fila', 'mut', 'Liberado, aguarda profissional ou cabine'],
  execucao: ['Em execução', 'pri', 'Atividade sendo feita'], resolucao: ['Aguardando resolução', 'bad', 'Há uma pendência a resolver'],
  espera: ['Espera técnica', 'warn', 'Tempo do processo (secagem, cura)'], conferencia: ['Aguardando conferência', 'warn', 'Feito, falta conferir'],
  anterior: ['Aguarda serviço anterior', 'mut', 'Depende de outra atividade'], concluido: ['Concluído', 'ok', 'Finalizado'],
  avaliacao: ['Aguardando avaliação', 'warn', 'Sem atividades cadastradas: avaliar o que falta fazer antes de planejar']
};
function tipoNome(k) { var t = TIPOS.find(function (x) { return x[0] === k; }); return t ? t[1] : k || '—'; }
function tipoDe(texto) { // sugere o tipo pelo texto (ex.: "Pintura da porta")
  var s = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // específicos primeiro: "lanterna"/"farol" são peças (troca = montagem), não lanternagem; lavagem final x intermediária
  var m = [['lavagem interm', 'lavagem'], ['pre-lavagem', 'lavagem'], ['lavagem final', 'higienizacao'], ['desmont', 'desmontagem'], ['lanternag', 'lanternagem'],
    ['lanterna', 'montagem'], ['farol', 'montagem'], ['retrovisor', 'montagem'], ['macaneta', 'montagem'], ['para-brisa', 'montagem'], ['parabrisa', 'montagem'], ['funil', 'lanternagem'], ['martelinho', 'lanternagem'], ['lix', 'lixamento'],
    ['prepar', 'preparacao'], ['pint', 'pintura'], ['verniz', 'pintura'], ['retoque', 'pintura'], ['mont', 'montagem'], ['polim', 'polimento'],
    ['vitrif', 'polimento'], ['eletr', 'eletrica'], ['lav', 'higienizacao'], ['higien', 'higienizacao'], ['confer', 'conferencia']];
  for (var i = 0; i < m.length; i++) if (s.indexOf(m[i][0]) >= 0) return m[i][1];
  return 'outro';
}

/* ---------- utilidades ---------- */
function novoId() { V2.seq = (V2.seq || 1) + 1; return V2.seq; }
function dia(x) { return x ? isoD(x instanceof Date ? x : new Date(x)) : ''; }
function hoje() { return isoD(HOJE); }
function h1(n) { return n == null ? '—' : (Math.round(n * 10) / 10).toLocaleString('pt-BR') + ' h'; }
function placaParcial(p) { p = String(p || ''); return p.length > 4 ? '•••' + p.slice(-4) : p; }
function cfg() { V2.cfg = V2.cfg || {}; return V2.cfg; }
function implantacao() { var s = cfg().implantacao || '2026-12-21'; return parseD(s); }
function getA(id) {
  // "t12": tarefa do pátio sem atividade planejada (o escritório também registra nela)
  if (typeof id === 'string' && id.charAt(0) === 't') { var tid = +id.slice(1), tf = typeof TAR !== 'undefined' && TAR.ok && TAR.lista.find(function (x) { return x.id === tid; });
    return tf ? atividadesDaOS(tf.os_id).find(function (a) { return a.id === id; }) || null : null; }
  return V2.ativ.find(function (a) { return a.id === +id; });
}
function getP(id) { return V2.pend.find(function (p) { return p.id === +id; }); }
function funcAtivos() { return FUNC.filter(function (f) { return f.situ !== 'Desligado'; }); }
function getF(id) { return FUNC.find(function (f) { return f.id === +id; }); }
function nomeFunc(id) { var f = getF(id); return f ? f.nome : '—'; }
function primeiroNome(id) { var f = getF(id); return f ? f.nome.split(' ')[0] : '—'; }
function icone(n, cls) { var p = ICONES[n] || ICONES.ponto; return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>'; }
function chip(k, txt) { var s = SITU[k]; return '<span class="b sit-' + k + '" title="' + esc(s ? s[2] : '') + '">' + esc(txt || (s ? s[0] : k)) + '</span>'; }
function hist(obj, txt) { obj.hist = obj.hist || []; obj.hist.push({ dt: new Date(), quem: quem(), txt: txt }); }

/* ícones vetoriais (traço 2 px, estilo consistente) */
var ICONES = {
  painel: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  producao: '<path d="M3 12h4l3-8 4 16 3-8h4"/>', plano: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M8 14h3M8 17h6"/>',
  carro: '<path d="M5 17h14M5 17a2 2 0 1 0 4 0M15 17a2 2 0 1 0 4 0M3 17v-5l2-5h14l2 5v5"/><path d="M3 12h18"/>',
  kanban: '<rect x="3" y="3" width="5" height="18" rx="1.5"/><rect x="10" y="3" width="5" height="12" rx="1.5"/><rect x="17" y="3" width="4" height="8" rx="1.5"/>',
  alerta: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/>', cabine: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M7 6V3h10v3M8 11h8M8 15h5"/>',
  qualidade: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"/><path d="m9 12 2 2 4-4"/>', caixa: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/>',
  pessoas: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c.8-3.5 3.6-5.5 7-5.5s6.2 2 7 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.3.3 4 1.8 4.6 4.5"/>',
  documento: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h6"/>', escudo: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"/>',
  conversa: '<path d="M4 5h16v11H9l-5 4z"/>', dinheiro: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',
  recibo: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>', equipe: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.3-7 8-7s7 2.5 8 7"/>',
  aperto: '<path d="M8 12l3 3 5-6"/><circle cx="12" cy="12" r="9"/>', rh: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  estrela: '<path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.7l6.2-.9z"/>', camera: '<path d="M4 7h4l2-3h4l2 3h4v13H4z"/><circle cx="12" cy="13" r="4"/>',
  grafico: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', indicador: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>', fechar: '<path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6M9 17h3"/>',
  cadeado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', engrenagem: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  chave: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>', tv: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  peca: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M4.2 7l3.5 2M16.3 15l3.5 2M4.2 17l3.5-2M16.3 9l3.5-2"/>', parceiro: '<path d="M7 11 3 15l4 4M17 11l4 4-4 4M3 15h18M12 3v8"/>',
  lista: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>', tarefa: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/>',
  relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', seta: '<path d="M9 6l6 6-6 6"/>', ponto: '<circle cx="12" cy="12" r="3"/>'
};

/* ---------- atividades (planejadas na OS) ---------- */
// atividades da OS: as cadastradas (V2.ativ) + as tarefas do pátio ainda sem atividade (compatibilidade)
function atividadesDaOS(osId) {
  var l = V2.ativ.filter(function (a) { return a.os === +osId; });
  if (typeof TAR !== 'undefined' && TAR.ok) {
    tarefasDaOS(osId).forEach(function (t) {
      if (l.some(function (a) { return a.tarefa === t.id; })) return;
      // tarefa do pátio do mesmo tipo de uma atividade planejada sem vínculo: liga as duas (a atividade passa a seguir a tarefa)
      var tp = tipoDe(t.descricao + ' ' + nomeF(t.funcao_id)), par = l.find(function (a) { return !a.virtual && !a.tarefa && a.tipo === tp; });
      if (par) { par.tarefa = t.id; return; }
      l.push({ id: 't' + t.id, virtual: true, os: +osId, tipo: tipoDe(t.descricao + ' ' + nomeF(t.funcao_id)), desc: t.descricao, tarefa: t.id, resp: funcDoUsuario(t.responsavel),
        situ: t.situacao === 'concluida' ? 'concluida' : t.situacao === 'em_andamento' ? 'execucao' : 'pendente', ini: t.iniciada_em, fim: t.concluida_em, ordem: 100 + t.ordem, deps: [] });
    });
  }
  return l.sort(function (a, b) { return (a.ordem || 0) - (b.ordem || 0); });
}
function funcDoUsuario(uid) { if (!uid) return null; var f = FUNC.find(function (x) { return x.usuario === uid; }); return f ? f.id : null; }
// a situação de execução vem da tarefa do pátio quando a atividade foi enviada para lá
function situExec(a) {
  if (a.tarefa && !a.virtual && typeof TAR !== 'undefined' && TAR.ok) {
    var t = TAR.lista.find(function (x) { return x.id === a.tarefa; });
    if (t) return t.situacao === 'concluida' ? (a.situ === 'conferencia' ? 'conferencia' : 'concluida') : t.situacao === 'em_andamento' ? 'execucao' : a.situ === 'execucao' ? 'pendente' : a.situ;
  }
  return a.situ || 'pendente';
}
function pendAbertas(osId) { return V2.pend.filter(function (p) { return !p.resolvida && (osId == null || p.os === +osId); }); }
// peça aguardada = marcada como não chegou (qualquer origem: seguradora, cliente ou comprada pela oficina); peça de estoque não tem esse campo
function pecasFaltando(o) { return (o.pecas || []).filter(function (p) { return p.chegou === false && p.situ !== 'cancelada' && p.situ !== 'devolvida'; }); }
function autorizada(o) {
  if (recusada(o)) return false;
  if (o.seg && o.seg.situAut) return o.seg.situAut === 'autorizado' || o.seg.situAut === 'parcial';
  return et(o) !== 0;
}
// impedimentos de uma atividade: [{tipo:'pend'|'aut'|'peca'|'dep', txt, total}]
// Exceção registrada pelo administrador (com justificativa) libera pendências, peças e dependências daquela atividade;
// a autorização da seguradora/cliente não é dispensada por exceção (registre a autorização na OS).
function impedimentos(a, o, ignorarExcecao) {
  o = o || getOS(a.os); var l = [];
  if (!o) return l;
  if (!autorizada(o)) l.push({ k: 'aut', txt: o.origem === 'Particular' ? 'Aguardando autorização do cliente' : 'Aguardando autorização da seguradora', total: true, motivo: 'Aguardando autorização' });
  if (a.excecao && !ignorarExcecao) return l;
  pendAbertas(o.id).forEach(function (p) {
    if (p.total || (p.afeta || []).indexOf(a.tipo) >= 0 || (p.ativs || []).indexOf(a.id) >= 0) l.push({ k: 'pend', txt: p.motivo + (p.desc ? ': ' + p.desc : ''), total: !!p.total, id: p.id, motivo: p.motivo });
  });
  var falta = pecasFaltando(o), minhas = pecasDaAtividade(a, o);
  if (minhas) minhas.forEach(function (n) { if (falta.some(function (p) { return p.nome === n; })) l.push({ k: 'peca', txt: 'Aguardando peça: ' + n, total: false, motivo: 'Aguardando peça' }); });
  else if (a.tipo === 'montagem' && falta.length) l.push({ k: 'peca', txt: 'Peças a chegar (' + falta.length + ')', total: false, motivo: 'Aguardando peça' });
  return l;
}
// peças de que a atividade depende: as ligadas explicitamente (a.pecas) ou, na falta, as citadas na descrição do serviço
function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function pecasDaAtividade(a, o) {
  if (a.pecas) return a.pecas;
  var d = norm(a.desc); if (!d) return null;
  // palavra inteira: "lanterna" (peça) não casa com "lanternagem" (serviço)
  var l = (o.pecas || []).filter(function (p) { var w = norm(p.nome).split(/[^a-z0-9-]+/).filter(function (x) { return x.length >= 4; })[0]; return w && new RegExp('(^|[^a-z0-9])' + w + 's?([^a-z0-9]|$)').test(d); }).map(function (p) { return p.nome; });
  return l.length ? l : null;
}
function depsPendentes(a, lista) {
  if (a.excecao) return [];
  lista = lista || atividadesDaOS(a.os);
  // dependências explícitas + sequência padrão (tarefas do pátio sem atividade também contam: são serviço real em aberto)
  var deps = (a.deps || []).map(function (d) { return lista.find(function (x) { return x.id === d; }); }).filter(Boolean)
    .concat(a.virtual ? [] : lista.filter(function (x) { return x !== a && (DEPENDE[a.tipo] || []).indexOf(x.tipo) >= 0; }));
  return deps.filter(function (x, i) { return deps.indexOf(x) === i && situExec(x) !== 'concluida'; });
}
// acabamento (polimento, lavagem final, conferência) sem nenhum serviço anterior registrado: decide pela etapa do veículo
function aguardaEtapa(a, o, lista) {
  if (!FINAIS[a.tipo] || a.excecao) return null;
  lista = lista || atividadesDaOS(a.os);
  if (lista.some(function (x) { return x !== a && !FINAIS[x.tipo]; })) return null;
  var minimo = a.tipo === 'polimento' ? 7 : 8; // polimento: depois da pintura; lavagem final/conferência: na etapa de acabamento
  return ORDEM.indexOf(et(o)) < ORDEM.indexOf(minimo) ? 'Serviço anterior não registrado (etapa atual: ' + nomeEtapa(o) + ')' : null;
}
// situação operacional de uma atividade
function situAtividade(a, ctx) {
  var s = situExec(a), o = getOS(a.os);
  if (s === 'concluida') return 'concluido';
  if (s === 'conferencia') return 'conferencia';
  if (s === 'execucao') return 'execucao';
  if (s === 'espera' && (!a.esperaAte || new Date(a.esperaAte) > new Date())) return 'espera';
  if (impedimentos(a, o).length) return 'resolucao';
  if (depsPendentes(a).length || aguardaEtapa(a, o)) return 'anterior';
  // liberada: disponível se há quem faça agora (e cabine livre para pintura); senão, na fila
  ctx = ctx || contexto();
  if (a.tipo === 'pintura' && ctx.cabineOcupada) return 'fila';
  var podem = funcAtivos().filter(function (f) { return podeFazer(f, a.tipo) && horasDisponiveis(f, HOJE) > 0; });
  if (a.resp) podem = podem.filter(function (f) { return f.id === a.resp; });
  if (!podem.length) return 'fila';
  if (podem.every(function (f) { return ctx.ocupados[f.id]; })) return 'fila';
  return 'disponivel';
}
function contexto() {
  var ocup = {};
  V2.ativ.forEach(function (a) { if (a.resp && situExec(a) === 'execucao') ocup[a.resp] = a.id; });
  return { ocupados: ocup, cabineOcupada: !!cabineAgora() };
}
// situação de um veículo (a mais importante, com o motivo)
function situOS(o, ctx) {
  if (et(o) === 10) return { k: 'concluido', txt: 'Entregue' };
  if (recusada(o)) return { k: 'concluido', txt: 'Orçamento recusado' };
  if (et(o) === 9) return { k: 'concluido', txt: 'Pronto para entrega' };
  var as = atividadesDaOS(o.id).filter(function (a) { return situExec(a) !== 'concluida'; });
  var tot = pendAbertas(o.id).filter(function (p) { return p.total; });
  if (!autorizada(o)) return { k: 'resolucao', txt: o.origem === 'Particular' ? 'Aguardando autorização' : 'Aguardando seguradora', total: true, aut: true };
  if (tot.length) return { k: 'resolucao', txt: tot[0].motivo, total: true };
  if (!as.length) {
    if (et(o) === 1 || pecasFaltando(o).length && et(o) < 3) return { k: 'resolucao', txt: 'Aguardando peças', total: false };
    if (et(o) === 12) return { k: 'conferencia', txt: 'Conferência final' };
    var temTarefa = typeof TAR !== 'undefined' && TAR.ok && tarefasDaOS(o.id).some(function (t) { return t.situacao === 'em_andamento'; });
    return temTarefa ? { k: 'execucao', txt: 'Em execução' } : { k: 'avaliacao', txt: 'Aguardando avaliação operacional', semPlano: true };
  }
  ctx = ctx || contexto();
  var ss = as.map(function (a) { return situAtividade(a, ctx); });
  var ordem = ['execucao', 'disponivel', 'fila', 'espera', 'conferencia', 'resolucao', 'anterior', 'avaliacao'];
  for (var i = 0; i < ordem.length; i++) if (ss.indexOf(ordem[i]) >= 0) {
    var k = ordem[i], parcial = ss.indexOf('resolucao') >= 0 && k !== 'resolucao';
    if (k === 'anterior') k = 'resolucao';
    return { k: k, txt: SITU[k][0], parcial: parcial };
  }
  return { k: 'disponivel', txt: 'Disponível' };
}
window.progressoAtividades = function (o) {
  if (et(o) === 10 || et(o) === 9) return et(o) === 10 ? 100 : 95;
  var l = atividadesDaOS(o.id); if (!l.length) return null;
  var tot = 0, feito = 0;
  l.forEach(function (a) { var p = a.estH || 1; tot += p; if (situExec(a) === 'concluida') feito += p; else if (situExec(a) === 'conferencia') feito += p * 0.9; });
  return Math.round(feito / tot * 90); // 90 % = tudo executado; entrega e conferência completam
};
function proximaAtividade(o) {
  var ctx = contexto();
  var l = atividadesDaOS(o.id).filter(function (a) { var s = situAtividade(a, ctx); return s === 'disponivel' || s === 'fila' || s === 'execucao'; });
  return l[0] || null;
}
function respOS(o) {
  var n = atividadesDaOS(o.id).filter(function (a) { return situExec(a) === 'execucao' && a.resp; }).map(function (a) { return primeiroNome(a.resp); });
  if (!n.length && typeof respAgora === 'function') { var r = respAgora(o.id); return r === '—' ? '' : r; }
  return n.join(', ');
}

/* ---------- impedimentos vistos pelo pátio ----------
   Gravado em cada OS (o.bloq) antes de salvar. O banco copia para os_patio só o motivo genérico (lista fechada de
   motivos, sem descrição livre) e recusa iniciar/concluir tarefa impedida. Exceções do administrador já vêm liberadas. */
var MOTIVOS_PATIO = MOTIVOS.concat(['Aguardando autorização', 'Orçamento recusado']);
function motivoPatio(m) { return MOTIVOS_PATIO.indexOf(m) >= 0 ? m : 'Outros'; }
function bloqueioOS(o) {
  if (recusada(o)) return { total: 'Orçamento recusado', tarefas: [] };
  var tot = !autorizada(o) ? 'Aguardando autorização' : (pendAbertas(o.id).filter(function (p) { return p.total; })[0] || {}).motivo || null;
  var r = { total: tot ? motivoPatio(tot) : null, tarefas: [] };
  if (typeof TAR === 'undefined' || !TAR.ok) { r.tarefas = (o.bloq && o.bloq.tarefas) || []; return r; } // sem a lista de tarefas, mantém o último cálculo
  atividadesDaOS(o.id).forEach(function (a) {
    if (!a.tarefa) return;
    var im = impedimentos(a, o);
    if (tot && a.excecao && autorizada(o)) { r.tarefas.push({ id: a.tarefa, livre: true }); return; } // exceção registrada libera esta tarefa
    if (!tot && im.length) r.tarefas.push({ id: a.tarefa, motivo: motivoPatio(im[0].motivo) });
  });
  return r;
}
window.calcularBloqueios = function () { OS.forEach(function (o) { o.bloq = emProducao(o) || recusada(o) ? bloqueioOS(o) : null; }); };
if (typeof window.separar === 'function') { var separarOrig = window.separar; window.separar = function () { try { calcularBloqueios(); } catch (e) {} return separarOrig.apply(this, arguments); }; }

/* ---------- calendário e capacidade ---------- */
var DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
function jornadaPadrao() {
  var c = cfg(); return c.jornada || { periodos: [['07:30', '11:30'], ['13:00', '18:00']], intervalo: { ini: '15:00', min: 30 }, dias: [1, 2, 3, 4, 5] };
}
function minutos(hm) { var p = String(hm || '0:0').split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
function horasJornada(j) { var m = 0; (j.periodos || []).forEach(function (p) { m += Math.max(0, minutos(p[1]) - minutos(p[0])); }); return Math.max(0, m - (j.intervalo ? +j.intervalo.min || 0 : 0)) / 60; }
function feriado(d) { var k = isoD(d); return (cfg().feriados || []).find(function (f) { return f.data === k; }); }
function ausencia(f, d) { var k = isoD(d); return (f.ausencias || []).find(function (a) { return a.ini <= k && k <= (a.fim || a.ini); }); }
// horas teóricas (jornada do dia) e disponíveis (descontando feriado, ausência, início/fim de disponibilidade)
function horasTeoricas(f, d) { var j = f.jornada || jornadaPadrao(); return (j.dias || [1, 2, 3, 4, 5]).indexOf(d.getDay()) >= 0 ? horasJornada(j) : 0; }
function horasDisponiveis(f, d) {
  if (!f || f.situ === 'Desligado' || f.tipo === 'parceiro') return f && f.tipo === 'parceiro' ? horasParceiro(f, d) : 0;
  var k = isoD(d);
  if (f.dispIni && k < f.dispIni) return 0;
  if (f.dispFim && k > f.dispFim) return 0;
  if (feriado(d) || ausencia(f, d)) return 0;
  var ex = (f.excecoes || []).find(function (e) { return e.data === k; });
  if (ex) return +ex.horas || 0;
  return horasTeoricas(f, d);
}
function horasParceiro(f, d) { var ag = (V2.agParc || []).find(function (g) { return g.func === f.id && g.data === isoD(d) && g.situ !== 'cancelado'; }); return ag ? (+ag.horas || 0) : 0; }
function podeFazer(f, tipo) { return f && (f.principal === tipo || (f.comps || []).indexOf(tipo) >= 0); }
function horasRegistradas(funcId, d) {
  var k = isoD(d), t = 0;
  V2.ativ.forEach(function (a) { (a.regs || []).forEach(function (r) { if (r.func === funcId && dia(r.dt) === k && r.tipo === 'registrado') t += +r.h || 0; }); });
  return t;
}
function diasUteis(de, ate) { var n = 0, x = new Date(de); x.setHours(0, 0, 0, 0); while (x < ate) { if ([1, 2, 3, 4, 5].indexOf(x.getDay()) >= 0 && !feriado(x)) n++; x.setDate(x.getDate() + 1); } return n; }
function proximoDiaUtil(d) { var x = new Date(d); do { x.setDate(x.getDate() + 1); } while ([0, 6].indexOf(x.getDay()) >= 0 || feriado(x)); return x; }

/* ---------- cabine (resumo usado em várias telas) ---------- */
function cabineAgora() { var n = new Date(); return (V2.cabine || []).find(function (r) { return r.situ !== 'cancelado' && r.situ !== 'concluido' && new Date(r.ini) <= n && n < new Date(r.fim); }) || null; }
function cabineProxima() { var n = new Date(); return (V2.cabine || []).filter(function (r) { return r.situ !== 'cancelado' && r.situ !== 'concluido' && new Date(r.ini) > n; }).sort(function (a, b) { return new Date(a.ini) - new Date(b.ini); })[0] || null; }
function cabineLivreEm() { var a = cabineAgora(); if (!a) return new Date(); var fim = new Date(a.fim), l = (V2.cabine || []).filter(function (r) { return r.situ !== 'cancelado' && r.situ !== 'concluido'; }).sort(function (x, y) { return new Date(x.ini) - new Date(y.ini); });
  l.forEach(function (r) { if (new Date(r.ini) <= fim && new Date(r.fim) > fim) fim = new Date(r.fim); }); return fim; }

/* ---------- pendências ---------- */
function abrirPendencia(dados) {
  var p = Object.assign({ id: novoId(), aberta: new Date(), ult: new Date(), resolvida: null, prio: 1, afeta: [], total: false, hist: [] }, dados);
  hist(p, 'Pendência aberta: ' + p.motivo); V2.pend.push(p);
  var o = getOS(p.os); if (o) o.hist.push({ dt: new Date(), quem: quem(), txt: 'Aguardando resolução: ' + p.motivo + (p.total ? ' (impede tudo)' : ' (afeta ' + (p.afeta.map(tipoNome).join(', ') || 'parte') + ')') });
  return p;
}
function resolverPendencia(id, obs) {
  var p = getP(id); if (!p || p.resolvida) return;
  p.resolvida = new Date(); p.ult = new Date(); hist(p, 'Resolvida' + (obs ? ': ' + obs : ''));
  var o = getOS(p.os); if (o) o.hist.push({ dt: new Date(), quem: quem(), txt: 'Pendência resolvida: ' + p.motivo });
}

/* ---------- alertas 2.0 (entram antes dos alertas antigos do painel) ---------- */
window.alertasV2 = function () {
  var a = [];
  pendAbertas().filter(function (p) { return p.prev && new Date(p.prev) < HOJE; }).forEach(function (p) {
    var o = getOS(p.os); if (o) a.push({ c: 'bad', i: '⏳', t: '<b>Previsão de resolução vencida</b> — OS ' + o.id + ' · ' + esc(o.veiculo) + ': ' + esc(p.motivo), go: 'resolucao' });
  });
  return a;
};

/* ---------- menu agrupado (preserva todos os módulos) ---------- */
var GRUPOS = [
  ['Visão geral', [['dashboard', 'painel'], ['producao', 'producao'], ['plano', 'plano']]],
  ['Oficina', [['os', 'carro'], ['kanban', 'kanban'], ['resolucao', 'alerta'], ['cabine', 'cabine'], ['qualidade', 'qualidade'], ['pecas', 'peca'], ['estoque', 'caixa'], ['terminal', 'tarefa']]],
  ['Comercial', [['cli', 'pessoas'], ['seguradoras', 'escudo'], ['whatsapp', 'conversa']]],
  ['Gestão', [['fin', 'dinheiro'], ['despesas', 'recibo'], ['recibos', 'recibo'], ['equipe', 'equipe'], ['parceiros', 'parceiro'], ['rh', 'rh']]],
  ['Relacionamento', [['atend', 'estrela'], ['mkt', 'camera']]],
  ['Inteligência gerencial', [['rel', 'grafico'], ['indicadores', 'indicador'], ['encerramento', 'fechar']]],
  ['Sistema', [['levantamento', 'lista'], ['tv', 'tv'], ['acesso', 'cadeado'], ['config', 'engrenagem']]]
];
var LSP = window.DEMO ? 'icdemo-' : 'ic-'; // preferências de tela; a demonstração usa chaves próprias
var ICONE_PATIO = { tarefas: 'tarefa', osp: 'carro', feito: 'relogio', senha: 'chave', terminal: 'tarefa' };
var fechados = {}; try { fechados = JSON.parse(localStorage.getItem(LSP + 'menu-fechado') || '{}'); } catch (e) {}
window.alternarGrupo = function (g) { fechados[g] = !fechados[g]; try { localStorage.setItem(LSP + 'menu-fechado', JSON.stringify(fechados)); } catch (e) {} render(); };
window.navV2 = function () {
  var l = menu().filter(function (m) { return (!m[3] || isAdm()) && paginaAtiva(m[0]); });
  function item(m, ic) {
    return '<a class="' + (page === m[0] ? 'on' : '') + '" onclick="nav(\'' + m[0] + '\')" tabindex="0" role="button"><span class="i">' + icone(ic) + '</span><span class="t">' + esc(m[2]) + '</span>' +
      (m[0] === 'whatsapp' ? '<span class="pend" id="waPend"' + (waPend ? '' : ' hidden') + '>' + waPend + '</span>' : '') +
      (m[0] === 'resolucao' && pendAbertas().length ? '<span class="pend">' + pendAbertas().length + '</span>' : '') + '</a>';
  }
  if (!isAdm()) return l.map(function (m) { return item(m, ICONE_PATIO[m[0]] || 'ponto'); }).join('');
  var usados = {}, h = '';
  GRUPOS.forEach(function (g) {
    var itens = g[1].map(function (x) { var m = l.find(function (y) { return y[0] === x[0]; }); if (m) usados[m[0]] = 1; return m ? item(m, x[1]) : ''; }).join('');
    if (!itens) return;
    var temAtual = g[1].some(function (x) { return x[0] === page; }), fech = fechados[g[0]] && !temAtual;
    h += '<div class="grupo' + (fech ? ' fechado' : '') + '"><button type="button" class="gtit" onclick="alternarGrupo(\'' + g[0] + '\')" aria-expanded="' + !fech + '">' + esc(g[0]) + '</button><div class="gitens">' + itens + '</div></div>';
  });
  l.forEach(function (m) { if (!usados[m[0]]) h += item(m, 'ponto'); });
  return h;
};

/* ---------- ativação gradual por módulo ----------
   Sempre ligados (fase 1, sem mudança no banco): levantamento inicial, entrada desconhecida, Central de Produção,
   Quadro, Aguardando resolução e indicadores básicos. Os demais são ligados em Configurações → Módulos.
   Sem configuração gravada, só a fase 1 aparece (implantação gradual). */
var MODULOS = [
  ['planejamento', 'Planejamento do dia e terminal da oficina', ['plano', 'terminal']], ['cabine', 'Agenda da cabine de pintura', ['cabine']],
  ['qualidade', 'Qualidade e retrabalho', ['qualidade']], ['pecas', 'Acompanhamento de peças', ['pecas']], ['seguradoras', 'Seguradoras e complementos', ['seguradoras']],
  ['parceiros', 'Parceiros externos', ['parceiros']], ['indicadores', 'Indicadores completos (equipe, qualidade, cabine e financeiro)', []],
  ['encerramento', 'Relatório de encerramento do dia', ['encerramento']], ['tv', 'Painel da oficina (TV)', ['tv']]
];
var PAG_MOD = {}; MODULOS.forEach(function (m) { m[2].forEach(function (pg) { PAG_MOD[pg] = m[0]; }); });
function moduloAtivo(k) { var m = cfg().modulos; return !!(m && m[k]); }
function paginaAtiva(pg) { return !PAG_MOD[pg] || moduloAtivo(PAG_MOD[pg]); }

/* ---------- registro de páginas novas no menu ---------- */
function registrarPagina(id, nome, soAdm, fn) {
  if (!MENU.some(function (m) { return m[0] === id; })) MENU.push([id, '', nome, soAdm ? 1 : 0]);
  PG[id] = function () {
    if (!paginaAtiva(id)) { var m = MODULOS.find(function (x) { return x[0] === PAG_MOD[id]; }); return head(nome, '') + vazio('Módulo “' + esc(m[1]) + '” desligado.', '<button class="btn p" onclick="nav(\'config\')">Ativar em Configurações</button>'); }
    return fn.apply(this, arguments);
  };
}
// funções que só o administrador pode chamar (a tela recusa; os dados também só são gravados pelo administrador)
function soAdmin(nomes) {
  nomes.forEach(function (n) { var f = window[n]; if (typeof f !== 'function' || f.__adm) return;
    var g = function () { if (!isAdm()) { toast('Somente o administrador geral pode fazer isso.', 1); return; } return f.apply(this, arguments); }; g.__adm = 1; window[n] = g; });
}
// cabeçalho de página com nota de origem dos dados
function nota(txt) { return '<p class="nota">' + txt + '</p>'; }
function vazio(txt, acao) { return '<div class="empty">' + txt + (acao ? '<div style="margin-top:10px">' + acao + '</div>' : '') + '</div>'; }

// textos curtos sobre o veículo (sem dados pessoais)
function rotuloOS(o) { return 'OS ' + o.id + ' · ' + esc(o.veiculo || '—') + ' · ' + esc(o.placa || '—'); }

window.V2N = {
  TIPOS: TIPOS, DEPENDE: DEPENDE, MOTIVOS: MOTIVOS, SITU: SITU, ICONES: ICONES, tipoNome: tipoNome, tipoDe: tipoDe, novoId: novoId, dia: dia, hoje: hoje, h1: h1,
  placaParcial: placaParcial, cfg: cfg, implantacao: implantacao, getA: getA, getP: getP, getF: getF, nomeFunc: nomeFunc, primeiroNome: primeiroNome,
  funcAtivos: funcAtivos, icone: icone, chip: chip, hist: hist, atividadesDaOS: atividadesDaOS, situExec: situExec, pendAbertas: pendAbertas,
  pecasFaltando: pecasFaltando, autorizada: autorizada, impedimentos: impedimentos, depsPendentes: depsPendentes, situAtividade: situAtividade,
  contexto: contexto, situOS: situOS, proximaAtividade: proximaAtividade, respOS: respOS, jornadaPadrao: jornadaPadrao, horasJornada: horasJornada,
  horasTeoricas: horasTeoricas, horasDisponiveis: horasDisponiveis, podeFazer: podeFazer, horasRegistradas: horasRegistradas, diasUteis: diasUteis,
  proximoDiaUtil: proximoDiaUtil, feriado: feriado, ausencia: ausencia, cabineAgora: cabineAgora, cabineProxima: cabineProxima, cabineLivreEm: cabineLivreEm,
  abrirPendencia: abrirPendencia, resolverPendencia: resolverPendencia, registrarPagina: registrarPagina, soAdmin: soAdmin, nota: nota, vazio: vazio,
  rotuloOS: rotuloOS, LSP: LSP, funcDoUsuario: funcDoUsuario, minutos: minutos, FINAIS: FINAIS, aguardaEtapa: aguardaEtapa, pecasDaAtividade: pecasDaAtividade,
  bloqueioOS: bloqueioOS, MOTIVOS_PATIO: MOTIVOS_PATIO, MODULOS: MODULOS, moduloAtivo: moduloAtivo, paginaAtiva: paginaAtiva
};
})();
