/* Impacto e Cia 2.0 — planejamento
   Competências e disponibilidade da equipe, Planejamento do dia (motor de regras determinístico, sem IA),
   fechamento diário e terminal simplificado (tablet/computador compartilhado, operado pela administração). */
(function () {
'use strict';
var N = window.V2N, chip = N.chip;
var PESOS_PADRAO = { risco: 30, prazo: 20, espera: 15, proximidade: 15, liberacao: 10, admin: 10 };
var NOMES_CRIT = { risco: 'risco de atraso', prazo: 'prazo confirmado com o cliente', espera: 'tempo parado', proximidade: 'perto de terminar', liberacao: 'libera outros serviços', admin: 'prioridade da administração' };
function pesos() { return Object.assign({}, PESOS_PADRAO, N.cfg().pesos || {}); }
var diaPlano = null; // data em edição (padrão: hoje, ou o próximo dia útil se hoje não for dia de trabalho)
function dataPlano() { if (!diaPlano) { var x = new Date(HOJE); if ([0, 6].indexOf(x.getDay()) >= 0 || N.feriado(x)) x = N.proximoDiaUtil(x); diaPlano = x; } return diaPlano; }
function chave(d) { return isoD(d); }
function plano(d) { V2.plano = V2.plano || {}; var k = chave(d); return V2.plano[k] || null; }

/* ---------- pontuação (critérios normalizados de 0 a 1; correlacionados não somam duas vezes) ---------- */
function criterios(a, o, todas) {
  var c = {};
  var uteis = o.previsao ? N.diasUteis(HOJE, new Date(o.previsao.getTime() + 864e5)) : null;
  // risco de atraso: atrasado = 1; quanto menos dias úteis até a previsão, maior. Sem previsão: 0 (não inventa prazo)
  c.risco = !o.previsao ? 0 : atrasado(o) ? 1 : Math.max(0, Math.min(1, 1 - (uteis - 1) / 6));
  // prazo confirmado só pesa quando há risco (evita contar o mesmo prazo duas vezes como se fosse independente)
  c.prazo = o.previsaoConfirmada && o.previsao ? c.risco * 0.5 + 0.5 * (c.risco > 0 ? 1 : 0) : 0;
  var de = diasEtapa(o); c.espera = de == null ? 0 : Math.min(1, de / 7);
  c.proximidade = Math.min(1, progresso(o) / 100);
  var dependentes = todas.filter(function (x) { return x.os === a.os && x !== a && N.situExec(x) !== 'concluida' && ((N.DEPENDE[x.tipo] || []).indexOf(a.tipo) >= 0 || (x.deps || []).indexOf(a.id) >= 0); }).length;
  c.liberacao = Math.min(1, dependentes / 2);
  c.admin = Math.min(1, (o.prioridade || 0) / 2);
  return c;
}
function pontuar(a, o, todas) {
  var p = pesos(), c = criterios(a, o, todas), tot = 0, soma = 0, parts = [];
  Object.keys(p).forEach(function (k) { tot += p[k]; soma += p[k] * c[k]; if (c[k] > 0) parts.push([k, p[k] * c[k]]); });
  parts.sort(function (x, y) { return y[1] - x[1]; });
  var porq = parts.slice(0, 2).map(function (x) { return NOMES_CRIT[x[0]]; });
  return { nota: tot ? soma / tot : 0, porq: porq.length ? 'Porque: ' + porq.join(' e ') : 'Sem urgência registrada; ordem de chegada', c: c };
}

/* ---------- motor de sugestão ---------- */
// Regras: só atividades elegíveis (autorizada, sem impedimento, dependências feitas); só quem tem a competência e
// horas disponíveis no dia; ninguém em duas atividades ao mesmo tempo; a mesma pessoa não é contada em dois setores
// (as horas dela são um único saldo); pintura só com cabine livre no dia; parceiros só quando agendados;
// sem estimativa de duração, a atividade entra por ordem de prioridade sem inventar horário.
function sugerir(d, manter) {
  var todas = V2.ativ.slice(), ctx = N.contexto(), velho = plano(d), itens = [], usadas = {}, saldo = {}, cont = {};
  var func = N.funcAtivos().filter(function (f) { return N.horasDisponiveis(f, d) > 0 && (f.principal || (f.comps || []).length); });
  func.forEach(function (f) { saldo[f.id] = N.horasDisponiveis(f, d); cont[f.id] = 0; });
  // 1) ajustes manuais aprovados são preservados (a menos que o administrador peça para refazer tudo)
  if (velho && manter) velho.itens.filter(function (i) { return i.manual; }).forEach(function (i) {
    var a = N.getA(i.ativ); if (!a || N.situExec(a) === 'concluida') return; itens.push(Object.assign({}, i)); usadas[i.ativ] = 1;
    if (saldo[i.func] != null) { saldo[i.func] -= +i.horas || 0; cont[i.func]++; }
  });
  // 2) o que já está em execução continua sendo a atividade atual de quem a faz
  var naoAlocadas = [];
  todas.forEach(function (a) {
    if (usadas[a.id] || N.situExec(a) !== 'execucao' || !a.resp || saldo[a.resp] == null) return;
    var o = getOS(a.os); if (!o || !emProducao(o)) return;
    var im = N.impedimentos(a, o); if (im.length) { usadas[a.id] = 1; naoAlocadas.push({ a: a, motivo: 'Aguardando resolução: ' + im[0].txt }); return; }
    var h = a.estH ? Math.max(0, +a.estH - horasFeitas(a)) : null;
    var jaAtual = itens.some(function (i) { return i.func === a.resp && i.papel === 'atual'; });
    itens.push({ func: a.resp, ativ: a.id, papel: jaAtual ? 'proxima' : 'atual', horas: h, porq: jaAtual ? 'Iniciada e interrompida: retomar depois da atual' : 'Já em execução', nota: 1 }); usadas[a.id] = 1; saldo[a.resp] -= h || 0; cont[a.resp]++;
  });
  // 3) candidatas elegíveis, da maior para a menor nota
  var cabineLivreHoje = !cabineCheia(d);
  var cand = todas.filter(function (a) {
    if (usadas[a.id]) return false; var o = getOS(a.os); if (!o || !emProducao(o)) return false;
    var s = N.situAtividade(a, ctx); if (s !== 'disponivel' && s !== 'fila') return false;
    if (a.tipo === 'pintura' && !cabineLivreHoje) return false;
    return true;
  }).map(function (a) { var o = getOS(a.os), p = pontuar(a, o, todas); return { a: a, o: o, nota: p.nota, porq: p.porq }; })
    .sort(function (x, y) { return y.nota - x.nota || ((x.o.previsao || 9e15) - (y.o.previsao || 9e15)) || x.o.id - y.o.id; });
  // 4) distribuição em duas passadas: primeiro cada um na sua função principal; só depois, quem sobrou com horas
  //    recebe serviço de competência complementar (o lanterneiro que também pinta não sai da lanternagem por causa da pintura).
  //    Atividade sem estimativa NÃO conta como zero hora: depois dela o saldo da pessoa fica incerto e o que vier entra só como alternativa.
  var incerto = {};
  itens.forEach(function (i) { if (i.horas == null && i.papel !== 'alternativa') incerto[i.func] = 1; });
  function alocar(c, principalSo) {
    var a = c.a, h = a.estH ? Math.max(0, +a.estH - horasFeitas(a)) : null;
    var aptos = func.filter(function (f) { return N.podeFazer(f, a.tipo) && (!principalSo || f.principal === a.tipo || a.resp === f.id) && (!a.resp || a.resp === f.id) && cont[f.id] < 3 && (h == null ? saldo[f.id] > 0 : saldo[f.id] >= Math.min(h, 1)); });
    if (!aptos.length) return false;
    aptos.sort(function (x, y) { return ((incerto[x.id] ? 1 : 0) - (incerto[y.id] ? 1 : 0)) || (cont[x.id] - cont[y.id]) || (saldo[y.id] - saldo[x.id]); });
    var f = aptos[0], temAtual = itens.some(function (i) { return i.func === f.id && i.papel === 'atual'; }), temProx = itens.some(function (i) { return i.func === f.id && i.papel === 'proxima'; });
    var papel = incerto[f.id] ? 'alternativa' : !temAtual ? 'atual' : !temProx ? 'proxima' : 'alternativa';
    var hoje = h == null || papel === 'alternativa' ? h : Math.min(h, saldo[f.id]), resto = h != null && papel !== 'alternativa' ? Math.round((h - hoje) * 10) / 10 : 0;
    itens.push({ func: f.id, ativ: a.id, papel: papel, horas: hoje, horasTotal: h, porq: c.porq + (f.principal !== a.tipo ? ' · competência complementar' : '') + (resto > 0 ? ' · ' + N.h1(hoje) + ' hoje, ' + N.h1(resto) + ' no próximo dia' : '') + (incerto[f.id] ? ' · saldo incerto (há atividade sem estimativa): entra como alternativa' : ''), nota: Math.round(c.nota * 100) / 100 });
    usadas[a.id] = 1; cont[f.id]++;
    if (papel !== 'alternativa') { if (h == null) incerto[f.id] = 1; else saldo[f.id] -= hoje; }
    return true;
  }
  cand.forEach(function (c) { alocar(c, true); });
  cand.forEach(function (c) { if (!usadas[c.a.id] && !alocar(c, false)) naoAlocadas.push({ a: c.a, motivo: c.a.resp ? N.nomeFunc(c.a.resp) + ' sem horas livres' : 'ninguém com essa competência e horas livres' }); });
  return { itens: itens, naoAlocadas: naoAlocadas, gerado: new Date(), carga: cargaPorSetor(d, cand.map(function (c) { return c.a; })) };
}
// demanda x capacidade por setor (para apontar gargalo): demanda = atividades liberadas do tipo; capacidade = quem tem o tipo
// como função principal; quem só tem como complementar aparece à parte (pode ajudar, mas não é capacidade garantida)
function cargaPorSetor(d, liberadas) {
  if (!liberadas) { var ctx = N.contexto(); liberadas = V2.ativ.filter(function (a) { var o = getOS(a.os), s = o && emProducao(o) && N.situAtividade(a, ctx); return s === 'disponivel' || s === 'fila' || s === 'execucao'; }); }
  var r = {};
  liberadas.forEach(function (a) { var x = r[a.tipo] = r[a.tipo] || { tipo: a.tipo, est: 0, semEst: 0, n: 0, cap: 0, capComp: 0, quem: [], ajuda: [] }; x.n++; if (a.estH) x.est += Math.max(0, +a.estH - horasFeitas(a)); else x.semEst++; });
  // ajuda de quem tem a competência como complementar = só as horas que sobram depois da demanda da própria função principal
  N.funcAtivos().forEach(function (f) { var h = N.horasDisponiveis(f, d); if (!h) return;
    var livre = Math.max(0, h - (r[f.principal] ? r[f.principal].est : 0));
    Object.keys(r).forEach(function (k) { if (f.principal === k) { r[k].cap += h; r[k].quem.push(f.nome.split(' ')[0]); } else if ((f.comps || []).indexOf(k) >= 0) { r[k].capComp += livre; if (livre > 0) r[k].ajuda.push(f.nome.split(' ')[0]); } }); });
  return Object.keys(r).map(function (k) { var x = r[k]; x.sobrecarga = x.est > x.cap + x.capComp || (x.cap + x.capComp === 0 && x.n > 0); return x; }).sort(function (a, b) { return b.sobrecarga - a.sobrecarga || (b.est - b.cap) - (a.est - a.cap); });
}
window.cargaPorSetor = cargaPorSetor;
function horasFeitas(a) { return (a.regs || []).reduce(function (t, r) { return t + (+r.h || 0); }, 0); }
function cabineCheia(d) { // a cabine está reservada (pintura, manutenção ou indisponível) durante toda a jornada do dia?
  var k = chave(d), j = N.jornadaPadrao(), ini = N.minutos(j.periodos[0][0]), fim = N.minutos(j.periodos[j.periodos.length - 1][1]), livre = fim - ini;
  (V2.cabine || []).forEach(function (r) { if (r.situ === 'cancelado' || chave(new Date(r.ini)) !== k) return; var a = new Date(r.ini), b = new Date(r.fim);
    livre -= Math.max(0, Math.min(fim, b.getHours() * 60 + b.getMinutes() + (chave(b) !== k ? 1440 : 0)) - Math.max(ini, a.getHours() * 60 + a.getMinutes())); });
  return livre <= 30;
}

/* ---------- página ---------- */
N.registrarPagina('plano', 'Planejamento do Dia', 1, function () {
  var d = dataPlano(), p = plano(d), func = N.funcAtivos(), k = chave(d);
  var h = head('Planejamento do dia', 'Quem faz o quê, na ordem certa. “Sugerir planejamento” monta uma proposta pelas regras; ajuste e aprove.',
    '<input type="date" class="inp sm" value="' + k + '" onchange="planoDia(this.value)" aria-label="Dia do planejamento">' +
    '<button class="btn" onclick="dlgSimular()">Simular transferência</button><button class="btn p" onclick="sugerirPlano()">Sugerir planejamento</button>');
  func = func.filter(function (f) { return f.principal || (f.comps || []).length; }); var semComp = N.funcAtivos().filter(function (f) { return func.indexOf(f) < 0; });
  var tot = { teo: 0, disp: 0, parc: 0, plan: 0, reg: 0, semEst: 0 };
  func.forEach(function (f) { if (f.tipo === 'parceiro') tot.parc += N.horasDisponiveis(f, d); else { tot.teo += N.horasTeoricas(f, d); tot.disp += N.horasDisponiveis(f, d); } tot.reg += N.horasRegistradas(f.id, d); });
  var planInt = 0;
  if (p) p.itens.forEach(function (i) { if (i.papel === 'alternativa') return; var f = N.getF(i.func); if (i.horas == null) tot.semEst++; else { tot.plan += +i.horas; if (!f || f.tipo !== 'parceiro') planInt += +i.horas; } });
  var saldo = Math.max(0, tot.disp - planInt);
  h += '<div class="kpis">' + kpi('Capacidade teórica', N.h1(tot.teo), '', 'mut', 'jornada × equipe interna') + kpi('Disponível antes do planejamento', N.h1(tot.disp), '', '', 'equipe interna, sem ausências e feriados' + (tot.parc ? ' · + ' + N.h1(tot.parc) + ' de parceiro agendado' : '')) +
    kpi('Planejado com estimativa', N.h1(tot.plan), '', 'pri', p ? 'soma das durações informadas' : 'sem planejamento') +
    kpi('Sem estimativa', p ? plural(tot.semEst, 'atividade', 'atividades') : '—', '', tot.semEst ? 'warn' : 'mut', tot.semEst ? 'duração desconhecida: não conta como zero' : 'todas com duração') +
    kpi(tot.semEst ? 'Saldo provisório' : p && p.aprovado ? 'Disponibilidade confirmada' : 'Saldo estimado', p ? N.h1(saldo) : '—', '', tot.semEst ? 'warn' : p && p.aprovado ? 'ok' : 'pri', !p ? 'gere o planejamento' : tot.semEst ? 'incerto: não use para prometer serviço novo' : (p.aprovado ? 'plano aprovado, todas as atividades com estimativa' : 'vira confirmada ao aprovar')) +
    kpi('Registrada', N.h1(tot.reg), '', 'ok', 'horas informadas no fechamento') + '</div>';
  var carga = cargaPorSetor(d).filter(function (x) { return x.sobrecarga; });
  if (carga.length) h += '<div class="al warn" style="display:block"><b>Sobrecarga por setor</b>' + carga.map(function (x) {
    return '<div class="sm">' + esc(N.tipoNome(x.tipo)) + ': ' + N.h1(x.est) + ' estimadas' + (x.semEst ? ' + ' + plural(x.semEst, 'atividade sem estimativa', 'atividades sem estimativa') : '') + ' para ' + N.h1(x.cap) + ' de quem tem como função principal' + (x.quem.length ? ' (' + esc(x.quem.join(', ')) + ')' : '') +
      (x.ajuda.length ? '. Ajuda possível sem prejudicar a própria função: ' + esc(x.ajuda.join(', ')) + ' (' + N.h1(x.capComp) + ')' : '') + '.</div>'; }).join('') + '</div>';
  if (!func.length) return h + N.vazio('Cadastre a equipe em Equipe → competências e disponibilidade.', '<button class="btn p" onclick="nav(\'equipe\')">Abrir Equipe</button>');
  h += '<div class="row" style="gap:8px;margin:4px 0 12px;flex-wrap:wrap">' + (p ? (p.aprovado ? '<span class="b ok">Aprovado em ' + fdhc(new Date(p.aprovado)) + '</span>' : '<span class="b warn">Proposta não aprovada</span>') +
    (p.encerrado ? ' <span class="b mut">Dia encerrado</span>' : '') : '<span class="b mut">Nenhum planejamento para este dia</span>') + '<span class="sp" style="flex:1"></span>' +
    (p && !p.aprovado ? '<button class="btn ok" onclick="aprovarPlano()">Aprovar planejamento</button>' : '') +
    (p ? '<button class="btn" onclick="recalcularPlano()">Recalcular (mantém ajustes)</button><button class="btn" onclick="dlgFechamento()">' + (p.encerrado ? 'Ver fechamento' : 'Encerrar o dia') + '</button>' : '') + '</div>';
  if (semComp.length) h += N.nota('Fora do planejamento por não terem competência de produção cadastrada: ' + semComp.map(function (f) { return esc(f.nome); }).join(', ') + '. <a href="#" onclick="nav(\'equipe\');return false">Ajustar em Equipe</a>.');
  h += '<div class="pl-grid">' + func.map(function (f) { return cartaoFunc(f, d, p); }).join('') + '</div>';
  if (p && p.naoAlocadas && p.naoAlocadas.length) h += '<div class="card mt"><h2>Não couberam no dia <span class="b">' + p.naoAlocadas.length + '</span></h2>' + p.naoAlocadas.map(function (x) { var a = N.getA(x.a), o = a && getOS(a.os); return a && o ? '<div class="al"><span>' + N.rotuloOS(o) + ' · ' + esc(N.tipoNome(a.tipo)) + ' — ' + esc(x.motivo) + '</span><button class="btn sm" onclick="dlgAdicionarPlano(' + a.id + ')">Encaixar</button></div>' : ''; }).join('') + '</div>';
  h += N.nota('Pesos da prioridade (mudam em Configurações): ' + Object.keys(pesos()).map(function (x) { return NOMES_CRIT[x] + ' ' + pesos()[x] + '%'; }).join(' · ') + '. Sem estimativa de duração, a atividade entra pela prioridade e nenhum horário é inventado.');
  return h;
});
function cartaoFunc(f, d, p) {
  var disp = N.horasDisponiveis(f, d), itens = p ? p.itens.filter(function (i) { return i.func === f.id; }) : [], au = N.ausencia(f, d);
  var plan = itens.reduce(function (t, i) { return t + (i.papel !== 'alternativa' ? +i.horas || 0 : 0); }, 0), semEst = itens.filter(function (i) { return i.horas == null && i.papel !== 'alternativa'; }).length;
  var motivo = disp ? '' : f.tipo === 'parceiro' ? 'parceiro sem agendamento neste dia' : au ? (au.tipo || 'ausente') : N.feriado(d) ? 'feriado' : [0, 6].indexOf(d.getDay()) >= 0 ? 'fim de semana' : f.dispFim && chave(d) > f.dispFim ? 'disponível até ' + fd(parseD(f.dispFim)) : f.dispIni && chave(d) < f.dispIni ? 'começa em ' + fd(parseD(f.dispIni)) : 'indisponível';
  var pend = itens.map(function (i) { var a = N.getA(i.ativ); return a ? N.impedimentos(a).length : 0; }).reduce(function (x, y) { return x + y; }, 0);
  return '<div class="pl-func' + (disp ? '' : ' indisp') + '"><header><div><b>' + esc(f.nome) + '</b><small>' + esc(N.tipoNome(f.principal) || f.cargo || '—') + ((f.comps || []).length ? ' · também ' + esc(f.comps.map(N.tipoNome).join(', ')) : '') + (f.tipo === 'parceiro' ? ' · parceiro' : '') + '</small></div>' +
    '<span class="b ' + (disp ? 'ok' : 'mut') + '">' + (disp ? N.h1(disp) + ' disponíveis' : esc(motivo)) + '</span></header>' +
    (disp ? '<div class="cap" title="Planejado ' + N.h1(plan) + ' de ' + N.h1(disp) + '"><i style="width:' + Math.min(100, plan / disp * 100) + '%"></i>' + (plan > disp ? '<i class="over" style="width:' + Math.min(100, (plan - disp) / disp * 100) + '%"></i>' : '') + '</div>' +
      '<div class="sm mu">Disponível ' + N.h1(disp) + ' · planejado com estimativa ' + N.h1(plan) + '</div>' +
      (semEst ? '<div class="sm" style="color:var(--warn)">' + plural(semEst, 'atividade sem estimativa', 'atividades sem estimativa') + ' · saldo provisório ' + N.h1(Math.max(0, disp - plan)) + ' (incerto, não é garantia)</div>'
        : itens.length ? '<div class="sm" style="color:var(--ok)">Saldo ' + (p && p.aprovado ? 'confirmado' : 'estimado') + ': ' + N.h1(Math.max(0, disp - plan)) + '</div>' : '') +
      (pend ? '<div class="sm" style="color:var(--bad)">' + plural(pend, 'pendência', 'pendências') + '</div>' : '') : '') +
    (itens.length ? itens.sort(function (x, y) { return ['atual', 'proxima', 'alternativa'].indexOf(x.papel) - ['atual', 'proxima', 'alternativa'].indexOf(y.papel); }).map(function (i) { return itemPlano(i, d); }).join('') : (disp ? '<p class="sm mu" style="margin:0">Nada planejado.</p>' : '')) +
    (disp ? '<button class="btn sm" onclick="dlgAdicionarPlano(null,' + f.id + ')">+ Adicionar atividade</button>' : '') + '</div>';
}
function itemPlano(i, d) {
  var a = N.getA(i.ativ), o = a && getOS(a.os); if (!a || !o) return '';
  var s = N.situAtividade(a), im = N.impedimentos(a, o);
  return '<div class="pl-it ' + i.papel + (i.manual ? ' manual' : '') + '"><span class="papel">' + { atual: 'Atual', proxima: 'Próxima', alternativa: 'Alternativa' }[i.papel] + '</span>' +
    '<b>' + esc(N.tipoNome(a.tipo)) + (a.desc && a.desc !== N.tipoNome(a.tipo) ? ' — ' + esc(a.desc) : '') + '</b><span>' + N.rotuloOS(o) + (o.cor && o.cor !== '—' ? ' · ' + esc(o.cor) : '') + '</span>' +
    '<span class="row" style="gap:4px">' + chip(s) + (i.horas != null ? '<span class="b mut">' + N.h1(i.horas) + '</span>' : '<span class="b mut">sem estimativa</span>') + ((o.prioridade || 0) ? '<span class="b ' + (o.prioridade > 1 ? 'bad' : 'warn') + '">' + ['', 'alta', 'urgente'][o.prioridade] + '</span>' : '') + (atrasado(o) ? '<span class="b bad">atrasado</span>' : '') + '</span>' +
    (im.length ? '<span class="sm" style="color:var(--bad)">' + esc(im[0].txt) + '</span>' : '') + (i.porq ? '<span class="porq">' + esc(i.porq) + '</span>' : '') +
    '<div class="acs">' + (s === 'resolucao' ? '<span class="b sit-resolucao">Aguardando resolução</span>' : N.noPatio(a) && s !== 'concluido' ? '<span class="b mut">registro pelo pátio</span>' : s === 'execucao' ? '<button class="btn sm ok" onclick="atividadeAcao(' + a.id + ',\'concluir\')">Confirmar conclusão</button>' : s !== 'concluido' ? '<button class="btn sm" onclick="atividadeAcao(' + a.id + ',\'iniciar\')">Iniciar</button>' : '') +
    '<button class="btn sm" onclick="dlgTrocarResp(' + a.id + ')">Trocar responsável</button><button class="btn sm" onclick="adiarPlano(' + a.id + ')">Adiar</button><button class="btn sm" onclick="dlgPendencia(' + a.os + ')">Informar pendência</button></div></div>';
}
window.planoDia = function (v) { diaPlano = parseD(v) || new Date(HOJE); render(); };
window.sugerirPlano = function () {
  var d = dataPlano(), p = plano(d), manter = true;
  if (p && p.itens.some(function (i) { return i.manual; })) manter = confirm('Manter os ajustes manuais já feitos? (OK = manter; Cancelar = refazer tudo)');
  var s = sugerir(d, manter); V2.plano[chave(d)] = { itens: s.itens, naoAlocadas: s.naoAlocadas.map(function (x) { return { a: x.a.id, motivo: x.motivo }; }), gerado: s.gerado, aprovado: null, fech: (p && p.fech) || {} };
  logA('🗓️', 'Planejamento sugerido para ' + fd(d)); refresh(); toast(plural(s.itens.length, 'atividade planejada', 'atividades planejadas'));
};
window.recalcularPlano = function () { // recalcula disponibilidade mantendo o que foi aprovado/ajustado à mão
  var d = dataPlano(), p = plano(d); if (!p) return sugerirPlano();
  p.itens.forEach(function (i) { if (p.aprovado) i.manual = true; });
  var s = sugerir(d, true); p.itens = s.itens; p.naoAlocadas = s.naoAlocadas.map(function (x) { return { a: x.a.id, motivo: x.motivo }; }); p.gerado = s.gerado;
  refresh(); toast('Disponibilidade recalculada; ajustes mantidos');
};
window.aprovarPlano = function () { var p = plano(dataPlano()); if (!p) return; p.aprovado = new Date(); p.aprovadoPor = quem(); logA('✅', 'Planejamento de ' + fd(dataPlano()) + ' aprovado'); refresh(); toast('Planejamento aprovado'); };
window.adiarPlano = function (ativId) { var p = plano(dataPlano()); if (!p) return; p.itens = p.itens.filter(function (i) { return i.ativ !== ativId; }); p.naoAlocadas = (p.naoAlocadas || []).concat([{ a: ativId, motivo: 'adiada pela administração' }]); refresh(); toast('Atividade adiada'); };
window.dlgAdicionarPlano = function (ativId, funcId) {
  var ctx = N.contexto(), lista = V2.ativ.filter(function (a) { var o = getOS(a.os); return o && emProducao(o) && N.situExec(a) !== 'concluida'; });
  showDlg('Adicionar ao planejamento', '<div class="fg">' + fld('Atividade', '<select id="pa_at">' + lista.map(function (a) { var o = getOS(a.os); return '<option value="' + a.id + '"' + (a.id === ativId ? ' selected' : '') + '>OS ' + o.id + ' · ' + esc(o.veiculo) + ' · ' + esc(N.tipoNome(a.tipo)) + ' (' + N.SITU[N.situAtividade(a, ctx)][0] + ')</option>'; }).join('') + '</select>', 1) +
    fld('Profissional', '<select id="pa_fu">' + N.funcAtivos().map(function (f) { return '<option value="' + f.id + '"' + (f.id === funcId ? ' selected' : '') + '>' + esc(f.nome) + '</option>'; }).join('') + '</select>') +
    fld('Papel', '<select id="pa_pp"><option value="proxima">Próxima</option><option value="atual">Atual</option><option value="alternativa">Alternativa</option></select>') + '</div><p class="sm mu">Ajuste manual: fica preservado ao recalcular.</p>',
    '<button class="btn p" onclick="salvarAdicionarPlano()">Adicionar</button>');
};
window.salvarAdicionarPlano = function () {
  var d = dataPlano(), k = chave(d), a = N.getA(+val('pa_at')), f = N.getF(+val('pa_fu'));
  if (!a || !f) return; if (!N.podeFazer(f, a.tipo) && !confirm(f.nome + ' não tem a competência “' + N.tipoNome(a.tipo) + '” cadastrada. Adicionar mesmo assim?')) return;
  var p = V2.plano[k] = V2.plano[k] || { itens: [], naoAlocadas: [], gerado: new Date(), aprovado: null, fech: {} };
  var outro = p.itens.find(function (i) { return i.ativ === a.id; }); if (outro && !confirm('Esta atividade já está planejada para ' + N.nomeFunc(outro.func) + '. Passar para ' + f.nome + '?')) return;
  p.itens = p.itens.filter(function (i) { return i.ativ !== a.id; }); p.naoAlocadas = (p.naoAlocadas || []).filter(function (x) { return x.a !== a.id; });
  p.itens.push({ func: f.id, ativ: a.id, papel: val('pa_pp'), horas: a.estH ? Math.max(0, a.estH - horasFeitas(a)) : null, porq: 'Ajuste manual', manual: true });
  closeDlg(); refresh(); toast('Adicionado');
};
window.dlgTrocarResp = function (ativId) {
  var a = N.getA(ativId), aptos = N.funcAtivos().filter(function (f) { return N.podeFazer(f, a.tipo); }), d = dataPlano();
  showDlg('Trocar responsável · ' + esc(N.tipoNome(a.tipo)), fld('Profissional', '<select id="tr_fu">' + aptos.map(function (f) { return '<option value="' + f.id + '">' + esc(f.nome) + ' · ' + N.h1(N.horasDisponiveis(f, d)) + ' livres</option>'; }).join('') + '</select>') +
    (aptos.length ? '' : '<p class="al warn">Ninguém tem a competência cadastrada.</p>'), aptos.length ? '<button class="btn p" onclick="salvarTrocarResp(' + ativId + ')">Trocar</button>' : '');
};
window.salvarTrocarResp = function (ativId) {
  var a = N.getA(ativId), f = +val('tr_fu'), p = plano(dataPlano()); a.resp = f; N.hist(a, 'Responsável: ' + N.nomeFunc(f));
  if (p) p.itens.forEach(function (i) { if (i.ativ === ativId) { i.func = f; i.manual = true; } });
  closeDlg(); refresh(); toast('Responsável trocado');
};
// simulação: o que muda se a pessoa trabalhar em outro setor no dia (nada é gravado)
window.dlgSimular = function () {
  showDlg('Simular transferência de setor', '<div class="fg">' + fld('Profissional', '<select id="sm_fu">' + N.funcAtivos().map(function (f) { return '<option value="' + f.id + '">' + esc(f.nome) + '</option>'; }).join('') + '</select>') +
    fld('Trabalhar só em', '<select id="sm_ti">' + N.TIPOS.map(function (t) { return '<option value="' + t[0] + '">' + t[1] + '</option>'; }).join('') + '</select>') + '</div><div id="sm_res" class="mt"></div>',
    '<button class="btn p" onclick="simular()">Ver impacto</button>');
};
window.simular = function () {
  var f = N.getF(+val('sm_fu')), tipo = val('sm_ti'), d = dataPlano(), antes = sugerir(d, false), sp = f.principal, sc = f.comps;
  f.principal = tipo; f.comps = []; var depois; try { depois = sugerir(d, false); } finally { f.principal = sp; f.comps = sc; }
  function porTipo(s) { var r = {}; s.itens.forEach(function (i) { var a = N.getA(i.ativ); if (a && i.papel !== 'alternativa') r[a.tipo] = (r[a.tipo] || 0) + 1; }); return r; }
  var A = porTipo(antes), B = porTipo(depois), tipos = Object.keys(Object.assign({}, A, B));
  $('sm_res').innerHTML = '<table class="mini"><thead><tr><th>Setor</th><th class="n">Hoje</th><th class="n">Com a mudança</th></tr></thead><tbody>' + tipos.map(function (t) { var dlt = (B[t] || 0) - (A[t] || 0); return '<tr><td>' + esc(N.tipoNome(t)) + '</td><td class="n">' + (A[t] || 0) + '</td><td class="n">' + (B[t] || 0) + (dlt ? ' <b style="color:' + (dlt > 0 ? 'var(--ok)' : 'var(--bad)') + '">(' + (dlt > 0 ? '+' : '') + dlt + ')</b>' : '') + '</td></tr>'; }).join('') + '</tbody></table>' +
    '<p class="sm mu">Atividades atuais e próximas planejadas por setor. Não couberam: ' + antes.naoAlocadas.length + ' → ' + depois.naoAlocadas.length + '. Nada foi alterado.</p>';
};

/* ---------- fechamento diário ---------- */
var RES = [['concluido', 'Concluído'], ['parcial', 'Parcial'], ['nao', 'Não iniciado'], ['resolucao', 'Aguardando resolução'], ['retrabalho', 'Retrabalho']];
window.dlgFechamento = function () {
  var d = dataPlano(), p = plano(d); if (!p) return toast('Sem planejamento neste dia', 1);
  var itens = p.itens.filter(function (i) { return i.papel !== 'alternativa' || (p.fech[i.ativ]); });
  showDlg('Encerrar o dia · ' + fd(d), '<p class="sm mu" style="margin-top:0">Marque o resultado de cada atividade. Horas são opcionais: quando informadas, contam como <b>tempo registrado</b>; sem elas, nada é estimado como trabalhado.</p>' +
    itens.map(function (i) { var a = N.getA(i.ativ), o = a && getOS(a.os); if (!a || !o) return ''; var f = p.fech[i.ativ] || {};
      var pad = f.res || (N.situExec(a) === 'concluida' ? 'concluido' : N.situExec(a) === 'execucao' ? 'parcial' : '');
      return '<div class="fech-it"><div><b>' + esc(N.primeiroNome(i.func)) + '</b> · ' + esc(N.tipoNome(a.tipo)) + ' · OS ' + o.id + ' ' + esc(o.veiculo) + '</div><div class="opc">' +
        RES.map(function (r) { return '<label><input type="radio" name="fc_' + a.id + '" value="' + r[0] + '"' + (pad === r[0] ? ' checked' : '') + '>' + r[1] + '</label>'; }).join('') + '</div>' +
        '<input class="inp sm" id="fh_' + a.id + '" placeholder="horas (opcional)" inputmode="decimal" value="' + (f.h || '') + '"><input class="inp sm" id="fj_' + a.id + '" placeholder="justificativa (opcional)" value="' + esc(f.just || '') + '"></div>'; }).join(''),
    p.encerrado ? '' : '<button class="btn p" onclick="salvarFechamento()">Encerrar o dia</button>');
};
window.salvarFechamento = function () {
  var d = dataPlano(), p = plano(d), n = 0;
  p.itens.forEach(function (i) {
    var a = N.getA(i.ativ), el = document.querySelector('input[name=fc_' + i.ativ + ']:checked'); if (!a || !el) return;
    var h = parseFloat((val('fh_' + a.id) || '').replace(',', '.')) || null, res = el.value; n++;
    p.fech[a.id] = { res: res, h: h, just: val('fj_' + a.id), func: i.func };
    if (h) { a.regs = a.regs || []; a.regs.push({ dt: new Date(d.getTime() + 12 * 36e5), func: i.func, h: h, tipo: 'registrado' }); }
    if (res === 'concluido' && N.situExec(a) !== 'concluida') { a.situ = 'concluida'; a.fim = a.fim || new Date(); N.hist(a, 'Concluída no fechamento do dia'); }
    if (res === 'parcial' && N.situExec(a) === 'pendente') { a.situ = 'execucao'; a.ini = a.ini || new Date(); N.hist(a, 'Iniciada (fechamento: parcial)'); }
    if (res === 'resolucao') N.abrirPendencia({ os: a.os, motivo: 'Outros', desc: val('fj_' + a.id) || 'Informado no fechamento do dia', total: false, afeta: [a.tipo] });
    if (res === 'retrabalho' && window.abrirRetrabalho) abrirRetrabalho({ os: a.os, servico: a.tipo, problema: val('fj_' + a.id) || 'Informado no fechamento do dia' });
  });
  p.encerrado = new Date(); logA('📋', 'Dia ' + fd(d) + ' encerrado (' + n + ' atividades)'); closeDlg(); refresh(); toast('Dia encerrado');
};
N.soAdmin(['sugerirPlano', 'recalcularPlano', 'aprovarPlano', 'adiarPlano', 'dlgAdicionarPlano', 'salvarAdicionarPlano', 'dlgTrocarResp', 'salvarTrocarResp', 'dlgFechamento', 'salvarFechamento']);
window.sugerirPlanejamento = sugerir; // usado pelo relatório de encerramento e pelos testes

/* ---------- competências e disponibilidade (na Equipe) ---------- */
window.dlgCompetencias = function (id) {
  var f = N.getF(id), j = f.jornada || N.jornadaPadrao();
  showDlg('Competências e disponibilidade · ' + esc(f.nome), '<div class="fg">' +
    fld('Tipo', '<select id="cp_tipo"><option value="interno">Funcionário</option><option value="parceiro"' + (f.tipo === 'parceiro' ? ' selected' : '') + '>Parceiro (freelancer, só quando agendado)</option></select>') +
    fld('Função principal', '<select id="cp_pri"><option value="">—</option>' + N.TIPOS.map(function (t) { return '<option value="' + t[0] + '"' + (f.principal === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select>') +
    '<div class="f full"><span>Também faz</span><div class="chks" style="margin-left:0">' + N.TIPOS.map(function (t) { return '<label class="chk"><input type="checkbox" class="cp_c" value="' + t[0] + '"' + ((f.comps || []).indexOf(t[0]) >= 0 ? ' checked' : '') + '> ' + t[1] + '</label>'; }).join('') + '</div></div>' +
    fld('Disponível a partir de', '<input type="date" id="cp_ini" value="' + (f.dispIni || '') + '">') + fld('Disponível até (saída prevista)', '<input type="date" id="cp_fim" value="' + (f.dispFim || '') + '">') +
    fld('Jornada (períodos)', '<input id="cp_jor" value="' + esc(j.periodos.map(function (p) { return p[0] + '-' + p[1]; }).join(', ')) + '" placeholder="07:30-11:30, 13:00-18:00">') +
    fld('Intervalo da tarde', '<input id="cp_int" value="' + esc(j.intervalo ? j.intervalo.ini + ' ' + j.intervalo.min + 'min' : '') + '" placeholder="15:00 30min">') +
    fld('Login do pátio (opcional)', '<select id="cp_usr"><option value="">— sem login —</option>' + (TAR.equipe || []).filter(function (u) { return u.papel === 'patio'; }).map(function (u) { return '<option value="' + u.id + '"' + (f.usuario === u.id ? ' selected' : '') + '>' + esc(u.nome) + '</option>'; }).join('') + '</select>') +
    '</div><h3>Ausências e indisponibilidades</h3><div id="cp_aus">' + ausHtml(f) + '</div><div class="row mt" style="gap:6px;flex-wrap:wrap"><input type="date" class="inp sm" id="cp_ai"><input type="date" class="inp sm" id="cp_af"><select class="inp sm" id="cp_at">' + opts(['Férias', 'Ausência', 'Afastamento', 'Indisponível', 'Folga']) + '</select><button class="btn sm" onclick="addAusencia(' + id + ')">Adicionar</button></div>' +
    '<p class="sm mu">A saída prevista só retira a pessoa do planejamento depois da data; nada é desligado e o histórico fica preservado.</p>',
    '<button class="btn p" onclick="salvarCompetencias(' + id + ')">Salvar</button>');
};
function ausHtml(f) { return (f.ausencias || []).length ? f.ausencias.map(function (a, i) { return '<div class="row sm" style="gap:8px">' + fd(parseD(a.ini)) + (a.fim && a.fim !== a.ini ? ' a ' + fd(parseD(a.fim)) : '') + ' · ' + esc(a.tipo) + ' <a href="#" onclick="remAusencia(' + f.id + ',' + i + ');return false">remover</a></div>'; }).join('') : '<p class="sm mu">Nenhuma.</p>'; }
window.addAusencia = function (id) { var f = N.getF(id), a = val('cp_ai'), b = val('cp_af') || a; if (!a) return toast('Informe a data', 1); if (b < a) return toast('A data final é antes da inicial', 1); f.ausencias = (f.ausencias || []).concat([{ ini: a, fim: b, tipo: val('cp_at') }]); $('cp_aus').innerHTML = ausHtml(f); };
window.remAusencia = function (id, i) { var f = N.getF(id); f.ausencias.splice(i, 1); $('cp_aus').innerHTML = ausHtml(f); };
window.salvarCompetencias = function (id) {
  var f = N.getF(id), per = val('cp_jor').split(',').map(function (s) { var m = s.trim().match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/); return m ? [m[1].padStart(5, '0'), m[2].padStart(5, '0')] : null; });
  if (per.some(function (x) { return !x; })) return toast('Jornada: use o formato 07:30-11:30, 13:00-18:00', 1);
  var im = val('cp_int').match(/^(\d{1,2}:\d{2})\s+(\d+)\s*min$/);
  if (val('cp_int') && !im) return toast('Intervalo: use o formato 15:00 30min', 1);
  if (val('cp_ini') && val('cp_fim') && val('cp_fim') < val('cp_ini')) return toast('A saída é antes do início', 1);
  f.tipo = val('cp_tipo'); f.principal = val('cp_pri') || null; f.comps = Array.prototype.map.call(document.querySelectorAll('.cp_c:checked'), function (x) { return x.value; }).filter(function (x) { return x !== f.principal; });
  f.dispIni = val('cp_ini') || null; f.dispFim = val('cp_fim') || null; f.usuario = val('cp_usr') || null;
  var jp = N.jornadaPadrao(), nova = { periodos: per, intervalo: im ? { ini: im[1].padStart(5, '0'), min: +im[2] } : null, dias: jp.dias };
  f.jornada = JSON.stringify(nova) === JSON.stringify(jp) ? null : nova;
  logA('👷', 'Competências de ' + f.nome + ' atualizadas'); closeDlg(); refresh(); toast('Salvo');
};
N.soAdmin(['dlgCompetencias', 'salvarCompetencias', 'addAusencia', 'remAusencia']);
// a tela Equipe ganha o resumo de competências e o botão para editar
var pgEquipe = PG.equipe;
PG.equipe = function () {
  var h = pgEquipe();
  return h + '<div class="card mt"><h2>Competências e disponibilidade</h2><div class="tw"><table><thead><tr><th>Profissional</th><th>Principal</th><th>Também faz</th><th>Disponibilidade</th><th class="n">Horas hoje</th><th></th></tr></thead><tbody>' +
    FUNC.map(function (f) { return '<tr><td><b>' + esc(f.nome) + '</b>' + (f.tipo === 'parceiro' ? ' <span class="b mut">parceiro</span>' : '') + (f.situ !== 'Ativo' ? ' <span class="b mut">' + esc(f.situ) + '</span>' : '') + '</td><td>' + esc(N.tipoNome(f.principal) || '—') + '</td><td class="sm">' + esc((f.comps || []).map(N.tipoNome).join(', ') || '—') + '</td>' +
      '<td class="sm">' + (f.dispIni ? 'desde ' + fd(parseD(f.dispIni)) + ' ' : '') + (f.dispFim ? '<span style="color:var(--warn)">até ' + fd(parseD(f.dispFim)) + '</span>' : f.dispIni ? '' : 'sem limite') + ((f.ausencias || []).length ? ' · ' + plural(f.ausencias.length, 'ausência', 'ausências') : '') + '</td>' +
      '<td class="n">' + N.h1(N.horasDisponiveis(f, HOJE)) + '</td><td><button class="btn sm" onclick="dlgCompetencias(' + f.id + ')">Editar</button></td></tr>'; }).join('') +
    '</tbody></table></div>' + N.nota('Jornada padrão: ' + N.jornadaPadrao().periodos.map(function (p) { return p[0] + '–' + p[1]; }).join(' e ') + ', intervalo de ' + ((N.jornadaPadrao().intervalo || {}).min || 0) + ' min = ' + N.h1(N.horasJornada(N.jornadaPadrao())) + ' por dia útil. O percentual de “produtividade” antigo era um número fixo do cadastro; os indicadores de equipe agora vêm dos registros (menu Indicadores).') + '</div>';
};

/* ---------- terminal simplificado (computador/tablet compartilhado, administração) ---------- */
N.registrarPagina('terminal', 'Terminal da oficina', 1, function () {
  var p = plano(new Date(HOJE)), func = N.funcAtivos().filter(function (f) { return N.horasDisponiveis(f, HOJE) > 0 || V2.ativ.some(function (a) { return a.resp === f.id && N.situExec(a) === 'execucao'; }); });
  var h = head('Terminal da oficina', 'Tela simples para um computador ou tablet compartilhado: toque no nome e registre. Ninguém precisa usar o celular pessoal.');
  h += '<div class="tlist term">' + (func.length ? func.map(function (f) {
    var atual = V2.ativ.find(function (a) { return a.resp === f.id && N.situExec(a) === 'execucao'; }), prox = p && p.itens.filter(function (i) { var a = N.getA(i.ativ); return i.func === f.id && a && N.situExec(a) === 'pendente'; })
      .sort(function (x, y) { return N.impedimentos(N.getA(x.ativ)).length - N.impedimentos(N.getA(y.ativ)).length; })[0]; // liberadas primeiro
    var a = atual || (prox && N.getA(prox.ativ)), o = a && getOS(a.os);
    return '<div class="tcard"><div class="row"><b style="font-size:20px">' + esc(f.nome.split(' ')[0]) + '</b><span class="sp"></span>' + (atual ? chip('execucao') : '') + '</div>' +
      (a ? '<div class="tt">' + esc(N.tipoNome(a.tipo)) + '</div><div class="tv">' + esc(o.veiculo) + ' · ' + esc(o.placa) + ' · OS ' + o.id + '</div>' : '<div class="mu">Nada planejado agora.</div>') +
      (a && N.impedimentos(a, o).length ? '<div class="al bad" style="margin:4px 0 0">Aguardando resolução: ' + esc(N.impedimentos(a, o)[0].motivo || 'pendência') + '</div>' : '') +
      (a ? '<div class="acoes">' + (N.impedimentos(a, o).length ? '' : N.noPatio(a) ? '<span class="b mut">Registro pelo celular (pátio)</span>' : atual ? '<button class="btn ok" onclick="atividadeAcao(' + a.id + ',\'concluir\',true)">Concluir</button>' : '<button class="btn p" onclick="atividadeAcao(' + a.id + ',\'iniciar\')">Iniciar</button>') + '<button class="btn" onclick="dlgPendencia(' + a.os + ')">Informar problema</button></div>' : '') + '</div>';
  }).join('') : N.vazio('Ninguém disponível hoje.')) + '</div>';
  return h;
});
})();
