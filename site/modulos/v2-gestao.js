/* Impacto e Cia 2.0 — gestão
   Qualidade e retrabalho, cabine de pintura, seguradoras, parceiros, acompanhamento de peças, indicadores,
   relatório de encerramento do dia e configurações. Valores (custos de retrabalho e de parceiros) ficam no
   documento restrito (V2R), que o pátio nunca recebe. */
(function () {
'use strict';
var N = window.V2N, chip = N.chip;
function dt(x) { return x ? new Date(x) : null; }
function noPeriodo(x, ini, fim) { var t = dt(x); return t && t >= ini && t < fim; }
function osSel(id, filtro) { return '<select id="' + id + '">' + OS.filter(filtro || naOficina).map(function (o) { return '<option value="' + o.id + '">OS ' + o.id + ' · ' + esc(o.veiculo) + ' · ' + esc(o.placa) + '</option>'; }).join('') + '</select>'; }
function dtLocal(x) { var t = dt(x); return t ? isoD(t) + 'T' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0') : ''; }
function lerDtLocal(s) { if (!s) return null; var t = new Date(s); return isNaN(t) ? null : t; }

/* ======================= QUALIDADE E RETRABALHO ======================= */
var CAUSAS = ['Preparação insuficiente', 'Diferença de cor', 'Contaminação na pintura', 'Escorrimento', 'Casca de laranja', 'Desalinhamento de peça', 'Folga ou ruído', 'Peça com defeito', 'Dano no manuseio', 'Limpeza incompleta', 'Falha elétrica', 'Outra'];
var CHECK_PADRAO = {
  lanternagem: ['Alinhamento e folgas conferidos', 'Superfície sem ondulação'],
  preparacao: ['Massa lixada e sem marcas', 'Área limpa e desengraxada'],
  pintura: ['Cor conferida com a original', 'Sem escorrimento ou contaminação', 'Brilho uniforme'],
  montagem: ['Peças fixadas e sem folga', 'Elétrica e lanternas funcionando'],
  polimento: ['Sem marcas de polimento'],
  higienizacao: ['Interior e exterior limpos'],
  conferencia: ['Todos os serviços pedidos feitos', 'Fotos finais', 'Pertences do cliente no lugar']
};
function checklist(tipo) { var c = N.cfg().checklists || {}; return c[tipo] || CHECK_PADRAO[tipo] || ['Serviço conferido']; }
window.dlgConferir = function (osId, ativId) {
  var a = ativId ? N.getA(ativId) : null, tipo = a ? a.tipo : 'conferencia', o = getOS(osId);
  showDlg('Conferência · ' + esc(N.tipoNome(tipo)) + ' · OS ' + osId, '<p class="sm mu" style="margin-top:0">' + N.rotuloOS(o) + '</p>' +
    checklist(tipo).map(function (it, i) { return '<label class="chk"><input type="checkbox" class="cf_i" data-i="' + i + '"> ' + esc(it) + '</label>'; }).join('') +
    fld('Observação', '<input id="cf_obs" maxlength="200">', 1),
    '<button class="btn" onclick="salvarConferencia(' + osId + ',' + (ativId || 0) + ',false)">Reprovar e abrir retrabalho</button><button class="btn ok" onclick="salvarConferencia(' + osId + ',' + (ativId || 0) + ',true)">Aprovar</button>');
};
window.salvarConferencia = function (osId, ativId, ok) {
  var a = ativId ? N.getA(ativId) : null, tipo = a ? a.tipo : 'conferencia', marc = {};
  document.querySelectorAll('.cf_i').forEach(function (x) { marc[checklist(tipo)[+x.dataset.i]] = x.checked; });
  if (ok && Object.keys(marc).some(function (k) { return !marc[k]; }) && !confirm('Há itens não marcados. Aprovar mesmo assim?')) return;
  V2.qual.push({ id: N.novoId(), os: osId, ativ: ativId || null, tipo: tipo, dt: new Date(), quem: quem(), res: ok ? 'aprovado' : 'reprovado', itens: marc, obs: val('cf_obs') });
  if (a) { a.situ = ok ? 'concluida' : 'pendente'; if (!ok) a.fim = null; N.hist(a, ok ? 'Conferida e aprovada' : 'Reprovada na conferência'); }
  getOS(osId).hist.push({ dt: new Date(), quem: quem(), txt: 'Conferência de ' + N.tipoNome(tipo) + ': ' + (ok ? 'aprovada' : 'reprovada') });
  closeDlg();
  if (!ok) { abrirRetrabalho({ os: osId, servico: tipo, problema: val('cf_obs') || 'Reprovado na conferência', detectado: 'Conferência interna' }); dlgRetrabalho(V2.retrab[V2.retrab.length - 1].id); }
  refresh(); toast(ok ? 'Aprovado' : 'Retrabalho aberto');
};
function abrirRetrabalho(d) {
  var r = Object.assign({ id: N.novoId(), dt: new Date(), quem: quem(), situ: 'aberto', causa: '', detectado: 'Conferência interna', horas: null, obs: '', hist: [] }, d);
  N.hist(r, 'Retrabalho registrado'); V2.retrab.push(r);
  var o = getOS(r.os); if (o) o.hist.push({ dt: new Date(), quem: quem(), txt: 'Retrabalho registrado: ' + N.tipoNome(r.servico) });
  return r;
}
window.abrirRetrabalho = abrirRetrabalho;
window.dlgRetrabalho = function (id) {
  var r = id ? V2.retrab.find(function (x) { return x.id === id; }) : null, c = r && (V2R.retrab || {})[r.id] || {};
  showDlg((r ? 'Retrabalho' : 'Registrar retrabalho'), '<div class="fg">' + (r ? '<p class="full">' + N.rotuloOS(getOS(r.os)) + '</p>' : fld('Veículo *', osSel('rt_os'))) +
    fld('Serviço', '<select id="rt_sv">' + N.TIPOS.map(function (t) { return '<option value="' + t[0] + '"' + (r && r.servico === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select>') +
    fld('Identificado em', '<select id="rt_det">' + opts(['Conferência interna', 'Na entrega', 'Reclamação do cliente', 'Seguradora/vistoria'], r ? r.detectado : '') + '</select>') +
    fld('Problema *', '<input id="rt_pb" maxlength="200" value="' + esc(r ? r.problema : '') + '">', 1) +
    fld('Causa provável', '<select id="rt_ca"><option value="">A analisar</option>' + opts(CAUSAS, r ? r.causa : '') + '</select>') +
    fld('Situação', '<select id="rt_si">' + [['aberto', 'Aberto'], ['andamento', 'Em correção'], ['concluido', 'Corrigido']].map(function (x) { return '<option value="' + x[0] + '"' + (r && r.situ === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>') +
    fld('Horas gastas na correção', '<input id="rt_h" inputmode="decimal" value="' + (r && r.horas ? String(r.horas).replace('.', ',') : '') + '" placeholder="se souber">') +
    fld('Custo de material (R$)', '<input id="rt_cu" inputmode="decimal" value="' + (c.valor ? String(c.valor).replace('.', ',') : '') + '" placeholder="se houver">') +
    '<label class="f full chk"><input type="checkbox" id="rt_jos"' + (c.jaNaOS ? ' checked' : '') + '> Este custo já foi lançado na OS ou no financeiro (não somar de novo)</label>' +
    fld('Observação', '<input id="rt_obs" maxlength="200" value="' + esc(r ? r.obs : '') + '">', 1) + '</div>' +
    '<p class="sm mu">O registro serve para achar a causa e melhorar o processo. Ninguém é apontado automaticamente como culpado.</p>',
    '<button class="btn p" onclick="salvarRetrabalho(' + (r ? r.id : 0) + ')">Salvar</button>');
};
window.salvarRetrabalho = function (id) {
  if (!need(['rt_pb'])) return;
  var r = id ? V2.retrab.find(function (x) { return x.id === id; }) : abrirRetrabalho({ os: +val('rt_os'), servico: val('rt_sv'), problema: val('rt_pb') });
  var antes = r.situ;
  Object.assign(r, { servico: val('rt_sv'), detectado: val('rt_det'), problema: val('rt_pb'), causa: val('rt_ca'), situ: val('rt_si'), horas: parseFloat(val('rt_h').replace(',', '.')) || null, obs: val('rt_obs') });
  if (antes !== r.situ) { N.hist(r, 'Situação: ' + r.situ); if (r.situ === 'concluido') r.fim = new Date(); }
  var v = parseFloat(val('rt_cu').replace(/\./g, '').replace(',', '.')) || 0; V2R.retrab = V2R.retrab || {};
  if (v || V2R.retrab[r.id]) V2R.retrab[r.id] = { valor: v, jaNaOS: $('rt_jos').checked };
  closeDlg(); refresh(); toast('Retrabalho salvo');
};
N.registrarPagina('qualidade', 'Qualidade e retrabalho', 1, function () {
  var ab = V2.retrab.filter(function (r) { return r.situ !== 'concluido'; }), conf = V2.qual.slice(-200);
  var ini = new Date(HOJE.getFullYear(), HOJE.getMonth(), 1), mes = V2.qual.filter(function (q) { return noPeriodo(q.dt, ini, d(1)); });
  var aprov = mes.filter(function (q) { return q.res === 'aprovado'; }).length;
  var h = head('Qualidade e retrabalho', 'Conferências por etapa e registro de retrabalho para encontrar causas, sem apontar culpados.', '<button class="btn p" onclick="dlgRetrabalho()">Registrar retrabalho</button>');
  h += '<div class="kpis">' + kpi('Retrabalhos abertos', ab.length, '', ab.length ? 'bad' : 'ok') + kpi('Conferências no mês', mes.length, '', '') +
    kpi('Aprovadas de primeira', mes.length >= 5 ? Math.round(aprov / mes.length * 100) + '%' : '—', '', 'ok', mes.length >= 5 ? aprov + ' de ' + mes.length : 'amostra pequena (' + mes.length + ')') + '</div>';
  h += '<div class="card"><h2>Retrabalhos</h2>' + (V2.retrab.length ? '<div class="tw"><table><thead><tr><th>Data</th><th>Veículo</th><th>Serviço</th><th>Problema</th><th>Causa</th><th>Identificado</th><th>Situação</th><th></th></tr></thead><tbody>' +
    V2.retrab.slice().reverse().map(function (r) { var o = getOS(r.os); return '<tr><td class="nw">' + fd(dt(r.dt)) + '</td><td>' + (o ? N.rotuloOS(o) : '—') + '</td><td>' + esc(N.tipoNome(r.servico)) + '</td><td>' + esc(r.problema) + '</td><td>' + esc(r.causa || 'a analisar') + '</td><td class="sm">' + esc(r.detectado) + '</td><td>' + (r.situ === 'concluido' ? chip('concluido', 'Corrigido') : chip('resolucao', r.situ === 'andamento' ? 'Em correção' : 'Aberto')) + '</td><td><button class="btn sm" onclick="dlgRetrabalho(' + r.id + ')">Abrir</button></td></tr>'; }).join('') +
    '</tbody></table></div>' : N.vazio('Nenhum retrabalho registrado.')) + '</div>';
  var pend = []; V2.ativ.forEach(function (a) { if (N.situExec(a) === 'conferencia') pend.push(a); });
  h += '<div class="grid g2 mt"><div class="card"><h2>Aguardando conferência <span class="b">' + pend.length + '</span></h2>' + (pend.length ? pend.map(function (a) { return '<div class="al go"><span>' + N.rotuloOS(getOS(a.os)) + ' · ' + esc(N.tipoNome(a.tipo)) + '</span><button class="btn sm ok" onclick="dlgConferir(' + a.os + ',' + a.id + ')">Conferir</button></div>'; }).join('') : N.vazio('Nada aguardando conferência.')) + '</div>';
  var pts = N.cfg().checkpoints || {};
  h += '<div class="card"><h2>Pontos de conferência</h2><p class="sm mu">Atividades marcadas passam por “Aguardando conferência” antes de serem dadas como concluídas.</p><div class="chks" style="margin-left:0">' +
    N.TIPOS.map(function (t) { return '<label class="chk"><input type="checkbox"' + (pts[t[0]] ? ' checked' : '') + ' onchange="marcarCheckpoint(\'' + t[0] + '\',this.checked)"> ' + t[1] + '</label>'; }).join('') + '</div>' +
    '<p class="sm mu mt">Os itens de cada lista são editáveis em Configurações.</p></div></div>';
  h += '<div class="card mt"><h2>Últimas conferências</h2>' + (conf.length ? '<div class="tw"><table><thead><tr><th>Data</th><th>Veículo</th><th>Etapa</th><th>Resultado</th><th>Por</th></tr></thead><tbody>' + conf.slice().reverse().slice(0, 30).map(function (q) { var o = getOS(q.os); return '<tr><td class="nw">' + fdhc(dt(q.dt)) + '</td><td>' + (o ? N.rotuloOS(o) : '—') + '</td><td>' + esc(N.tipoNome(q.tipo)) + '</td><td>' + (q.res === 'aprovado' ? chip('concluido', 'Aprovado') : chip('resolucao', 'Reprovado')) + '</td><td>' + esc(q.quem) + '</td></tr>'; }).join('') + '</tbody></table></div>' : N.vazio('Nenhuma conferência registrada.')) + '</div>';
  return h;
});
window.marcarCheckpoint = function (t, on) { var c = N.cfg(); c.checkpoints = c.checkpoints || {}; if (on) c.checkpoints[t] = true; else delete c.checkpoints[t]; refresh(); };
N.soAdmin(['dlgConferir', 'salvarConferencia', 'dlgRetrabalho', 'salvarRetrabalho', 'marcarCheckpoint']);

/* ======================= CABINE DE PINTURA ======================= */
var cabVista = 'dia', cabDia = null;
var CAB_TIPOS = [['pintura', 'Pintura'], ['cura', 'Secagem/cura'], ['manutencao', 'Manutenção'], ['indisponivel', 'Indisponível']];
function conflitos(r) { var a = dt(r.ini), b = dt(r.fim); return (V2.cabine || []).filter(function (x) { return x !== r && x.id !== r.id && x.situ !== 'cancelado' && dt(x.ini) < b && a < dt(x.fim); }); }
function duracaoReal(r) { return r.realIni && r.realFim ? (dt(r.realFim) - dt(r.realIni)) / 36e5 : null; }
N.registrarPagina('cabine', 'Cabine de pintura', 1, function () {
  var dia = cabDia || new Date(HOJE), ca = N.cabineAgora();
  var h = head('Cabine de pintura', 'Agenda da cabine: reservas, secagem, manutenção e conflitos. Horários só quando informados; nada é preenchido sozinho.',
    '<div class="seg"><button class="' + (cabVista === 'dia' ? 'on' : '') + '" onclick="cabVer(\'dia\')">Dia</button><button class="' + (cabVista === 'sem' ? 'on' : '') + '" onclick="cabVer(\'sem\')">Semana</button></div>' +
    '<input type="date" class="inp sm" value="' + isoD(dia) + '" onchange="cabIr(this.value)" aria-label="Dia"><button class="btn p" onclick="dlgCabine()">Nova reserva</button>');
  var hoje = (V2.cabine || []).filter(function (r) { return r.situ !== 'cancelado' && isoD(dt(r.ini)) === isoD(dia); });
  var ocup = hoje.reduce(function (t, r) { return t + (r.tipo === 'pintura' || r.tipo === 'cura' ? (dt(r.fim) - dt(r.ini)) / 36e5 : 0); }, 0), disp = N.horasJornada(N.jornadaPadrao());
  var conf = (V2.cabine || []).filter(function (r) { return r.situ !== 'cancelado' && dt(r.fim) >= HOJE && conflitos(r).length; });
  h += '<div class="kpis">' + kpi('Agora', ca ? (ca.tipo === 'pintura' ? 'Em uso' : CAB_TIPOS.find(function (t) { return t[0] === ca.tipo; })[1]) : 'Livre', '', ca ? 'warn' : 'ok', ca ? descCab(ca) : '') +
    kpi('Livre a partir de', hm(N.cabineLivreEm()) || 'agora', '', '', fd(N.cabineLivreEm())) + kpi('Ocupação técnica no dia', N.h1(ocup), '', 'pri', 'pintura e cura · jornada de ' + N.h1(disp)) +
    kpi('Conflitos', conf.length, '', conf.length ? 'bad' : 'ok', conf.length ? 'reservas sobrepostas' : 'nenhum') + '</div>';
  h += cabVista === 'dia' ? vistaDia(dia, hoje) : vistaSemana(dia);
  var lista = (V2.cabine || []).filter(function (r) { return r.situ !== 'cancelado' && dt(r.fim) >= d(-7); }).sort(function (a, b) { return dt(a.ini) - dt(b.ini); });
  h += '<div class="card mt"><h2>Reservas</h2>' + (lista.length ? '<div class="tw"><table><thead><tr><th>Início</th><th>Fim</th><th>Tipo</th><th>Veículo</th><th class="n">Previsto</th><th class="n">Real</th><th>Situação</th><th></th></tr></thead><tbody>' +
    lista.map(function (r) { var dr = duracaoReal(r); return '<tr' + (conflitos(r).length ? ' style="background:color-mix(in srgb,var(--bad) 7%,transparent)"' : '') + '><td class="nw">' + fdhc(dt(r.ini)) + '</td><td class="nw">' + fdhc(dt(r.fim)) + '</td><td>' + esc(CAB_TIPOS.find(function (t) { return t[0] === r.tipo; })[1]) + '</td><td>' + (r.os ? N.rotuloOS(getOS(r.os) || { id: r.os }) : '—') + '</td><td class="n">' + N.h1((dt(r.fim) - dt(r.ini)) / 36e5) + '</td><td class="n">' + (dr != null ? N.h1(dr) : '—') + '</td><td>' + esc({ reservado: 'Reservado', em_uso: 'Em uso', concluido: 'Concluído' }[r.situ] || r.situ) + (conflitos(r).length ? ' <span class="b bad">conflito</span>' : '') + '</td><td class="nw"><button class="btn sm" onclick="dlgCabine(' + r.id + ')">Abrir</button></td></tr>'; }).join('') +
    '</tbody></table></div>' : N.vazio('Nenhuma reserva.')) + '</div>';
  return h + N.nota('“Previsto” é a reserva; “Real” só aparece quando início e fim reais forem registrados. A comparação entre os dois fica em Indicadores.');
});
function vistaDia(dia, l) {
  var j = N.jornadaPadrao(), h0 = Math.floor(N.minutos(j.periodos[0][0]) / 60), h1 = Math.ceil(N.minutos(j.periodos[j.periodos.length - 1][1]) / 60), PX = 44;
  var horas = ''; for (var x = h0; x < h1; x++) horas += '<div class="cab-h">' + String(x).padStart(2, '0') + ':00</div>';
  var blocos = l.map(function (r) { var a = dt(r.ini), b = dt(r.fim), top = Math.max(0, (a.getHours() + a.getMinutes() / 60 - h0) * PX), alt = Math.max(22, Math.min((h1 - h0) * PX - top, (b - a) / 36e5 * PX));
    return '<div class="cab-res ' + r.tipo + (conflitos(r).length ? ' conflito' : '') + '" style="top:' + top + 'px;height:' + alt + 'px" onclick="dlgCabine(' + r.id + ')"><b>' + hm(a) + '–' + hm(b) + '</b> ' + descCab(r) + '</div>'; }).join('');
  var agora = new Date(), linha = isoD(agora) === isoD(dia) && agora.getHours() >= h0 && agora.getHours() < h1 ? '<div class="cab-agora" style="top:' + ((agora.getHours() + agora.getMinutes() / 60 - h0) * PX) + 'px"></div>' : '';
  return '<div class="card"><h2>' + fd(dia) + (N.feriado(dia) ? ' <span class="b mut">feriado</span>' : '') + '</h2><div class="cab-dia"><div>' + horas + '</div><div class="cab-trilho" style="height:' + (h1 - h0) * PX + 'px">' + blocos + linha + '</div></div></div>';
}
function vistaSemana(dia) {
  var seg = new Date(dia); seg.setDate(seg.getDate() - ((seg.getDay() + 6) % 7)); var dias = [];
  for (var i = 0; i < 5; i++) { var x = new Date(seg); x.setDate(seg.getDate() + i); dias.push(x); }
  return '<div class="card"><h2>Semana de ' + fd(seg) + '</h2><div class="cab-sem">' + dias.map(function (x) {
    var l = (V2.cabine || []).filter(function (r) { return r.situ !== 'cancelado' && isoD(dt(r.ini)) === isoD(x); }).sort(function (a, b) { return dt(a.ini) - dt(b.ini); });
    return '<div class="d' + (isoD(x) === isoD(HOJE) ? ' hoje' : '') + '"><b>' + ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'][(x.getDay() + 6) % 7] + ' ' + fd(x).slice(0, 5) + '</b>' + (N.feriado(x) ? '<span class="b mut">feriado</span>' : '') +
      (l.length ? l.map(function (r) { return '<a href="#" onclick="dlgCabine(' + r.id + ');return false" class="sm">' + hm(dt(r.ini)) + ' ' + descCab(r) + (conflitos(r).length ? ' <span class="b bad">conflito</span>' : '') + '</a>'; }).join('') : '<span class="sm mu">livre</span>') + '</div>';
  }).join('') + '</div></div>';
}
window.cabVer = function (v) { cabVista = v; render(); };
window.cabIr = function (v) { cabDia = parseD(v); render(); };
window.dlgCabine = function (id) {
  var r = id ? V2.cabine.find(function (x) { return x.id === id; }) : null;
  showDlg(r ? 'Reserva da cabine' : 'Nova reserva da cabine', '<div class="fg">' + fld('Tipo', '<select id="cb_tp">' + CAB_TIPOS.map(function (t) { return '<option value="' + t[0] + '"' + (r && r.tipo === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select>') +
    fld('Veículo', '<select id="cb_os"><option value="">— nenhum (manutenção/indisponível) —</option>' + OS.filter(naOficina).map(function (o) { return '<option value="' + o.id + '"' + (r && r.os === o.id ? ' selected' : '') + '>OS ' + o.id + ' · ' + esc(o.veiculo) + '</option>'; }).join('') + '</select>') +
    fld('Início *', '<input type="datetime-local" id="cb_ini" value="' + dtLocal(r ? r.ini : null) + '">') + fld('Fim previsto *', '<input type="datetime-local" id="cb_fim" value="' + dtLocal(r ? r.fim : null) + '">') +
    (r ? fld('Início real', '<input type="datetime-local" id="cb_ri" value="' + dtLocal(r.realIni) + '">') + fld('Fim real', '<input type="datetime-local" id="cb_rf" value="' + dtLocal(r.realFim) + '">') : '') +
    fld('Observação', '<input id="cb_obs" maxlength="200" value="' + esc(r ? r.obs || '' : '') + '">', 1) + '</div><div id="cb_conf"></div>' +
    (r ? '<p class="sm"><a href="#" style="color:var(--bad)" onclick="cancelarCabine(' + r.id + ');return false">Cancelar esta reserva</a></p>' : ''),
    '<button class="btn p" onclick="salvarCabine(' + (r ? r.id : 0) + ')">Salvar</button>');
};
window.salvarCabine = function (id) {
  var ini = lerDtLocal(val('cb_ini')), fim = lerDtLocal(val('cb_fim'));
  if (!ini || !fim) return toast('Informe início e fim', 1); if (fim <= ini) return toast('O fim precisa ser depois do início', 1);
  if (val('cb_tp') === 'pintura' && !val('cb_os')) return toast('Escolha o veículo da pintura', 1);
  var r = id ? V2.cabine.find(function (x) { return x.id === id; }) : { id: N.novoId(), situ: 'reservado', hist: [] };
  var novo = Object.assign({}, r, { tipo: val('cb_tp'), os: val('cb_os') ? +val('cb_os') : null, ini: ini, fim: fim, obs: val('cb_obs') });
  if (id) { novo.realIni = lerDtLocal(val('cb_ri')); novo.realFim = lerDtLocal(val('cb_rf')); if (novo.realIni && novo.realFim && novo.realFim <= novo.realIni) return toast('Fim real antes do início real', 1);
    novo.situ = novo.realFim ? 'concluido' : novo.realIni ? 'em_uso' : 'reservado'; }
  var c = conflitos(novo); if (c.length && !confirm('Conflito com ' + c.length + ' reserva(s): ' + c.map(function (x) { return fdhc(dt(x.ini)) + ' ' + descCab(x).replace(/<[^>]+>/g, ''); }).join('; ') + '. Salvar mesmo assim?')) return;
  if (id) Object.assign(r, novo); else { V2.cabine.push(novo); r = novo; }
  N.hist(r, id ? 'Reserva alterada' : 'Reserva criada'); if (r.os) getOS(r.os).hist.push({ dt: new Date(), quem: quem(), txt: 'Cabine: ' + CAB_TIPOS.find(function (t) { return t[0] === r.tipo; })[1] + ' ' + fdhc(ini) + '–' + hm(fim) });
  closeDlg(); refresh(); toast('Reserva salva');
};
window.cancelarCabine = function (id) { var r = V2.cabine.find(function (x) { return x.id === id; }); if (!confirm('Cancelar a reserva?')) return; r.situ = 'cancelado'; N.hist(r, 'Cancelada'); closeDlg(); refresh(); toast('Reserva cancelada'); };
N.soAdmin(['dlgCabine', 'salvarCabine', 'cancelarCabine']);

/* ======================= SEGURADORAS ======================= */
var SEG_PASSOS = [['vistoria', 'Vistoria'], ['envio', 'Orçamento enviado'], ['autorizacao', 'Autorização'], ['pecasLib', 'Peças liberadas'], ['faturamento', 'Faturado'], ['recebimento', 'Recebido']];
function seg(o) { o.seg = o.seg || {}; o.seg.compl = o.seg.compl || []; return o.seg; }
N.registrarPagina('seguradoras', 'Seguradoras', 1, function () {
  var l = OS.filter(function (o) { return o.origem !== 'Particular' && (naOficina(o) || (o.seg && o.seg.faturamento && !o.seg.recebimento)); });
  var h = head('Seguradoras', 'Andamento de cada sinistro: vistoria, envio do orçamento, autorização, complementos, peças, faturamento e recebimento. A importação do orçamento do Cilia continua na ficha da OS.');
  var aguard = l.filter(function (o) { return !N.autorizada(o) && !recusada(o); }), compl = 0; l.forEach(function (o) { compl += seg(o).compl.filter(function (c) { return c.situ === 'solicitado'; }).length; });
  var fat = l.filter(function (o) { return o.seg && o.seg.faturamento && !o.seg.recebimento; });
  h += '<div class="kpis">' + kpi('Sinistros em andamento', l.length, '', '') + kpi('Aguardando autorização', aguard.length, '', aguard.length ? 'warn' : 'ok') + kpi('Complementos aguardando', compl, '', compl ? 'warn' : 'ok') + kpi('Faturados a receber', fat.length, '', '') + '</div>';
  h += '<div class="card"><div class="tw"><table><thead><tr><th>Veículo</th><th>Seguradora</th><th>Sinistro</th>' + SEG_PASSOS.map(function (p) { return '<th>' + p[1] + '</th>'; }).join('') + '<th>Complementos</th><th></th></tr></thead><tbody>' +
    (l.length ? l.map(function (o) { var s = seg(o); return '<tr><td>' + N.rotuloOS(o) + '</td><td>' + esc(o.origem) + '</td><td>' + esc(o.sinistro || '—') + '</td>' + SEG_PASSOS.map(function (p) {
      var v = s[p[0]]; return '<td class="nw sm">' + (v ? fd(dt(v)) : p[0] === 'autorizacao' && s.situAut === 'pendente' ? '<span class="b warn">aguardando</span>' : '<span class="mu">—</span>') + '</td>'; }).join('') +
      '<td class="sm">' + (s.compl.length ? s.compl.map(function (c) { return '<span class="b ' + (c.situ === 'autorizado' ? 'ok' : c.situ === 'negado' ? 'bad' : 'warn') + '">' + esc(c.situ) + '</span>'; }).join(' ') : '—') + '</td><td><button class="btn sm" onclick="dlgSeguradora(' + o.id + ')">Atualizar</button></td></tr>'; }).join('') : '<tr><td colspan="' + (SEG_PASSOS.length + 5) + '">' + N.vazio('Nenhum sinistro em andamento.') + '</td></tr>') + '</tbody></table></div></div>';
  return h + N.nota('Prazos de resposta da seguradora são calculados em Indicadores (envio → autorização; faturamento → recebimento), separando o que é atraso externo do interno.');
});
window.dlgSeguradora = function (id) {
  var o = getOS(id), s = seg(o);
  showDlg('Seguradora · OS ' + id, '<p class="sm mu" style="margin-top:0">' + N.rotuloOS(o) + ' · ' + esc(o.origem) + (o.sinistro ? ' · sinistro ' + esc(o.sinistro) : '') + '</p><div class="fg">' +
    fld('Situação da autorização', '<select id="sg_aut"><option value="">Não informada</option>' + [['pendente', 'Aguardando'], ['autorizado', 'Autorizado'], ['parcial', 'Autorizado em parte'], ['negado', 'Negado']].map(function (x) { return '<option value="' + x[0] + '"' + (s.situAut === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>') +
    fld('Regulador/analista', '<input id="sg_reg" maxlength="80" value="' + esc(s.regulador || '') + '">') +
    SEG_PASSOS.map(function (p) { return fld(p[1], '<input type="date" id="sg_' + p[0] + '" value="' + (s[p[0]] ? isoD(dt(s[p[0]])) : '') + '">'); }).join('') +
    fld('Nota fiscal', '<input id="sg_nf" maxlength="40" value="' + esc(s.nf || '') + '">') + '</div>' +
    '<h3>Complementos</h3><div id="sg_cl">' + complHtml(o) + '</div><div class="row mt" style="gap:6px"><input class="inp sm" id="sg_cd" placeholder="O que foi pedido" style="flex:1"><button class="btn sm" onclick="addCompl(' + id + ')">Solicitar complemento</button></div>',
    '<button class="btn p" onclick="salvarSeguradora(' + id + ')">Salvar</button>');
};
function complHtml(o) { var s = seg(o); return s.compl.length ? s.compl.map(function (c, i) { return '<div class="row sm" style="gap:6px;padding:4px 0;border-bottom:1px solid var(--line)"><span style="flex:1">' + fd(dt(c.dt)) + ' · ' + esc(c.desc) + (c.resp ? ' · resposta ' + fd(dt(c.resp)) : '') + '</span><select class="inp sm" onchange="situCompl(' + o.id + ',' + i + ',this.value)">' + ['solicitado', 'autorizado', 'negado'].map(function (x) { return '<option' + (c.situ === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>'; }).join('') : '<p class="sm mu">Nenhum complemento.</p>'; }
window.addCompl = function (id) { var o = getOS(id); if (!val('sg_cd')) return toast('Descreva o complemento', 1); seg(o).compl.push({ desc: val('sg_cd'), dt: new Date(), situ: 'solicitado' }); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Complemento solicitado: ' + val('sg_cd') }); $('sg_cd').value = ''; $('sg_cl').innerHTML = complHtml(o); };
window.situCompl = function (id, i, v) { var o = getOS(id), c = seg(o).compl[i]; c.situ = v; c.resp = v === 'solicitado' ? null : new Date(); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Complemento ' + v + ': ' + c.desc }); };
window.salvarSeguradora = function (id) {
  var o = getOS(id), s = seg(o), mud = [];
  SEG_PASSOS.forEach(function (p) { var v = parseD(val('sg_' + p[0])), a = s[p[0]] ? isoD(dt(s[p[0]])) : ''; if ((v ? isoD(v) : '') !== a) { s[p[0]] = v; mud.push(p[1]); } });
  if (val('sg_aut') !== (s.situAut || '')) { s.situAut = val('sg_aut') || null; mud.push('autorização: ' + (s.situAut || 'não informada')); if (s.situAut === 'autorizado' && !s.autorizacao) s.autorizacao = new Date(HOJE); }
  s.regulador = val('sg_reg'); s.nf = val('sg_nf');
  if (mud.length) o.hist.push({ dt: new Date(), quem: quem(), txt: 'Seguradora: ' + mud.join(', ') });
  closeDlg(); refresh(); toast('Salvo');
};
N.soAdmin(['dlgSeguradora', 'addCompl', 'situCompl', 'salvarSeguradora']);

/* ======================= PARCEIROS (polidores e terceirizados) ======================= */
N.registrarPagina('parceiros', 'Parceiros', 1, function () {
  var parc = FUNC.filter(function (f) { return f.tipo === 'parceiro'; }), ag = (V2.agParc || []).filter(function (g) { return g.situ !== 'cancelado'; }).sort(function (a, b) { return a.data < b.data ? -1 : 1; });
  var h = head('Parceiros', 'Profissionais externos (polidores e outros). Só entram no planejamento nos dias agendados. Nenhuma mensagem é enviada automaticamente.', '<button class="btn" onclick="nav(\'equipe\')">Cadastrar parceiro</button><button class="btn p" onclick="dlgAgParc()">Agendar</button>');
  var prox = OS.filter(function (o) { return emProducao(o) && N.atividadesDaOS(o.id).some(function (a) { return a.tipo === 'polimento' && N.situExec(a) !== 'concluida'; }) && !(V2.agParc || []).some(function (g) { return g.os === o.id && g.situ !== 'cancelado'; }); })
    .filter(function (o) { return [5, 7, 6].indexOf(et(o)) >= 0 || progresso(o) >= 60; });
  if (prox.length) h += '<div class="card"><h2>Sugestão: chamar parceiro de polimento</h2>' + prox.map(function (o) { return '<div class="al go"><span>' + N.rotuloOS(o) + ' · ' + esc(nomeEtapa(o)) + ' · ' + progresso(o) + '% feito — vai precisar de polimento</span><button class="btn sm" onclick="dlgAgParc(' + o.id + ')">Agendar</button></div>'; }).join('') + '</div>';
  h += '<div class="grid g2 mt"><div class="card"><h2>Parceiros cadastrados</h2>' + (parc.length ? parc.map(function (f) { return '<div class="eq-it"><b>' + esc(f.nome) + '</b><span class="sm mu">' + esc(N.tipoNome(f.principal) || f.cargo || '') + '</span></div>'; }).join('') : N.vazio('Nenhum parceiro. Em Equipe, cadastre a pessoa e marque o tipo “Parceiro” em Competências.')) + '</div>';
  h += '<div class="card"><h2>Agendamentos</h2>' + (ag.length ? '<div class="tw"><table><thead><tr><th>Data</th><th>Parceiro</th><th>Veículo</th><th>Serviço</th><th class="n">Horas</th><th>Situação</th><th class="n">Valor</th><th></th></tr></thead><tbody>' + ag.map(function (g) { var v = (V2R.parc || {})[g.id]; return '<tr><td class="nw">' + fd(parseD(g.data)) + '</td><td>' + esc(N.nomeFunc(g.func)) + '</td><td>' + (g.os ? 'OS ' + g.os : '—') + '</td><td>' + esc(g.servico || '') + '</td><td class="n">' + N.h1(g.horas) + '</td><td>' + esc(g.situ) + '</td><td class="n">' + (v && v.valor ? brl(v.valor) + (v.fin ? ' <span class="b mut" title="lançado no financeiro">fin.</span>' : '') : '—') + '</td><td><button class="btn sm" onclick="dlgAgParc(null,' + g.id + ')">Abrir</button></td></tr>'; }).join('') + '</tbody></table></div>' : N.vazio('Nenhum agendamento.')) + '</div></div>';
  return h + N.nota('O valor combinado fica só no escritório. Ao lançar no financeiro, ele aparece uma única vez (como conta a pagar ligada à OS) e não é somado de novo nos indicadores.');
});
window.dlgAgParc = function (osId, id) {
  var g = id ? V2.agParc.find(function (x) { return x.id === id; }) : null, parc = FUNC.filter(function (f) { return f.tipo === 'parceiro'; }), v = g && (V2R.parc || {})[g.id] || {};
  if (!parc.length) return toast('Cadastre um parceiro primeiro (Equipe → Competências → tipo Parceiro)', 1);
  showDlg(g ? 'Agendamento' : 'Agendar parceiro', '<div class="fg">' + fld('Parceiro', '<select id="ap_f">' + parc.map(function (f) { return '<option value="' + f.id + '"' + (g && g.func === f.id ? ' selected' : '') + '>' + esc(f.nome) + '</option>'; }).join('') + '</select>') +
    fld('Data *', '<input type="date" id="ap_d" value="' + (g ? g.data : '') + '">') + fld('Horas combinadas *', '<input id="ap_h" inputmode="decimal" value="' + (g ? String(g.horas).replace('.', ',') : '') + '">') +
    fld('Veículo', '<select id="ap_os"><option value="">—</option>' + OS.filter(function (o) { return naOficina(o) || (g && g.os === o.id); }).map(function (o) { return '<option value="' + o.id + '"' + ((g ? g.os : osId) === o.id ? ' selected' : '') + '>OS ' + o.id + ' · ' + esc(o.veiculo) + '</option>'; }).join('') + '</select>') +
    fld('Serviço', '<input id="ap_s" value="' + esc(g ? g.servico : 'Polimento') + '">') + fld('Situação', '<select id="ap_si">' + opts(['agendado', 'confirmado', 'feito', 'cancelado'], g ? g.situ : 'agendado') + '</select>') +
    fld('Valor combinado (R$)', '<input id="ap_v" inputmode="decimal" value="' + (v.valor ? String(v.valor).replace('.', ',') : '') + '">') +
    (v.fin ? '<p class="f sm mu">Já lançado no financeiro.</p>' : '<label class="f chk"><input type="checkbox" id="ap_fin"> Lançar como conta a pagar</label>') + '</div>',
    '<button class="btn p" onclick="salvarAgParc(' + (g ? g.id : 0) + ')">Salvar</button>');
};
window.salvarAgParc = function (id) {
  var h = parseFloat(val('ap_h').replace(',', '.')); if (!val('ap_d') || !(h > 0)) return toast('Informe data e horas', 1);
  V2.agParc = V2.agParc || []; var g = id ? V2.agParc.find(function (x) { return x.id === id; }) : { id: N.novoId(), hist: [] };
  var dup = V2.agParc.find(function (x) { return x !== g && x.func === +val('ap_f') && x.data === val('ap_d') && x.situ !== 'cancelado'; });
  if (dup && !confirm('Este parceiro já tem agendamento neste dia. Salvar mesmo assim?')) return;
  Object.assign(g, { func: +val('ap_f'), data: val('ap_d'), horas: h, os: val('ap_os') ? +val('ap_os') : null, servico: val('ap_s'), situ: val('ap_si') }); N.hist(g, id ? 'Alterado' : 'Agendado');
  if (!id) V2.agParc.push(g);
  V2R.parc = V2R.parc || {}; var vv = val('ap_v') ? N.fin.num(val('ap_v')) || 0 : 0, reg = V2R.parc[g.id] || {}; reg.valor = vv; if (val('ap_v') && vv === 0) reg.zero = true; else delete reg.zero;
  if ($('ap_fin') && $('ap_fin').checked && vv > 0) { var f = { id: finSeq++, t: 'p', desc: (g.servico || 'Serviço de parceiro') + (g.os ? ' (OS ' + g.os + ')' : ''), parte: N.nomeFunc(g.func), cat: 'Parceiros', os: g.os, valor: vv, venc: parseD(g.data), pag: null, forma: 'PIX' }; if (g.os) { N.fin.somarCusto(getOS(g.os), 'outros', vv); f.somou = vv; } FIN.push(f); reg.fin = f.id; }
  V2R.parc[g.id] = reg; if (g.os) getOS(g.os).hist.push({ dt: new Date(), quem: quem(), txt: 'Parceiro ' + N.nomeFunc(g.func) + ': ' + g.situ + ' para ' + fd(parseD(g.data)) });
  closeDlg(); refresh(); toast('Agendamento salvo');
};
N.soAdmin(['dlgAgParc', 'salvarAgParc']);

/* ======================= PEÇAS (acompanhamento por OS) ======================= */
var PSITU = [['necessaria', 'Necessária'], ['cotacao', 'Em cotação'], ['aguardando_aut', 'Aguardando autorização'], ['pedida', 'Pedida'], ['a_caminho', 'A caminho'], ['retirada', 'Disponível para retirada'],
  ['recebida', 'Recebida'], ['conferida', 'Conferida'], ['instalada', 'Instalada'], ['devolvida', 'Devolvida'], ['cancelada', 'Cancelada']];
var CHEGOU = ['recebida', 'conferida', 'instalada'];
function situPeca(p) { return p.situ || (p.chegou ? 'recebida' : p.origem === 'Oficina' ? 'recebida' : 'pedida'); }
function nomeSitu(k) { var s = PSITU.find(function (x) { return x[0] === k; }); return s ? s[1] : k; }
var pcF = '';
N.registrarPagina('pecas', 'Acompanhamento de peças', 1, function () {
  var l = []; OS.filter(naOficina).forEach(function (o) { (o.pecas || []).forEach(function (p, i) { l.push({ o: o, p: p, i: i, s: situPeca(p) }); }); });
  var ret = l.filter(function (x) { return x.s === 'retirada'; }), porForn = {};
  ret.forEach(function (x) { var k = x.p.forn || 'Fornecedor não informado'; (porForn[k] = porForn[k] || []).push(x); });
  var h = head('Acompanhamento de peças', 'Situação de cada peça das OS em aberto. Quando uma peça chega, o sistema mostra o que pode voltar a andar.');
  var cont = {}; l.forEach(function (x) { cont[x.s] = (cont[x.s] || 0) + 1; });
  h += '<div class="filters"><div class="seg"><button class="' + (pcF ? '' : 'on') + '" onclick="pcFiltro(\'\')">Todas (' + l.length + ')</button>' + PSITU.filter(function (s) { return cont[s[0]]; }).map(function (s) { return '<button class="' + (pcF === s[0] ? 'on' : '') + '" onclick="pcFiltro(\'' + s[0] + '\')">' + s[1] + ' (' + cont[s[0]] + ')</button>'; }).join('') + '</div></div>';
  if (ret.length) h += '<div class="card"><h2>Disponível para retirada <span class="b warn">' + ret.length + '</span></h2>' + Object.keys(porForn).map(function (k) { return '<h3>' + esc(k) + '</h3>' + porForn[k].map(function (x) { return '<div class="al go"><span>' + esc(x.p.nome) + ' · ' + N.rotuloOS(x.o) + '</span><button class="btn sm ok" onclick="mudarPeca(' + x.o.id + ',' + x.i + ',\'recebida\')">Retirada / recebida</button></div>'; }).join(''); }).join('') + '</div>';
  var sp = V2.pecasSemPar || [];
  if (sp.length) h += '<div class="card"><h2>Dados de peças a conferir <span class="b warn">' + sp.length + '</span></h2><p class="sm mu">Uma versão antiga do sistema salvou a OS sem estas peças. Os dados foram guardados aqui; confira na OS e depois dispense.</p>' +
    sp.map(function (x, i) { var p = x.peca || {}; return '<div class="al warn"><span><b>' + esc(p.nome || '—') + '</b> · OS ' + esc(x.os) + (p.situ ? ' · ' + esc(nomeSitu(p.situ)) : '') + (p.forn ? ' · ' + esc(p.forn) : '') + (p.prev ? ' · previsão ' + fd(dt(p.prev)) : '') + (p.obs ? ' · ' + esc(p.obs) : '') + '</span><button class="btn sm" onclick="dispensarPecaSemPar(' + i + ')">Já conferi</button></div>'; }).join('') + '</div>';
  var vis = l.filter(function (x) { return !pcF || x.s === pcF; });
  h += '<div class="card mt"><div class="tw"><table><thead><tr><th>Peça</th><th>Veículo</th><th>Origem</th><th>Fornecedor</th><th>Previsão</th><th>Situação</th><th></th></tr></thead><tbody>' +
    (vis.length ? vis.map(function (x) { var venc = x.p.prev && dt(x.p.prev) < HOJE && CHEGOU.indexOf(x.s) < 0 && ['cancelada', 'devolvida'].indexOf(x.s) < 0;
      return '<tr><td><b>' + esc(x.p.nome) + '</b>' + (x.p.qtd > 1 ? ' ×' + x.p.qtd : '') + '</td><td>' + N.rotuloOS(x.o) + '</td><td class="sm">' + esc(x.p.origem) + '</td><td class="sm">' + esc(x.p.forn || '—') + '</td><td class="nw"' + (venc ? ' style="color:var(--bad);font-weight:700"' : '') + '>' + (x.p.prev ? fd(dt(x.p.prev)) : '—') + '</td>' +
        '<td><select class="inp sm" aria-label="Situação da peça" onchange="mudarPeca(' + x.o.id + ',' + x.i + ',this.value)">' + PSITU.map(function (s) { return '<option value="' + s[0] + '"' + (s[0] === x.s ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select></td><td><button class="btn sm" onclick="dlgPecaAcomp(' + x.o.id + ',' + x.i + ')">Detalhes</button></td></tr>'; }).join('') : '<tr><td colspan="7">' + N.vazio('Nenhuma peça nesta situação.') + '</td></tr>') + '</tbody></table></div></div>';
  return h + N.nota('Peças são cadastradas na ficha da OS (ou na importação do orçamento). Custos continuam no Estoque/Financeiro, sem duplicar aqui.');
});
window.dispensarPecaSemPar = function (i) {
  var x = (V2.pecasSemPar || [])[i]; if (!x || !confirm('Dispensar os dados guardados de “' + ((x.peca || {}).nome || 'peça') + '”?')) return;
  var o = getOS(x.os); if (o) o.hist.push({ dt: new Date(), quem: quem(), txt: 'Dados guardados da peça ' + ((x.peca || {}).nome || '') + ' conferidos e dispensados' });
  V2.pecasSemPar.splice(i, 1); refresh();
};
N.soAdmin(['dispensarPecaSemPar']);
window.pcFiltro = function (k) { pcF = k; render(); };
window.mudarPeca = function (osId, i, s) {
  var o = getOS(osId), p = o.pecas[i], antes = situPeca(p); if (antes === s) return;
  p.situ = s; p.chegou = CHEGOU.indexOf(s) >= 0 || p.origem === 'Oficina'; if (p.chegou && !p.chegouEm) p.chegouEm = new Date();
  p.hist = p.hist || []; p.hist.push({ dt: new Date(), quem: quem(), txt: nomeSitu(antes) + ' → ' + nomeSitu(s) });
  o.hist.push({ dt: new Date(), quem: quem(), txt: 'Peça ' + p.nome + ': ' + nomeSitu(s) });
  var msg = 'Peça atualizada';
  if (CHEGOU.indexOf(s) >= 0 && CHEGOU.indexOf(antes) < 0) { // chegou: o que pode andar agora?
    var pend = N.pendAbertas(osId).filter(function (x) { return x.motivo === 'Aguardando peça'; });
    if (!N.pecasFaltando(o).length) {
      if (pend.length && confirm('Todas as peças desta OS chegaram. Marcar a pendência “Aguardando peça” como resolvida?')) pend.forEach(function (x) { N.resolverPendencia(x.id, 'Peças recebidas'); });
      if (et(o) === 1 && confirm('Todas as peças chegaram. Mover a OS ' + osId + ' para “Aguardando início”?')) moverEtapa(osId, 2, 'peças recebidas');
      var lib = N.atividadesDaOS(osId).filter(function (a) { var x = N.situAtividade(a); return x === 'disponivel' || x === 'fila'; });
      msg = 'Peças completas' + (lib.length ? ': pode seguir com ' + lib.map(function (a) { return N.tipoNome(a.tipo); }).join(', ') : '');
    }
  }
  refresh(); toast(msg);
};
window.dlgPecaAcomp = function (osId, i) {
  var o = getOS(osId), p = o.pecas[i];
  showDlg('Peça · ' + esc(p.nome), '<div class="fg">' + fld('Fornecedor', '<input id="pc_fo" value="' + esc(p.forn || '') + '">') + fld('Previsão de chegada', '<input type="date" id="pc_pr" value="' + (p.prev ? isoD(dt(p.prev)) : '') + '">') +
    fld('Responsável pelo acompanhamento', '<input id="pc_re" value="' + esc(p.resp || '') + '">') + fld('Observação', '<input id="pc_ob" value="' + esc(p.obs || '') + '">', 1) + '</div>' +
    '<h3>Histórico</h3>' + ((p.hist || []).length ? p.hist.slice().reverse().map(function (x) { return '<div class="sm">' + fdhc(dt(x.dt)) + ' · ' + esc(x.txt) + ' · ' + esc(x.quem) + '</div>'; }).join('') : '<p class="sm mu">Sem histórico.</p>'),
    '<button class="btn p" onclick="salvarPecaAcomp(' + osId + ',' + i + ')">Salvar</button>');
};
window.salvarPecaAcomp = function (osId, i) { var p = getOS(osId).pecas[i]; p.forn = val('pc_fo'); p.prev = parseD(val('pc_pr')); p.resp = val('pc_re'); p.obs = val('pc_ob'); closeDlg(); refresh(); toast('Salvo'); };
N.soAdmin(['mudarPeca', 'dlgPecaAcomp', 'salvarPecaAcomp']);

/* ======================= INDICADORES ======================= */
var indP = 'mes', AMOSTRA = 5;
function periodoInd() { var f = d(1), i; if (indP === 'semana') { i = new Date(HOJE); i.setDate(i.getDate() - ((i.getDay() + 6) % 7)); } else if (indP === '30') i = d(-29); else if (indP === '90') i = d(-89); else i = new Date(HOJE.getFullYear(), HOJE.getMonth(), 1); return { ini: i, fim: f }; }
function media(a) { return a.length ? a.reduce(function (t, x) { return t + x; }, 0) / a.length : null; }
function ind(nome, valor, n, formula, origem, lista, fmt) {
  var pouco = n < AMOSTRA;
  return '<div class="ind"><span class="il">' + nome + '</span><span class="iv">' + (valor == null ? '—' : valor) + '</span>' +
    (pouco ? '<span class="poucos">' + (n ? 'Amostra pequena: ' + plural(n, 'registro', 'registros') : 'Dados insuficientes') + '</span>' : '<span class="sm mu">' + plural(n, 'registro', 'registros') + '</span>') +
    '<details><summary>Como é calculado</summary><p>' + formula + '</p><p><b>Origem:</b> ' + origem + '</p>' + (lista && lista.length ? '<p><b>Registros:</b> ' + lista.slice(0, 30).map(function (o) { return '<a href="#" onclick="openOS(' + o.id + ');return false">OS ' + o.id + '</a>'; }).join(', ') + (lista.length > 30 ? '…' : '') + '</p>' : '') + '</details></div>';
}
N.registrarPagina('indicadores', 'Indicadores', 1, function () {
  var P = periodoInd(), ini = P.ini, fim = P.fim;
  var h = head('Indicadores', 'Cada número mostra a origem, a fórmula e quantos registros entraram. Com poucos dados, o sistema avisa em vez de inventar.',
    '<div class="seg">' + [['semana', 'Semana'], ['mes', 'Mês'], ['30', '30 dias'], ['90', '90 dias']].map(function (x) { return '<button class="' + (indP === x[0] ? 'on' : '') + '" onclick="indPer(\'' + x[0] + '\')">' + x[1] + '</button>'; }).join('') + '</div>');
  h += '<p class="sm mu">Período: ' + fd(ini) + ' a ' + fd(d(0)) + '. Veículos com entrada desconhecida ficam fora dos tempos de permanência.</p>';
  // produção
  var entregues = OS.filter(function (o) { return et(o) === 10 && noPeriodo(o.entregue, ini, fim) && !recusada(o); });
  var comEnt = entregues.filter(function (o) { return o.entrada; }), perm = comEnt.map(function (o) { return diff(o.entregue, o.entrada); });
  var comPrev = entregues.filter(function (o) { return o.previsao; }), noPrazo = comPrev.filter(function (o) { return dia0(o.entregue) <= dia0(o.previsao); });
  var entradas = OS.filter(function (o) { return o.entrada && noPeriodo(o.entrada, ini, fim); });
  var recus = OS.filter(function (o) { return recusada(o) && noPeriodo(o.comercial.dt, ini, fim); });
  h += '<h2 class="sec">Produção</h2><div class="ind-grid">' +
    ind('Veículos entregues', entregues.length, entregues.length, 'OS com etapa “Entregue” e data de entrega no período. Orçamentos recusados não contam.', 'Ficha da OS (data de entrega)', entregues) +
    ind('Entradas no período', entradas.length, entradas.length, 'OS com data real de entrada no período. Cadastros do levantamento (entrada desconhecida) não contam.', 'Ficha da OS (entrada física)', entradas) +
    ind('Permanência média', perm.length ? media(perm).toFixed(1).replace('.', ',') + ' dias' : null, perm.length, 'Média de (entrega − entrada) dos entregues no período com entrada conhecida.', 'Ficha da OS', comEnt) +
    ind('Entregues no prazo', comPrev.length ? Math.round(noPrazo.length / comPrev.length * 100) + '%' : null, comPrev.length, 'Entregues até a data prevista ÷ entregues que tinham previsão.', 'Ficha da OS (previsão e entrega)', comPrev) +
    ind('Orçamentos recusados', recus.length, recus.length, 'OS marcadas como “Orçamento recusado” no período. Ficam fora das entregas.', 'Ficha da OS (situação comercial)', recus) +
    ind('Na oficina agora', OS.filter(naOficina).length, OS.filter(naOficina).length, 'Carros fisicamente presentes (não entregues e não recusados que já saíram).', 'Lista de veículos', OS.filter(naOficina)) + '</div>';
  // tempo por etapa (log real)
  var porEtapa = {}; OS.forEach(function (o) { (o.log || []).forEach(function (l) { if (l.ini && l.fim && noPeriodo(l.fim, ini, fim)) (porEtapa[l.e] = porEtapa[l.e] || []).push((dt(l.fim) - dt(l.ini)) / 864e5); }); });
  var ks = Object.keys(porEtapa);
  h += '<div class="card mt"><h2>Tempo médio por etapa</h2>' + (ks.length ? '<table class="mini"><thead><tr><th>Etapa</th><th class="n">Média (dias)</th><th class="n">Registros</th></tr></thead><tbody>' + ORDEM.filter(function (e) { return porEtapa[e]; }).map(function (e) { var l = porEtapa[e]; return '<tr><td>' + ETAPAS[e] + '</td><td class="n">' + media(l).toFixed(1).replace('.', ',') + '</td><td class="n">' + l.length + (l.length < AMOSTRA ? ' <span class="poucos sm">amostra pequena</span>' : '') + '</td></tr>'; }).join('') + '</tbody></table>' : N.vazio('Dados insuficientes: o tempo por etapa passa a ser medido a partir das movimentações feitas na versão 2.0.')) +
    '<p class="sm mu">Origem: registro de entrada e saída de cada etapa (histórico da OS). Tempo de calendário, não horas trabalhadas.</p></div>';
  if (!N.moduloAtivo('indicadores')) return h + N.nota('Indicadores básicos de entradas e entregas. Equipe, qualidade, seguradoras, cabine e financeiro: ligue “Indicadores completos” em Configurações → Módulos.');
  // equipe (sem ranking público; só dados agregados por pessoa no escritório)
  var linhas = N.funcAtivos().filter(function (f) { return f.tipo !== 'parceiro'; }).map(function (f) {
    var feitas = V2.ativ.filter(function (a) { return a.resp === f.id && N.situExec(a) === 'concluida' && noPeriodo(a.fim, ini, fim); });
    var reg = 0, teo = 0, disp = 0; for (var x = new Date(ini); x < fim && x <= HOJE; x.setDate(x.getDate() + 1)) { reg += N.horasRegistradas(f.id, x); teo += N.horasTeoricas(f, x); disp += N.horasDisponiveis(f, x); }
    var rt = V2.retrab.filter(function (r) { return noPeriodo(r.dt, ini, fim) && feitas.some(function (a) { return a.os === r.os && a.tipo === r.servico; }); });
    return '<tr><td>' + esc(f.nome) + '</td><td class="n">' + feitas.length + '</td><td class="n">' + N.h1(disp) + ' / ' + N.h1(teo) + '</td><td class="n">' + (reg ? N.h1(reg) : '—') + '</td><td class="n">' + (reg && disp ? Math.round(reg / disp * 100) + '%' : '—') + '</td><td class="n">' + rt.length + '</td></tr>';
  });
  h += '<h2 class="sec">Equipe</h2><div class="card"><div class="tw"><table><thead><tr><th>Profissional</th><th class="n">Atividades concluídas</th><th class="n">Horas disponíveis / teóricas</th><th class="n">Horas registradas</th><th class="n">Registrado ÷ disponível</th><th class="n">Retrabalhos ligados</th></tr></thead><tbody>' + linhas.join('') + '</tbody></table></div>' +
    '<p class="sm mu">Visível só para o escritório; não é ranking. “Registrado” vem do fechamento do dia: sem registro, não há percentual (nada é estimado). Retrabalho ligado ≠ culpa: indica onde olhar o processo.</p></div>';
  // qualidade e seguradoras
  var conf = V2.qual.filter(function (q) { return noPeriodo(q.dt, ini, fim); }), ap = conf.filter(function (q) { return q.res === 'aprovado'; });
  var rts = V2.retrab.filter(function (r) { return noPeriodo(r.dt, ini, fim); }), causas = {}; rts.forEach(function (r) { var c = r.causa || 'A analisar'; causas[c] = (causas[c] || 0) + 1; });
  var seg = OS.filter(function (o) { return o.seg && o.seg.envio && o.seg.autorizacao && noPeriodo(o.seg.autorizacao, ini, fim); }), tAut = seg.map(function (o) { return N.diasUteis(dt(o.seg.envio), dt(o.seg.autorizacao)); });
  var rec = OS.filter(function (o) { return o.seg && o.seg.faturamento && o.seg.recebimento && noPeriodo(o.seg.recebimento, ini, fim); }), tRec = rec.map(function (o) { return diff(dt(o.seg.recebimento), dt(o.seg.faturamento)); });
  var cabs = (V2.cabine || []).filter(function (r) { return r.tipo === 'pintura' && duracaoReal(r) != null && noPeriodo(r.realFim, ini, fim); });
  h += '<h2 class="sec">Qualidade, seguradoras e cabine</h2><div class="ind-grid">' +
    ind('Aprovação de primeira', conf.length ? Math.round(ap.length / conf.length * 100) + '%' : null, conf.length, 'Conferências aprovadas ÷ conferências feitas no período.', 'Qualidade → conferências') +
    ind('Retrabalhos', rts.length, rts.length, 'Retrabalhos registrados no período. Causas: ' + (Object.keys(causas).map(function (k) { return esc(k) + ' (' + causas[k] + ')'; }).join(', ') || 'nenhuma'), 'Qualidade → retrabalhos', rts.map(function (r) { return getOS(r.os); }).filter(Boolean)) +
    ind('Seguradora: envio → autorização', tAut.length ? media(tAut).toFixed(1).replace('.', ',') + ' dias úteis' : null, tAut.length, 'Média de dias úteis entre o envio do orçamento e a autorização (atraso externo).', 'Seguradoras', seg) +
    ind('Seguradora: faturamento → recebimento', tRec.length ? media(tRec).toFixed(0) + ' dias' : null, tRec.length, 'Média de dias corridos entre faturar e receber.', 'Seguradoras', rec) +
    ind('Cabine: real ÷ previsto', cabs.length ? Math.round(media(cabs.map(function (r) { return duracaoReal(r) / ((dt(r.fim) - dt(r.ini)) / 36e5); })) * 100) + '%' : null, cabs.length, 'Duração real ÷ duração reservada das pinturas com início e fim reais registrados.', 'Cabine de pintura', cabs.map(function (r) { return getOS(r.os); }).filter(Boolean)) + '</div>';
  // financeiro (só escritório)
  var F = N.fin, fat = OS.filter(function (o) { var d = F.dataFat(o); return d && noPeriodo(d, ini, fim) && F.receita(o) != null; }), semCusto = entregues.filter(function (o) { return !F.completo(o); });
  var rtc = 0; Object.keys(V2R.retrab || {}).forEach(function (k) { var r = V2.retrab.find(function (x) { return String(x.id) === k; }); if (r && noPeriodo(r.dt, ini, fim) && !V2R.retrab[k].jaNaOS) rtc += +V2R.retrab[k].valor || 0; });
  h += '<h2 class="sec">Financeiro</h2><div class="ind-grid">' +
    ind('Faturado', brl(sum(fat, F.receita)), fat.length, 'Receita da oficina nas OS faturadas no período (por padrão, na entrega), sem as peças fornecidas pela seguradora.', 'Ficha da OS (valores)', fat) +
    ind('Lucro dos entregues', semCusto.length ? null : brl(sum(entregues.filter(function (o) { return F.receita(o) != null; }), F.lucro)), semCusto.length ? 0 : fat.length, semCusto.length ? '<b>Não calculado:</b> ' + plural(semCusto.length, 'OS entregue está', 'OS entregues estão') + ' com valores faltando. Complete em Financeiro → Pendências.' : 'Receita − (peças compradas + outros custos diretos) das OS entregues. Cada custo é contado uma vez.', 'Ficha da OS (custos)', semCusto.length ? semCusto : fat) +
    ind('Custo de retrabalho', rtc ? brl(rtc) : brl(0), rts.length, 'Material informado nos retrabalhos do período, exceto os marcados como “já lançado na OS ou no financeiro”.', 'Qualidade → retrabalhos (escritório)') + '</div>';
  return h;
});
function dia0(x) { return x ? isoD(dt(x)) : ''; }
window.indPer = function (p) { indP = p; render(); };

/* ======================= ENCERRAMENTO DO DIA (relatório) ======================= */
var encDia = null;
function dadosEnc(dia) {
  var ini = new Date(dia); ini.setHours(0, 0, 0, 0); var fim = new Date(ini); fim.setDate(fim.getDate() + 1);
  var ent = OS.filter(function (o) { return o.entrada && noPeriodo(o.entrada, ini, fim); }), sai = OS.filter(function (o) { return et(o) === 10 && noPeriodo(o.entregue, ini, fim); });
  var feitas = V2.ativ.filter(function (a) { return N.situExec(a) === 'concluida' && noPeriodo(a.fim, ini, fim); });
  var pAb = V2.pend.filter(function (p) { return noPeriodo(p.aberta, ini, fim); }), pRe = V2.pend.filter(function (p) { return noPeriodo(p.resolvida, ini, fim); });
  var rts = V2.retrab.filter(function (r) { return noPeriodo(r.dt, ini, fim); }), pl = (V2.plano || {})[isoD(ini)];
  var amanha = N.proximoDiaUtil(ini), entAm = OS.filter(function (o) { return emProducao(o) && o.previsao && isoD(o.previsao) === isoD(amanha); });
  var receb = FIN.filter(function (f) { return f.t === 'r' && noPeriodo(f.pag, ini, fim); }), pagos = FIN.filter(function (f) { return f.t === 'p' && noPeriodo(f.pag, ini, fim); });
  return { ini: ini, ent: ent, sai: sai, feitas: feitas, pAb: pAb, pRe: pRe, rts: rts, pl: pl, amanha: amanha, entAm: entAm, atr: OS.filter(atrasado), res: N.pendAbertas(), receb: receb, pagos: pagos };
}
function textoEnc(D, fin) {
  var L = [EMPRESA.nome + ' — Encerramento de ' + fd(D.ini), '',
    'Entradas: ' + D.ent.length + (D.ent.length ? ' (' + D.ent.map(function (o) { return 'OS ' + o.id + ' ' + o.veiculo; }).join('; ') + ')' : ''),
    'Entregas: ' + D.sai.length + (D.sai.length ? ' (' + D.sai.map(function (o) { return 'OS ' + o.id + ' ' + o.veiculo; }).join('; ') + ')' : ''),
    'Atividades concluídas: ' + D.feitas.length, 'Pendências abertas no dia: ' + D.pAb.length + ' · resolvidas: ' + D.pRe.length, 'Retrabalhos registrados: ' + D.rts.length,
    'Aguardando resolução agora: ' + D.res.length, 'Atrasados agora: ' + D.atr.length + (D.atr.length ? ' (' + D.atr.map(function (o) { return 'OS ' + o.id; }).join(', ') + ')' : ''),
    'Entregas previstas para ' + fd(D.amanha) + ': ' + D.entAm.length + (D.entAm.length ? ' (' + D.entAm.map(function (o) { return 'OS ' + o.id + ' ' + o.veiculo; }).join('; ') + ')' : '')];
  if (D.pl && D.pl.fech) { var r = {}; Object.keys(D.pl.fech).forEach(function (k) { var x = D.pl.fech[k].res; r[x] = (r[x] || 0) + 1; }); L.push('Fechamento do planejamento: ' + (Object.keys(r).map(function (k) { return k + ' ' + r[k]; }).join(', ') || 'não registrado')); }
  if (fin) L.push('', 'Recebido no dia: ' + brl(D.receb.reduce(function (t, f) { return t + f.valor; }, 0)) + ' (' + D.receb.length + ')', 'Pago no dia: ' + brl(D.pagos.reduce(function (t, f) { return t + f.valor; }, 0)) + ' (' + D.pagos.length + ')');
  return L.join('\n');
}
N.registrarPagina('encerramento', 'Encerramento do dia', 1, function () {
  var D = dadosEnc(encDia || new Date(HOJE)), fin = isAdm();
  var h = head('Encerramento do dia', 'Resumo do dia para conferência. Imprima, salve em PDF ou copie o texto. Nada é enviado automaticamente.',
    '<input type="date" class="inp sm" value="' + isoD(D.ini) + '" onchange="encIr(this.value)" aria-label="Dia"><button class="btn" onclick="copiarEnc()">Copiar texto</button><button class="btn p" onclick="imprimirEnc()">Imprimir / PDF</button>');
  h += '<div class="kpis">' + kpi('Entradas', D.ent.length, '', '') + kpi('Entregas', D.sai.length, '', 'ok') + kpi('Atividades concluídas', D.feitas.length, '', 'pri') + kpi('Pendências abertas / resolvidas', D.pAb.length + ' / ' + D.pRe.length, '', D.pAb.length > D.pRe.length ? 'warn' : '') + kpi('Retrabalhos', D.rts.length, '', D.rts.length ? 'bad' : 'ok') + '</div>';
  h += '<div class="card"><pre id="encTxt" style="white-space:pre-wrap;font:14px/1.55 Barlow,system-ui,sans-serif;margin:0">' + esc(textoEnc(D, fin)) + '</pre></div>';
  if (!D.pl || !D.pl.encerrado) h += N.nota('O fechamento do planejamento deste dia ainda não foi feito. <a href="#" onclick="nav(\'plano\');return false">Abrir o planejamento</a>.');
  return h;
});
window.encIr = function (v) { encDia = parseD(v); render(); };
window.copiarEnc = function () { var t = $('encTxt').textContent; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Texto copiado'); }, function () { var r = document.createRange(); r.selectNode($('encTxt')); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Selecionado: use Ctrl+C', 1); }); };
window.imprimirEnc = function () {
  var D = dadosEnc(encDia || new Date(HOJE)), el = $('impEnc') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'impEnc' }));
  el.innerHTML = '<h1>' + esc(EMPRESA.nome) + ' — Encerramento do dia</h1><p>' + fd(D.ini) + ' · gerado em ' + fdhc(new Date()) + ' por ' + esc(quem()) + '</p><pre style="white-space:pre-wrap;font:inherit">' + esc(textoEnc(D, isAdm())) + '</pre><p style="color:#777;font-size:10px">Desenvolvido por Gustavo Ferreira</p>';
  document.body.classList.add('imp-enc'); window.print(); setTimeout(function () { document.body.classList.remove('imp-enc'); }, 500);
};

/* ======================= CONFIGURAÇÕES ======================= */
N.registrarPagina('config', 'Configurações', 1, function () {
  var c = N.cfg(), p = Object.assign({ risco: 30, prazo: 20, espera: 15, proximidade: 15, liberacao: 10, admin: 10 }, c.pesos || {}), wip = c.wip || {};
  var h = head('Configurações', 'Regras da operação. Mudanças valem para todos e ficam no histórico.');
  h += '<div class="grid g2"><div class="card"><h2>Implantação e calendário</h2><div class="fg">' + fld('Data de implantação', '<input type="date" id="cf_impl" value="' + isoD(N.implantacao()) + '">') +
    fld('Jornada padrão', '<input id="cf_jor" value="' + esc(N.jornadaPadrao().periodos.map(function (x) { return x[0] + '-' + x[1]; }).join(', ')) + '">') +
    fld('Intervalo', '<input id="cf_int" value="' + esc(N.jornadaPadrao().intervalo ? N.jornadaPadrao().intervalo.ini + ' ' + N.jornadaPadrao().intervalo.min + 'min' : '') + '">') + '</div>' +
    '<h3>Feriados</h3><div>' + ((c.feriados || []).length ? c.feriados.slice().sort(function (a, b) { return a.data < b.data ? -1 : 1; }).map(function (f) { return '<div class="row sm" style="gap:8px">' + fd(parseD(f.data)) + ' · ' + esc(f.nome) + ' <a href="#" onclick="remFeriado(\'' + f.data + '\');return false">remover</a></div>'; }).join('') : '<p class="sm mu">Nenhum feriado cadastrado.</p>') + '</div>' +
    '<div class="row mt" style="gap:6px"><input type="date" class="inp sm" id="cf_fd"><input class="inp sm" id="cf_fn" placeholder="Nome"><button class="btn sm" onclick="addFeriado()">Adicionar</button></div>' +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn p" onclick="salvarCfgCal()">Salvar calendário</button></div></div>';
  h += '<div class="card"><h2>Pesos da prioridade (planejamento)</h2><p class="sm mu">Somam 100. Usados pelo “Sugerir planejamento”.</p><div class="fg">' +
    [['risco', 'Risco de atraso'], ['prazo', 'Prazo confirmado'], ['espera', 'Tempo parado'], ['proximidade', 'Perto de terminar'], ['liberacao', 'Libera outros serviços'], ['admin', 'Prioridade da administração']].map(function (x) { return fld(x[1], '<input type="number" min="0" max="100" id="pw_' + x[0] + '" value="' + p[x[0]] + '">'); }).join('') + '</div>' +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn p" onclick="salvarPesos()">Salvar pesos</button></div>' +
    '<h3>Limite sugerido por coluna do quadro</h3><p class="sm mu">Opcional. Deixe vazio para não limitar.</p><div class="fg">' + ORDEM.filter(function (e) { return [3, 4, 5, 6, 7, 8, 11, 12].indexOf(e) >= 0; }).map(function (e) { return fld(ETAPAS[e], '<input type="number" min="0" id="wp_' + e + '" value="' + (wip[e] || '') + '">'); }).join('') + '</div>' +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn p" onclick="salvarWip()">Salvar limites</button></div></div></div>';
  h += '<div class="card mt"><h2>Módulos</h2><p class="sm mu">Sempre ligados: levantamento inicial, entrada desconhecida, Central de Produção, Quadro, Aguardando resolução e indicadores básicos. Os demais podem ser ligados aos poucos; desligar só esconde a tela, nada é apagado.</p><div class="chks" style="margin-left:0">' +
    N.MODULOS.map(function (m) { return '<label class="chk"><input type="checkbox" class="cf_mod" value="' + m[0] + '"' + (N.moduloAtivo(m[0]) ? ' checked' : '') + '> ' + esc(m[1]) + '</label>'; }).join('') + '</div>' +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn p" onclick="salvarModulos()">Salvar módulos</button></div></div>';
  h += '<div class="card mt"><h2>Listas de conferência</h2><p class="sm mu">Um item por linha.</p><div class="fg">' + Object.keys(CHECK_PADRAO).map(function (t) { return fld(N.tipoNome(t), '<textarea id="ck_' + t + '" rows="3">' + esc(checklist(t).join('\n')) + '</textarea>'); }).join('') + '</div>' +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn p" onclick="salvarChecklists()">Salvar listas</button></div></div>';
  return h;
});
window.salvarCfgCal = function () {
  var c = N.cfg(), per = val('cf_jor').split(',').map(function (s) { var m = s.trim().match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/); return m ? [m[1].padStart(5, '0'), m[2].padStart(5, '0')] : null; }), im = val('cf_int').match(/^(\d{1,2}:\d{2})\s+(\d+)\s*min$/);
  if (!val('cf_impl')) return toast('Informe a data de implantação', 1); if (per.some(function (x) { return !x; })) return toast('Jornada: use 07:30-11:30, 13:00-18:00', 1); if (val('cf_int') && !im) return toast('Intervalo: use 15:00 30min', 1);
  c.implantacao = val('cf_impl'); c.jornada = { periodos: per, intervalo: im ? { ini: im[1].padStart(5, '0'), min: +im[2] } : null, dias: [1, 2, 3, 4, 5] };
  logA('⚙️', 'Calendário e implantação atualizados'); refresh(); toast('Salvo');
};
window.addFeriado = function () { var c = N.cfg(); if (!val('cf_fd')) return toast('Informe a data', 1); c.feriados = (c.feriados || []).filter(function (f) { return f.data !== val('cf_fd'); }).concat([{ data: val('cf_fd'), nome: val('cf_fn') || 'Feriado' }]); refresh(); render(); };
window.remFeriado = function (k) { var c = N.cfg(); c.feriados = (c.feriados || []).filter(function (f) { return f.data !== k; }); refresh(); render(); };
window.salvarPesos = function () { var p = {}, t = 0; ['risco', 'prazo', 'espera', 'proximidade', 'liberacao', 'admin'].forEach(function (k) { p[k] = Math.max(0, +val('pw_' + k) || 0); t += p[k]; }); if (t !== 100) return toast('Os pesos somam ' + t + '; precisam somar 100', 1); N.cfg().pesos = p; logA('⚙️', 'Pesos do planejamento alterados'); refresh(); toast('Pesos salvos'); };
window.salvarWip = function () { var w = {}; [3, 4, 5, 6, 7, 8, 11, 12].forEach(function (e) { var v = +val('wp_' + e); if (v > 0) w[e] = v; }); N.cfg().wip = w; refresh(); toast('Limites salvos'); };
window.salvarChecklists = function () { var c = N.cfg(); c.checklists = {}; Object.keys(CHECK_PADRAO).forEach(function (t) { var l = val('ck_' + t).split('\n').map(function (s) { return s.trim(); }).filter(Boolean); if (l.length && JSON.stringify(l) !== JSON.stringify(CHECK_PADRAO[t])) c.checklists[t] = l; }); refresh(); toast('Listas salvas'); };
window.salvarModulos = function () { var m = {}; N.MODULOS.forEach(function (x) { m[x[0]] = false; }); document.querySelectorAll('.cf_mod:checked').forEach(function (x) { m[x.value] = true; }); N.cfg().modulos = m;
  logA('⚙️', 'Módulos ativos: ' + (N.MODULOS.filter(function (x) { return m[x[0]]; }).map(function (x) { return x[1]; }).join(', ') || 'só os básicos')); refresh(); render(); toast('Módulos salvos'); };
N.soAdmin(['salvarModulos', 'salvarCfgCal', 'addFeriado', 'remFeriado', 'salvarPesos', 'salvarWip', 'salvarChecklists']);
})();
