/* Impacto e Cia 2.0 — produção
   Levantamento inicial da oficina, atividades e pendências na ficha da OS, Aguardando resolução,
   Central de Produção e Quadro Kanban (mesma fonte de dados da tabela de veículos). */
(function () {
'use strict';
var N = window.V2N, icone = N.icone, chip = N.chip;

/* ================= filtros compartilhados (Central → lista de veículos) ================= */
function risco(o) { // risco de atraso: só com previsão real cadastrada
  if (!emProducao(o) || !o.previsao || atrasado(o) || et(o) === 9) return null;
  var uteis = N.diasUteis(HOJE, new Date(o.previsao.getTime() + 864e5)), resto = 0, semEst = 0;
  N.atividadesDaOS(o.id).forEach(function (a) { if (N.situExec(a) !== 'concluida') { if (a.estH) resto += +a.estH; else semEst++; } });
  var s = N.situOS(o);
  if (s.k === 'resolucao' && uteis <= 3) return { nivel: 2, motivo: 'Aguardando resolução e entrega em ' + plural(uteis, 'dia útil', 'dias úteis') };
  if (resto && resto > uteis * 8.5) return { nivel: 2, motivo: 'Faltam ' + N.h1(resto) + ' estimadas para ' + plural(uteis, 'dia útil', 'dias úteis') };
  if (uteis <= 1 && progresso(o) < 80) return { nivel: 1, motivo: 'Entrega ' + (uteis ? 'amanhã' : 'hoje') + ' com ' + progresso(o) + '% feito' };
  return null;
}
function entregaEm(o, n) { return emProducao(o) && o.previsao && dia0(o.previsao) === dia0(d(n)); }
function dia0(x) { return x ? isoD(new Date(x)) : ''; }
function retrabPend(o) { return (V2.retrab || []).some(function (r) { return r.os === o.id && r.situ !== 'concluido'; }); }
var FILTROS = window.FILTROS = {
  oficina: { nome: 'Veículos na oficina', fn: naOficina },
  disponiveis: { nome: 'Disponíveis para produção', fn: function (o) { var s = N.situOS(o).k; return emProducao(o) && (s === 'disponivel' || s === 'fila'); } },
  execucao: { nome: 'Em execução', fn: function (o) { return emProducao(o) && N.situOS(o).k === 'execucao'; } },
  resolucao: { nome: 'Aguardando resolução (total ou parcial)', fn: function (o) { var s = N.situOS(o); return emProducao(o) && (s.k === 'resolucao' || s.parcial); } },
  autorizacao: { nome: 'Aguardando autorização', fn: function (o) { return emProducao(o) && !N.autorizada(o); } },
  pecas: { nome: 'Aguardando peças', fn: function (o) { return emProducao(o) && (et(o) === 1 || N.pecasFaltando(o).length > 0); } },
  espera: { nome: 'Em espera técnica', fn: function (o) { return emProducao(o) && N.situOS(o).k === 'espera'; } },
  atrasados: { nome: 'Atrasados', fn: atrasado },
  risco: { nome: 'Com risco de atraso', fn: function (o) { return !!risco(o); } },
  prontos: { nome: 'Prontos para entrega', fn: function (o) { return et(o) === 9; } },
  hoje: { nome: 'Entregas previstas para hoje', fn: function (o) { return entregaEm(o, 0); } },
  amanha: { nome: 'Entregas previstas para amanhã', fn: function (o) { return entregaEm(o, 1); } },
  retrabalho: { nome: 'Com retrabalho pendente', fn: retrabPend },
  pre: { nome: 'Entrada desconhecida (anteriores à implantação)', fn: function (o) { return !o.entrada; } },
  incompletos: { nome: 'Cadastro incompleto', fn: function (o) { return faltando(o).length > 0; } },
  recusados: { nome: 'Orçamento recusado', fn: recusada },
  semplano: { nome: 'Aguardando avaliação operacional (sem atividades cadastradas)', fn: function (o) { return emProducao(o) && !N.atividadesDaOS(o.id).length; } }
};
window.filtroCentral = function (k) { osF = 'f:' + k; nav('os'); };
window.riscoAtraso = risco;

/* ================= Levantamento inicial da oficina ================= */
function faltando(o) {
  var f = []; if (!o.cliente || o.cliente === 'A identificar') f.push('cliente'); if (!o.cor || o.cor === '—') f.push('cor');
  if (!o.previsao) f.push('previsão'); if (o.origem !== 'Particular' && !o.sinistro) f.push('sinistro'); if (!(o.sol || []).length) f.push('serviços');
  return f;
}
window.faltandoOS = faltando;
function normPlaca(p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
var levQ = '', levSo = '';
N.registrarPagina('levantamento', 'Levantamento inicial', 1, function () {
  var pre = OS.filter(function (o) { return o.preImpl; }), inc = pre.filter(function (o) { return faltando(o).length; });
  var h = head('Levantamento inicial da oficina', 'Cadastro rápido dos veículos que já estão na oficina. Só placa, modelo e etapa são obrigatórios; o resto pode ser completado depois.',
    '<button class="btn" onclick="filtroCentral(\'pre\')">Ver na lista de veículos</button>');
  h += '<div class="grid g12"><div class="card"><h2>Novo veículo do levantamento</h2>' + formLev() + '</div>';
  h += '<div class="card"><h2>Já cadastrados <span class="b">' + pre.length + '</span></h2><div class="row" style="gap:8px;margin-bottom:10px">' +
    '<span class="b ' + (inc.length ? 'warn' : 'ok') + '">' + plural(inc.length, 'cadastro incompleto', 'cadastros incompletos') + '</span>' +
    '<label class="sm"><input type="checkbox" ' + (levSo ? 'checked ' : '') + 'onchange="levSo=this.checked?1:\'\';render()"> só incompletos</label></div>' +
    '<input class="inp" placeholder="Localizar por placa ou modelo" value="' + esc(levQ) + '" oninput="levQ=this.value;$(\'levLista\').innerHTML=listaLev()">' +
    '<div id="levLista" class="mt">' + listaLev() + '</div></div></div>';
  h += N.nota('Data de implantação: <b>' + fd(N.implantacao()) + '</b> (muda em Configurações). Veículos anteriores ficam com <b>entrada desconhecida</b>: não entram no tempo de permanência nem nas entradas do mês, e os dias são contados a partir do cadastro (acompanhamento).');
  return h;
});
window.levSo = levSo;
Object.defineProperty(window, 'levSo', { get: function () { return levSo; }, set: function (v) { levSo = v; } });
Object.defineProperty(window, 'levQ', { get: function () { return levQ; }, set: function (v) { levQ = v; } });
function listaLev() {
  var q = normPlaca(levQ), l = OS.filter(function (o) { return o.preImpl && (!levSo || faltando(o).length) && (!q || normPlaca(o.placa + o.veiculo).indexOf(q) >= 0); });
  if (!l.length) return N.vazio(levQ || levSo ? 'Nada encontrado.' : 'Nenhum veículo cadastrado no levantamento ainda.');
  return '<div class="lista-lev">' + l.slice().reverse().map(function (o) {
    var f = faltando(o);
    return '<div class="lev-it" role="button" tabindex="0" onclick="openOS(' + o.id + ')"><b>' + esc(o.placa) + '</b> <span>' + esc(o.veiculo) + '</span> ' + etB(o) +
      (f.length ? '<div class="sm" style="color:var(--warn)">Falta: ' + f.join(', ') + '</div>' : '<div class="sm" style="color:var(--ok)">Completo</div>') + '</div>';
  }).join('') + '</div>';
}
window.listaLev = listaLev;
function formLev() {
  return '<div class="fg">' +
    fld('Placa *', '<input id="lv_pla" autocapitalize="characters" style="text-transform:uppercase" oninput="checarDuplicada()">') +
    fld('Modelo *', '<input id="lv_vei" placeholder="Ex.: Fiat Argo 2022">') +
    fld('Etapa atual *', '<select id="lv_et">' + ORDEM.filter(function (e) { return e !== 10; }).map(function (e) { return '<option value="' + e + '">' + ETAPAS[e] + '</option>'; }).join('') + '</select>') +
    '<label class="f full chk"><input type="checkbox" id="lv_pre" checked onchange="$(\'lv_entw\').hidden=this.checked"> Veículo anterior à implantação (data de entrada desconhecida)</label>' +
    '<label class="f" id="lv_entw" hidden>Data real de entrada<input type="date" id="lv_ent"></label>' +
    '</div><div id="lv_dup"></div><details class="mt"><summary class="sm" style="cursor:pointer;font-weight:600">Informações complementares (opcional)</summary><div class="fg mt">' +
    fld('Cor', '<input id="lv_cor">') + fld('Cliente', '<input id="lv_cli" list="dlCliLev"><datalist id="dlCliLev">' + CLIENTES.map(function (c) { return '<option value="' + esc(c.nome) + '">'; }).join('') + '</datalist>') +
    fld('Particular ou seguradora', '<select id="lv_ori">' + opts(ORIGENS) + '</select>') + fld('Nº do sinistro', '<input id="lv_sin">') +
    fld('Autorização', '<select id="lv_aut"><option value="">Não informada</option><option value="pendente">Aguardando autorização</option><option value="autorizado">Autorizado</option><option value="parcial">Autorizado em parte</option></select>') +
    fld('Responsável', '<select id="lv_resp"><option value="">—</option>' + N.funcAtivos().map(function (f) { return '<option value="' + f.id + '">' + esc(f.nome) + '</option>'; }).join('') + '</select>') +
    fld('Previsão de entrega', '<input type="date" id="lv_prev">') +
    fld('Motivo de impedimento', '<select id="lv_imp"><option value="">Nenhum</option>' + opts(N.MOTIVOS) + '</select>') +
    fld('Serviços pendentes (um por linha)', '<textarea id="lv_sol" placeholder="Ex.: Pintura do para-choque"></textarea>', 1) +
    fld('Peças pendentes (uma por linha)', '<textarea id="lv_pec" placeholder="Ex.: Farol direito"></textarea>', 1) +
    fld('Observações', '<textarea id="lv_obs"></textarea>', 1) +
    '</div><p class="sm mu">Fotos: depois de salvar, use a ficha da OS ou as tarefas do pátio (fotos das tarefas ficam guardadas no servidor).</p></details>' +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="salvarLev(false)">Salvar</button><button class="btn p" onclick="salvarLev(true)">Salvar e cadastrar próximo</button></div>';
}
window.checarDuplicada = function () {
  var p = normPlaca(val('lv_pla')), el = $('lv_dup'); if (!el) return;
  var l = p.length >= 3 ? OS.filter(function (o) { return normPlaca(o.placa).indexOf(p) >= 0 && et(o) !== 10; }) : [];
  el.innerHTML = l.length ? '<div class="al warn">Possível duplicidade: ' + l.slice(0, 3).map(function (o) { return '<a href="#" onclick="openOS(' + o.id + ');return false">OS ' + o.id + ' · ' + esc(o.placa) + ' · ' + esc(o.veiculo) + '</a>'; }).join(', ') + '</div>' : '';
};
window.salvarLev = function (proximo) {
  if (!need(['lv_pla', 'lv_vei'])) return;
  var placa = val('lv_pla').toUpperCase(), pre = $('lv_pre').checked, ent = pre ? null : parseD(val('lv_ent'));
  if (!pre && !ent) return toast('Informe a data real de entrada ou marque "anterior à implantação"', 1);
  if (ent && ent > HOJE) return toast('A entrada não pode ser no futuro', 1);
  if (OS.some(function (o) { return normPlaca(o.placa) === normPlaca(placa) && et(o) !== 10; }) && !confirm('Já existe um veículo com esta placa na oficina. Cadastrar mesmo assim?')) return;
  var e = +val('lv_et'), id = (OS.length ? Math.max.apply(null, OS.map(function (o) { return o.id; })) : 1000) + 1, cli = val('lv_cli');
  var o = mkOS({ id: id, cliente: cli || 'A identificar', tel: '', veiculo: val('lv_vei'), placa: placa, cor: val('lv_cor') || '—', origem: val('lv_ori') || 'Particular', sinistro: val('lv_sin'),
    etapa: LEGADO[e] != null ? LEGADO[e] : e, cobrado: 0, recebido: 0, mo: 0, entrada: ent, cadastro: new Date(), acompIni: new Date(HOJE), preImpl: true, previsao: parseD(val('lv_prev')),
    desdeEtapa: null, sol: val('lv_sol').split('\n').map(function (s) { return s.trim(); }).filter(Boolean), obs: val('lv_obs') });
  o.etapaX = e; o.log = [{ e: e, ini: null, fim: null, quem: quem(), desde: 'antes do acompanhamento' }];
  if (val('lv_aut')) o.seg = { situAut: val('lv_aut') };
  val('lv_pec').split('\n').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (n) { o.pecas.push({ cod: '—', nome: n, qtd: 1, custo: 0, origem: o.origem === 'Particular' ? 'Oficina' : 'Seguradora', chegou: false, chegouEm: null, situ: 'necessaria' }); });
  o.hist = [{ dt: new Date(), quem: quem(), txt: 'Cadastrado no levantamento inicial (' + (ent ? 'entrada em ' + fd(ent) : 'entrada desconhecida') + ')' }];
  OS.push(o);
  if (cli && !CLIENTES.some(function (c) { return c.nome.toLowerCase() === cli.toLowerCase(); })) CLIENTES.push({ nome: cli, tel: '—', email: '—', cidade: '—', desde: new Date(HOJE) });
  o.sol.forEach(function (s, i) { criarAtividade(o, { tipo: N.tipoDe(s), desc: s, resp: i === 0 && val('lv_resp') ? +val('lv_resp') : null }); });
  if (val('lv_imp')) N.abrirPendencia({ os: id, motivo: val('lv_imp'), desc: '', total: true });
  logA('🚗', o.veiculo + ' (OS ' + id + ') cadastrado no levantamento inicial');
  refresh(); toast('OS ' + id + ' cadastrada');
  if (proximo) { var p = $('lv_pla'); if (p) { p.focus(); } } else openOS(id);
};
N.soAdmin(['salvarLev']);

/* ================= atividades e pendências na ficha da OS ================= */
function criarAtividade(o, dados) {
  var irmas = V2.ativ.filter(function (a) { return a.os === o.id; });
  var a = Object.assign({ id: N.novoId(), os: o.id, tipo: 'outro', desc: '', resp: null, estH: null, situ: 'pendente', deps: [], ordem: irmas.length + 1, regs: [], hist: [] }, dados);
  N.hist(a, 'Atividade criada'); V2.ativ.push(a); return a;
}
window.criarAtividade = criarAtividade;
function secaoOperacional(o) {
  var ctx = N.contexto(), as = N.atividadesDaOS(o.id), ps = V2.pend.filter(function (p) { return p.os === o.id; }), so = N.situOS(o, ctx), r = risco(o);
  var h = '<div class="card op-card"><div class="op-top"><div><small class="mu">Situação operacional</small><div class="row" style="gap:6px;margin-top:4px">' + chip(so.k, so.txt) +
    (so.parcial ? chip('resolucao', 'Impedimento parcial') : '') + (r ? '<span class="b warn">Risco de atraso: ' + esc(r.motivo) + '</span>' : '') +
    (o.preImpl ? '<span class="b mut">Anterior à implantação</span>' : '') + '</div></div><div class="row" style="gap:6px">' +
    '<select class="inp sm" aria-label="Mover para a etapa" onchange="if(this.value!==\'\')moverEtapa(' + o.id + ',+this.value)"><option value="">Mover para…</option>' + ORDEM.map(function (e) { return '<option value="' + e + '"' + (e === et(o) ? ' disabled' : '') + '>' + ETAPAS[e] + '</option>'; }).join('') + '</select>' +
    '<select class="inp sm" aria-label="Prioridade" onchange="definirPrioridade(' + o.id + ',+this.value)">' + ['Prioridade normal', 'Prioridade alta', 'Prioridade urgente'].map(function (x, i) { return '<option value="' + i + '"' + ((o.prioridade || 0) === i ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>' +
    '<button class="btn sm" onclick="dlgEditarOS(' + o.id + ')">Editar dados</button>' + (recusada(o) ? '' : '<button class="btn sm" onclick="dlgRecusa(' + o.id + ')">Orçamento recusado</button>') + '</div></div>';
  h += '<h3 class="mt">Atividades <span class="row" style="gap:6px;float:right"><button class="btn sm" onclick="gerarAtividades(' + o.id + ')">Gerar dos serviços pedidos</button><button class="btn sm p" onclick="dlgAtividade(' + o.id + ')">+ Atividade</button></span></h3>';
  h += as.length ? '<div class="tw sm"><table><thead><tr><th>Atividade</th><th>Responsável</th><th>Estimativa</th><th>Situação</th><th></th></tr></thead><tbody>' + as.map(function (a) {
    var s = N.situAtividade(a, ctx), im = N.impedimentos(a, o), dp = N.depsPendentes(a, as);
    var ae = N.aguardaEtapa(a, o);
    var det = im.length ? '<div class="sm" style="color:var(--bad)">' + im.map(function (x) { return esc(x.txt); }).join(' · ') + '</div>' : dp.length ? '<div class="sm mu">Depois de: ' + dp.map(function (x) { return esc(N.tipoNome(x.tipo)); }).join(', ') + '</div>' : ae ? '<div class="sm mu">' + esc(ae) + '</div>' : '';
    if (a.excecao) det += '<div class="sm" style="color:var(--warn)">Exceção: ' + esc(a.excecao.motivo) + ' (' + esc(a.excecao.quem) + ')</div>';
    if (a.pecas && a.pecas.length) det += '<div class="sm mu">Peça: ' + esc(a.pecas.join(', ')) + '</div>';
    return '<tr><td><b>' + esc(N.tipoNome(a.tipo)) + '</b>' + (a.desc && a.desc !== N.tipoNome(a.tipo) ? ' — ' + esc(a.desc) : '') + (a.virtual ? ' <span class="b mut" title="Tarefa do pátio sem atividade planejada">pátio</span>' : a.tarefa ? ' <span class="b mut">no pátio</span>' : '') + det + '</td>' +
      '<td class="nw">' + (a.resp ? esc(N.nomeFunc(a.resp)) : '<span class="mu">—</span>') + '</td><td class="nw">' + (a.estH ? N.h1(a.estH) : '<span class="mu">sem estimativa</span>') + '</td><td>' + chip(s) + '</td>' +
      '<td class="nw">' + acoesAtividade(a, s) + '</td></tr>';
  }).join('') + '</tbody></table></div>' : N.vazio('Nenhuma atividade planejada. Use “Gerar dos serviços pedidos” ou “+ Atividade”. As atividades alimentam o planejamento do dia, o quadro e o painel.');
  var abertas = ps.filter(function (p) { return !p.resolvida; });
  h += '<h3 class="mt">Aguardando resolução <button class="btn sm" style="float:right" onclick="dlgPendencia(' + o.id + ')">+ Informar pendência</button></h3>';
  h += abertas.length ? abertas.map(function (p) { return linhaPend(p, true); }).join('') : '<p class="sm mu">Nenhuma pendência aberta.' + (ps.length ? ' ' + plural(ps.length, 'pendência resolvida', 'pendências resolvidas') + ' no histórico.' : '') + '</p>';
  return h + '</div>';
}
function acoesAtividade(a, s) {
  var b = [], tf = tarefaDe(a), q = a.virtual ? '\'' + a.id + '\'' : a.id;
  if (s === 'execucao') b.push('<button class="btn sm ok" onclick="atividadeAcao(' + q + ',\'concluir\')">Concluir</button>', '<button class="btn sm" onclick="dlgRegistro(' + q + ',\'parcial\')">Parcial</button>');
  if (s === 'execucao' && !tf) b.push('<button class="btn sm" onclick="atividadeAcao(' + q + ',\'espera\')">Espera técnica</button>');
  else if (s === 'espera') b.push('<button class="btn sm" onclick="atividadeAcao(' + q + ',\'retomar\')">Retomar</button>', '<button class="btn sm ok" onclick="atividadeAcao(' + q + ',\'concluir\')">Concluir</button>');
  else if (s === 'conferencia') b.push('<button class="btn sm ok" onclick="dlgConferir(' + a.os + ',' + a.id + ')">Conferir</button>');
  else if (s === 'concluido') b.push('<button class="btn sm" onclick="atividadeAcao(' + q + ',\'reabrir\')">Reabrir</button>', '<button class="btn sm" onclick="dlgRegistro(' + q + ',\'corrigir\')">Corrigir registro</button>');
  else if (s === 'resolucao') b.push('<button class="btn sm" disabled title="Aguardando resolução: resolva a pendência ou registre uma exceção">Iniciar</button>');
  else if (s !== 'execucao') b.push('<button class="btn sm" onclick="atividadeAcao(' + q + ',\'iniciar\')"' + (s === 'anterior' ? ' title="Há serviço anterior em aberto: confirme antes de iniciar"' : '') + '>Iniciar</button>');
  if (s !== 'concluido' && s !== 'conferencia' && s !== 'resolucao') b.push('<button class="btn sm" onclick="dlgRegistro(' + q + ',\'' + (s === 'execucao' || s === 'espera' ? 'concluir' : 'iniciar') + '\')" title="Informar quem executou, quando e por quê">Registrar…</button>');
  if (s !== 'concluido' && s !== 'conferencia') b.push('<button class="btn sm" onclick="dlgReatribuir(' + q + ')">Reatribuir</button>');
  if (!a.virtual && (s === 'resolucao' || s === 'anterior' || a.excecao)) b.push('<button class="btn sm" onclick="dlgExcecao(' + a.id + ')">' + (a.excecao ? 'Exceção' : 'Liberar por exceção') + '</button>');
  if (!a.virtual) b.push('<button class="btn sm" onclick="dlgAtividade(' + a.os + ',' + a.id + ')" aria-label="Editar atividade">Editar</button>');
  return '<div class="row" style="gap:4px;flex-wrap:wrap">' + b.join('') + '</div>';
}
// tarefa do pátio ligada à atividade: o escritório registra nela (o celular do funcionário é opcional)
function tarefaDe(a) { return a && a.tarefa && typeof TAR !== 'undefined' && TAR.ok ? TAR.lista.find(function (x) { return x.id === a.tarefa; }) || null : null; }
window.tarefaDeAtividade = tarefaDe;
window.atividadeAcao = function (id, acao, semPerguntar, origem) {
  var a = N.getA(id); if (!a) return; var o = getOS(a.os), s = N.situAtividade(a), agora = new Date();
  var im = N.impedimentos(a, o), tf = tarefaDe(a);
  if ((acao === 'iniciar' || acao === 'concluir' || acao === 'retomar') && im.length) {
    toast('Aguardando resolução: ' + im[0].txt + '. Resolva a pendência ou registre uma exceção na ficha da OS.', 1); return false;
  }
  if (acao === 'iniciar') {
    var dp = N.depsPendentes(a), ae = N.aguardaEtapa(a, o);
    if ((dp.length || ae) && !confirm('Esta atividade ' + (dp.length ? 'depende de: ' + dp.map(function (x) { return N.tipoNome(x.tipo); }).join(', ') : ae) + '. Iniciar mesmo assim?')) return;
    var ocupado = a.resp && V2.ativ.find(function (x) { return x !== a && x.resp === a.resp && N.situExec(x) === 'execucao'; });
    if (ocupado && !semPerguntar && !confirm(N.nomeFunc(a.resp) + ' já está em outra atividade em execução (OS ' + ocupado.os + '). Iniciar também esta?')) return;
  }
  // atividade ligada a uma tarefa do pátio: o escritório registra na própria tarefa, em nome do responsável
  if (tf && (acao === 'iniciar' || acao === 'concluir' || (acao === 'retomar' && tf.situacao === 'pendente'))) {
    if (!tf.responsavel) { dlgRegistro(id, acao === 'concluir' ? 'concluir' : 'iniciar', origem); return null; } // precisa dizer quem executou
    return registrarAtividade(id, acao === 'retomar' ? 'iniciar' : acao, { executor: tf.responsavel, origem: origem || 'escritorio' });
  }
  if (tf && acao === 'reabrir' && tf.situacao === 'concluida') { reabrirTarefa(tf.id); return null; }
  if (acao === 'iniciar') {
    a.situ = 'execucao'; a.ini = a.ini || agora; histRegistro(a, 'Iniciada', { exec: a.resp ? N.nomeFunc(a.resp) : null, execEm: agora, origem: origem || 'escritorio' });
    var alvo = TIPO_ETAPA(a.tipo); if (alvo != null && ORDEM.indexOf(alvo) > ORDEM.indexOf(et(o)) && et(o) !== 10) { moverEtapaSilencioso(o, alvo); }
  } else if (acao === 'concluir') {
    var ponto = (N.cfg().checkpoints || {})[a.tipo];
    a.situ = ponto ? 'conferencia' : 'concluida'; a.fim = agora; a.progresso = 100; histRegistro(a, ponto ? 'Executada; aguardando conferência' : 'Concluída', { exec: a.resp ? N.nomeFunc(a.resp) : null, execEm: agora, origem: origem || 'escritorio' });
  } else if (acao === 'espera') {
    var h = prompt('Espera técnica (secagem, cura…). Por quantas horas? Deixe vazio se não souber.', '');
    if (h === null) return; a.situ = 'espera'; a.esperaAte = +h > 0 ? new Date(agora.getTime() + (+String(h).replace(',', '.')) * 36e5) : null; N.hist(a, 'Espera técnica' + (a.esperaAte ? ' até ' + fdhc(a.esperaAte) : ''));
  } else if (acao === 'retomar') { a.situ = 'execucao'; a.esperaAte = null; N.hist(a, 'Retomada após espera técnica');
  } else if (acao === 'reabrir') { a.situ = 'pendente'; a.fim = null; N.hist(a, 'Reaberta'); }
  o.hist.push({ dt: agora, quem: quem(), txt: N.tipoNome(a.tipo) + ': ' + { iniciar: 'iniciada', concluir: 'concluída', espera: 'em espera técnica', retomar: 'retomada', reabrir: 'reaberta' }[acao] });
  refresh(); toast('Atividade atualizada'); return true;
};
/* ---------- registro pelo escritório (em nome de quem executou) ---------- */
var NOMES_ACAO = { iniciar: 'Registrar início', concluir: 'Registrar conclusão', parcial: 'Conclusão parcial', corrigir: 'Corrigir registro' };
var NOMES_ORIGEM = { escritorio: 'escritório', terminal: 'terminal da oficina', patio: 'celular do pátio', fila_offline: 'celular (enviado depois, sem internet)' };
window.NOMES_ORIGEM = NOMES_ORIGEM;
function histRegistro(a, txt, x) { a.hist = a.hist || []; a.hist.push(Object.assign({ dt: new Date(), quem: quem(), txt: txt }, x || {})); }
// justificativa obrigatória: correção, hora passada (mais de 30 min), executor externo ou outra pessoa que não o responsável
function precisaJustificar(acao, quando, outro) { return acao === 'corrigir' || Date.now() - quando.getTime() > 30 * 60000 || outro; }
function isoLocal(d) { var z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); }
function opcoesExecutor(a, tf) {
  if (tf) return TAR.equipe.filter(function (u) { return u.papel === 'patio' && u.ativo && (u.funcoes || []).indexOf(tf.funcao_id) >= 0; })
    .map(function (u) { return '<option value="u:' + u.id + '"' + (u.id === tf.responsavel ? ' selected' : '') + '>' + esc(u.nome) + (u.id === tf.responsavel ? ' (responsável)' : '') + '</option>'; }).join('');
  return N.funcAtivos().filter(function (f) { return f.tipo !== 'parceiro' && (N.podeFazer(f, a.tipo) || f.id === a.resp); })
    .map(function (f) { return '<option value="f:' + f.id + '"' + (f.id === a.resp ? ' selected' : '') + '>' + esc(f.nome) + (f.id === a.resp ? ' (responsável)' : '') + '</option>'; }).join('');
}
window.dlgRegistro = function (id, acao, origem) {
  var a = N.getA(id); if (!a) return; var tf = tarefaDe(a), ag = new Date();
  var ops = opcoesExecutor(a, tf);
  showDlg(NOMES_ACAO[acao] + ' · ' + esc(N.tipoNome(a.tipo)) + ' · OS ' + a.os,
    '<p class="sm mu">Registrado pelo escritório em nome de quem executou. O histórico guarda quem executou, quando, quem registrou e a origem' + (tf ? '; a tarefa no celular do funcionário é atualizada junto' : '') + '.</p><div class="fg">' +
    fld('Quem executou *', '<select id="rg_exe" onchange="$(\'rg_extw\').style.display=this.value===\'ext\'?\'\':\'none\'">' + (ops || '') + '<option value="ext">Executor externo (parceiro, freelancer)…</option></select>') +
    '<div id="rg_extw" style="display:' + (ops ? 'none' : '') + '">' + fld('Nome do executor externo', '<input id="rg_ext" maxlength="80" placeholder="Ex.: polidor parceiro">') + '</div>' +
    fld(acao === 'iniciar' ? 'Início da execução *' : acao === 'parcial' ? 'Até quando (execução) *' : 'Conclusão da execução *', '<input id="rg_q" type="datetime-local" value="' + isoLocal(acao === 'corrigir' && a.fim ? new Date(a.fim) : ag) + '" max="' + isoLocal(new Date(ag.getTime() + 5 * 60000)) + '">') +
    (acao === 'parcial' ? fld('Quanto foi feito (%) *', '<input id="rg_pr" inputmode="numeric" placeholder="1 a 99">') : '') +
    (acao === 'concluir' || acao === 'parcial' ? fld('Observação', '<input id="rg_obs" maxlength="500">', 1) : '') +
    fld('Justificativa', '<input id="rg_just" maxlength="300" placeholder="Obrigatória para correção, hora passada ou execução por outra pessoa">', 1) + '</div>',
    '<button class="btn p" id="rg_b" onclick="salvarRegistro(' + (a.virtual ? '\'' + a.id + '\'' : a.id) + ',\'' + acao + '\',\'' + (origem || 'escritorio') + '\')">Registrar</button>');
  if (!ops) $('rg_exe').value = 'ext';
};
window.salvarRegistro = function (id, acao, origem) {
  var a = N.getA(id), tf = tarefaDe(a), ex = val('rg_exe'), q = new Date(val('rg_q'));
  if (isNaN(q)) return toast('Informe a data e a hora da execução.', 1);
  var d = { origem: origem, quando: q, justificativa: val('rg_just'), observacao: $('rg_obs') ? val('rg_obs') : '', progresso: $('rg_pr') ? +val('rg_pr') : null };
  if (ex === 'ext') { d.externo = val('rg_ext'); if (!d.externo || d.externo.length < 2) return toast('Informe o nome do executor externo.', 1); }
  else if (ex.indexOf('u:') === 0) d.executor = ex.slice(2); else d.func = +ex.slice(2);
  var p = registrarAtividade(id, acao, d); if (p && p.then) { $('rg_b').disabled = true; p.then(function (ok) { if (ok) closeDlg(); else if ($('rg_b')) $('rg_b').disabled = false; }); } else if (p) closeDlg();
};
// registra uma ação do escritório. Com tarefa ligada: na tarefa (banco), depois na atividade. Sem tarefa: só na atividade.
window.registrarAtividade = function (id, acao, d) {
  var a = N.getA(id), o = getOS(a.os), tf = tarefaDe(a), quando = d.quando || new Date(), origem = d.origem || 'escritorio';
  if (acao !== 'corrigir' && N.impedimentos(a, o).length) { toast('Aguardando resolução: ' + N.impedimentos(a, o)[0].txt + '. Resolva a pendência ou registre uma exceção.', 1); return false; }
  if (acao === 'parcial' && !(d.progresso >= 1 && d.progresso <= 99)) { toast('Informe quanto foi feito (1 a 99%).', 1); return false; }
  if (quando.getTime() > Date.now() + 5 * 60000) { toast('A hora da execução não pode estar no futuro.', 1); return false; }
  var respU = tf ? tf.responsavel : null, outro = !!d.externo || (tf ? !!(respU && d.executor && d.executor !== respU) : !!(a.resp && d.func && d.func !== a.resp));
  if (precisaJustificar(acao, quando, outro) && !(d.justificativa && d.justificativa.trim().length >= 3)) { toast('Informe a justificativa (correção, hora passada ou execução por outra pessoa).', 1); return false; }
  var nomeExec = d.externo ? d.externo + ' (externo)' : tf ? nomeU(d.executor || respU) : d.func ? N.nomeFunc(d.func) : a.resp ? N.nomeFunc(a.resp) : null;
  var ponto = (N.cfg().checkpoints || {})[a.tipo];
  var txt = { iniciar: 'Iniciada', concluir: ponto ? 'Executada; aguardando conferência' : 'Concluída', parcial: 'Conclusão parcial: ' + d.progresso + '%', corrigir: 'Registro corrigido' }[acao];
  function local() {
    if (acao === 'iniciar') { a.situ = 'execucao'; a.ini = quando; }
    else if (acao === 'parcial') { a.situ = 'execucao'; a.ini = a.ini || quando; a.progresso = d.progresso; }
    else if (acao === 'concluir') { a.situ = ponto ? 'conferencia' : 'concluida'; a.ini = a.ini || quando; a.fim = quando; a.progresso = 100; }
    else { a.fim = quando; }
    if (d.func) a.resp = d.func; else if (d.executor) a.resp = N.funcDoUsuario(d.executor) || a.resp;
    a.externo = d.externo || null;
    histRegistro(a, txt, { exec: nomeExec, execEm: quando, origem: origem, just: d.justificativa || null });
    o.hist.push({ dt: new Date(), quem: quem(), txt: N.tipoNome(a.tipo) + ': ' + txt.toLowerCase() + (nomeExec ? ' (executou: ' + nomeExec + ', registrado pelo ' + NOMES_ORIGEM[origem] + ')' : '') });
    if (acao === 'iniciar') { var alvo = TIPO_ETAPA(a.tipo); if (alvo != null && ORDEM.indexOf(alvo) > ORDEM.indexOf(et(o)) && et(o) !== 10) moverEtapaSilencioso(o, alvo); }
  }
  if (!tf) { local(); refresh(); toast('Registro salvo'); return true; }
  var args = { p_tarefa: tf.id, p_acao: acao, p_executor: d.executor || null, p_externo: d.externo || null, p_quando: quando.toISOString(),
    p_justificativa: d.justificativa || null, p_observacao: d.observacao || null, p_progresso: acao === 'parcial' ? d.progresso : null, p_origem: origem };
  if (!args.p_executor && !args.p_externo) args.p_executor = respU;
  return rpc('registrar_tarefa_escritorio', args).then(function () { local(); toast('Registro salvo'); return atualizarTarefas(); }).then(function () { return true; }, function (e) {
    toast(/PGRST202|42883|Could not find the function/i.test((e && (e.code + ' ' + e.message)) || '') ? 'Esta ação precisa da atualização do banco (registro pelo escritório). Fale com o suporte.' : erroAmigavel(e), 1); return false;
  });
};
window.dlgReatribuir = function (id) {
  var a = N.getA(id), tf = tarefaDe(a);
  var ops = tf ? TAR.equipe.filter(function (u) { return u.papel === 'patio' && u.ativo && (u.funcoes || []).indexOf(tf.funcao_id) >= 0; }).map(function (u) { return '<option value="' + u.id + '"' + (u.id === tf.responsavel ? ' selected' : '') + '>' + esc(u.nome) + '</option>'; }).join('')
    : N.funcAtivos().filter(function (f) { return N.podeFazer(f, a.tipo); }).map(function (f) { return '<option value="' + f.id + '"' + (f.id === a.resp ? ' selected' : '') + '>' + esc(f.nome) + (f.tipo === 'parceiro' ? ' (parceiro)' : '') + '</option>'; }).join('');
  showDlg('Reatribuir · ' + esc(N.tipoNome(a.tipo)) + ' · OS ' + a.os, '<div class="fg">' + fld('Novo responsável', '<select id="ra_r"><option value="">— Sem responsável —</option>' + ops + '</select>') +
    fld('Motivo', '<input id="ra_m" maxlength="300" placeholder="Ex.: funcionário de folga">', 1) + '</div>' + (tf && tf.situacao === 'em_andamento' ? '<p class="sm" style="color:var(--warn)">A tarefa está em andamento: ao reatribuir, ela volta para “a fazer” com o novo responsável.</p>' : ''),
    '<button class="btn p" onclick="salvarReatribuir(' + (a.virtual ? '\'' + a.id + '\'' : a.id) + ')">Salvar</button>');
};
window.salvarReatribuir = function (id) {
  var a = N.getA(id), o = getOS(a.os), tf = tarefaDe(a), r = val('ra_r'), mot = val('ra_m');
  function local(fid) { var ant = a.resp; a.resp = fid; histRegistro(a, 'Reatribuída: ' + (ant ? N.nomeFunc(ant) : '—') + ' → ' + (fid ? N.nomeFunc(fid) : '—'), { just: mot || null, origem: 'escritorio' });
    o.hist.push({ dt: new Date(), quem: quem(), txt: N.tipoNome(a.tipo) + ' reatribuída para ' + (fid ? N.nomeFunc(fid) : 'ninguém') + (mot ? ' (' + mot + ')' : '') }); }
  if (!tf) { local(r ? +r : null); closeDlg(); refresh(); toast('Responsável atualizado'); return; }
  rpc('designar_tarefa', { p_tarefa: tf.id, p_responsavel: r || null, p_motivo: mot || null }).then(function () { local(r ? N.funcDoUsuario(r) : null); closeDlg(); toast('Responsável atualizado'); return atualizarTarefas(); })
    .catch(function (e) { toast(erroAmigavel(e), 1); });
};
window.dlgExcecao = function (id) {
  var a = N.getA(id), o = getOS(a.os), im = N.impedimentos(a, o, true), dp = N.depsPendentes(Object.assign({}, a, { excecao: null })), ae = N.aguardaEtapa(Object.assign({}, a, { excecao: null }), o);
  var oq = im.map(function (x) { return x.txt; }).concat(dp.map(function (x) { return 'depois de ' + N.tipoNome(x.tipo); })).concat(ae ? [ae] : []);
  showDlg('Exceção operacional · ' + esc(N.tipoNome(a.tipo)), (a.excecao ? '<div class="al warn">Exceção registrada por ' + esc(a.excecao.quem) + ' em ' + fdhc(new Date(a.excecao.dt)) + ': “' + esc(a.excecao.motivo) + '”</div>' : '') +
    '<p class="sm">Libera esta atividade mesmo com: <b>' + esc(oq.join('; ') || '—') + '</b>. Fica registrado no histórico da OS. A autorização da seguradora ou do cliente não é dispensada por exceção.</p>' +
    fld('Justificativa *', '<input id="ex_mot" maxlength="200" placeholder="Ex.: lanternagem da caçamba não depende da lanterna">', 1),
    (a.excecao ? '<button class="btn" onclick="removerExcecao(' + id + ')">Remover exceção</button>' : '') + '<button class="btn p" onclick="salvarExcecao(' + id + ')">Registrar exceção</button>');
};
window.salvarExcecao = function (id) {
  if (!need(['ex_mot'])) return; var a = N.getA(id), o = getOS(a.os);
  a.excecao = { motivo: val('ex_mot'), quem: quem(), dt: new Date() }; N.hist(a, 'Exceção operacional: ' + a.excecao.motivo);
  o.hist.push({ dt: new Date(), quem: quem(), txt: 'Exceção operacional em ' + N.tipoNome(a.tipo) + ': ' + a.excecao.motivo }); logA('⚠️', 'Exceção operacional na OS ' + o.id + ' (' + N.tipoNome(a.tipo) + ')');
  closeDlg(); refresh(); toast('Exceção registrada');
};
window.removerExcecao = function (id) {
  var a = N.getA(id), o = getOS(a.os); a.excecao = null; N.hist(a, 'Exceção removida'); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Exceção removida: ' + N.tipoNome(a.tipo) });
  closeDlg(); refresh(); toast('Exceção removida');
};
function TIPO_ETAPA(tipo) { var t = N.TIPOS.find(function (x) { return x[0] === tipo; }); return t ? t[2] : null; }
function moverEtapaSilencioso(o, to) { var tt = toast; window.toast = function () {}; try { moverEtapa(o.id, to, 'atividade iniciada'); } finally { window.toast = tt; } }
window.definirPrioridade = function (id, p) { var o = getOS(id); o.prioridade = p; o.hist.push({ dt: new Date(), quem: quem(), txt: 'Prioridade: ' + ['normal', 'alta', 'urgente'][p] }); refresh(); toast('Prioridade atualizada'); };
window.gerarAtividades = function (id) {
  var o = getOS(id), ja = V2.ativ.filter(function (a) { return a.os === id; }), n = 0;
  if (!(o.sol || []).length) return toast('A OS não tem serviços pedidos. Use “+ Atividade”.', 1);
  // uma atividade por serviço pedido: serviços independentes não são agrupados (cada um pode ter um impedimento diferente)
  var novos = o.sol.filter(function (s) { return !ja.some(function (a) { return a.desc === s; }); }).map(function (s) { return { tipo: N.tipoDe(s), desc: s }; });
  // etapas que o serviço exige, uma vez por OS, só se nenhum serviço pedido já for desse tipo
  var tem = {}; ja.concat(novos).forEach(function (a) { tem[a.tipo] = 1; });
  var precisa = [];
  if (tem.pintura) precisa.push('preparacao', 'higienizacao');
  if (tem.lanternagem) precisa.push('higienizacao');
  if ((o.pecas || []).some(function (p) { return p.origem !== 'Oficina' || p.cod === '—'; })) precisa.push('desmontagem', 'montagem');
  precisa.forEach(function (tp) { if (!tem[tp]) { tem[tp] = 1; novos.push({ tipo: tp, desc: N.tipoNome(tp) }); } });
  novos.sort(function (x, y) { return ORDEM.indexOf(TIPO_ETAPA(x.tipo) == null ? 99 : TIPO_ETAPA(x.tipo)) - ORDEM.indexOf(TIPO_ETAPA(y.tipo) == null ? 99 : TIPO_ETAPA(y.tipo)); });
  novos.forEach(function (x) {
    var a = criarAtividade(o, x), st = TIPO_ETAPA(x.tipo); n++;
    var pc = N.pecasDaAtividade(a, o); if (pc) a.pecas = pc; // peça citada no serviço (ex.: "Troca de lanterna" → lanterna traseira)
    // etapa já passada: a atividade é registrada como feita antes (não volta para a fila)
    if (st != null && ORDEM.indexOf(st) < ORDEM.indexOf(et(o))) { a.situ = 'concluida'; a.anterior = true; N.hist(a, 'Já feita antes do planejamento (etapa atual posterior)'); }
  });
  o.hist.push({ dt: new Date(), quem: quem(), txt: plural(n, 'atividade gerada', 'atividades geradas') + ' dos serviços pedidos' });
  refresh(); toast(n ? plural(n, 'atividade criada', 'atividades criadas') : 'As atividades já existiam');
};
window.dlgAtividade = function (osId, id) {
  var a = id ? N.getA(id) : null, o = getOS(osId), outras = V2.ativ.filter(function (x) { return x.os === osId && x !== a; });
  showDlg((a ? 'Editar' : 'Nova') + ' atividade · OS ' + osId, '<div class="fg">' +
    fld('Tipo *', '<select id="at_tipo">' + N.TIPOS.map(function (t) { return '<option value="' + t[0] + '"' + (a && a.tipo === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select>') +
    fld('Descrição', '<input id="at_desc" maxlength="120" value="' + esc(a ? a.desc : '') + '" placeholder="Ex.: porta dianteira direita">') +
    fld('Responsável', '<select id="at_resp"><option value="">— Definir no planejamento —</option>' + N.funcAtivos().map(function (f) { return '<option value="' + f.id + '"' + (a && a.resp === f.id ? ' selected' : '') + '>' + esc(f.nome) + (f.tipo === 'parceiro' ? ' (parceiro)' : '') + '</option>'; }).join('') + '</select>') +
    fld('Estimativa (horas)', '<input id="at_est" inputmode="decimal" value="' + (a && a.estH ? String(a.estH).replace('.', ',') : '') + '" placeholder="Deixe vazio se não souber">') +
    (outras.length ? fld('Depende de (além da sequência padrão)', '<select id="at_deps" multiple size="' + Math.min(5, outras.length) + '">' + outras.map(function (x) { return '<option value="' + x.id + '"' + (a && (a.deps || []).indexOf(x.id) >= 0 ? ' selected' : '') + '>' + esc(N.tipoNome(x.tipo) + (x.desc ? ' — ' + x.desc : '')) + '</option>'; }).join('') + '</select>', 1) : '') +
    '</div><p class="sm mu">Sequência padrão: preparação depois da lanternagem, pintura depois da preparação, montagem e polimento depois da pintura. Atividades sem dependência podem ser feitas em paralelo.</p>' +
    (a ? '<p class="sm"><a href="#" onclick="excluirAtividade(' + a.id + ');return false" style="color:var(--bad)">Excluir esta atividade</a></p>' : ''),
    '<button class="btn p" onclick="salvarAtividade(' + osId + ',' + (a ? a.id : 0) + ')">Salvar</button>');
};
window.salvarAtividade = function (osId, id) {
  var est = parseFloat(val('at_est').replace(',', '.')) || null, deps = $('at_deps') ? Array.prototype.map.call($('at_deps').selectedOptions, function (x) { return +x.value; }) : [];
  var dados = { tipo: val('at_tipo'), desc: val('at_desc'), resp: val('at_resp') ? +val('at_resp') : null, estH: est, deps: deps };
  if (id) { var a = N.getA(id); Object.assign(a, dados); N.hist(a, 'Editada'); } else criarAtividade(getOS(osId), dados);
  closeDlg(); refresh(); toast('Atividade salva');
};
window.excluirAtividade = function (id) {
  var a = N.getA(id); if (!a || !confirm('Excluir a atividade “' + N.tipoNome(a.tipo) + '”? O histórico da OS mantém o registro.')) return;
  V2.ativ = V2.ativ.filter(function (x) { return x !== a; }); getOS(a.os).hist.push({ dt: new Date(), quem: quem(), txt: 'Atividade excluída: ' + N.tipoNome(a.tipo) });
  closeDlg(); refresh(); toast('Atividade excluída');
};
window.dlgEditarOS = function (id) {
  var o = getOS(id);
  showDlg('Dados da OS ' + id, '<div class="fg">' + fld('Cliente', '<input id="eo_cli" value="' + esc(o.cliente) + '">') + fld('Telefone', '<input id="eo_tel" value="' + esc(o.tel || '') + '">') +
    fld('Veículo', '<input id="eo_vei" value="' + esc(o.veiculo) + '">') + fld('Placa', '<input id="eo_pla" value="' + esc(o.placa) + '" style="text-transform:uppercase">') +
    fld('Cor', '<input id="eo_cor" value="' + esc(o.cor === '—' ? '' : o.cor) + '">') + fld('Origem', '<select id="eo_ori">' + opts(ORIGENS, o.origem) + '</select>') +
    fld('Nº do sinistro', '<input id="eo_sin" value="' + esc(o.sinistro || '') + '">') + fld('Previsão de entrega', '<input type="date" id="eo_prev" value="' + (o.previsao ? isoD(o.previsao) : '') + '">') +
    '<label class="f full chk"><input type="checkbox" id="eo_desc" ' + (o.entrada ? '' : 'checked ') + 'onchange="$(\'eo_entw\').hidden=this.checked"> Data de entrada desconhecida</label>' +
    '<label class="f" id="eo_entw"' + (o.entrada ? '' : ' hidden') + '>Data real de entrada<input type="date" id="eo_ent" value="' + (o.entrada ? isoD(o.entrada) : '') + '"></label>' +
    fld('Serviços pedidos (um por linha)', '<textarea id="eo_sol">' + esc((o.sol || []).join('\n')) + '</textarea>', 1) + '</div>' +
    '<p class="sm mu">Cadastrado em ' + fdhc(o.cadastro || (o.hist[0] && o.hist[0].dt)) + (o.acompIni ? ' · acompanhamento desde ' + fd(o.acompIni) : '') + '.</p>',
    '<button class="btn p" onclick="salvarEditarOS(' + id + ')">Salvar</button>');
};
window.salvarEditarOS = function (id) {
  var o = getOS(id), ent = $('eo_desc').checked ? null : parseD(val('eo_ent')), mud = [];
  if (!$('eo_desc').checked && !ent) return toast('Informe a data de entrada ou marque como desconhecida', 1);
  if (ent && ent > HOJE) return toast('A entrada não pode ser no futuro', 1);
  var novo = { cliente: val('eo_cli') || 'A identificar', tel: val('eo_tel'), veiculo: val('eo_vei'), placa: val('eo_pla').toUpperCase(), cor: val('eo_cor') || '—', origem: val('eo_ori'), sinistro: val('eo_sin'), previsao: parseD(val('eo_prev')),
    sol: val('eo_sol').split('\n').map(function (s) { return s.trim(); }).filter(Boolean) };
  Object.keys(novo).forEach(function (k) { if (JSON.stringify(novo[k]) !== JSON.stringify(o[k])) { mud.push(k); o[k] = novo[k]; } });
  if ((ent ? ent.getTime() : 0) !== (o.entrada ? o.entrada.getTime() : 0)) { mud.push('entrada'); o.entrada = ent; if (ent && !o.acompIni) o.acompIni = ent; }
  if (mud.length) o.hist.push({ dt: new Date(), quem: quem(), txt: 'Dados alterados: ' + mud.join(', ') });
  closeDlg(); refresh(); toast(mud.length ? 'Dados salvos' : 'Nada mudou');
};
window.dlgRecusa = function (id) {
  showDlg('Orçamento recusado · OS ' + id, fld('Motivo (opcional)', '<input id="rc_mot" maxlength="200" placeholder="Ex.: cliente achou caro">') +
    '<label class="f chk"><input type="checkbox" id="rc_saiu"> O veículo já saiu da oficina</label><p class="sm mu">A OS sai da produção e NÃO conta como serviço entregue. Pode ser desfeito na própria ficha.</p>',
    '<button class="btn p" onclick="salvarRecusa(' + id + ')">Registrar recusa</button>');
};
window.salvarRecusa = function (id) {
  var o = getOS(id), F = N.fin;
  if (F && (F.dataFat(o) || F.recebido(o) > 0) && !confirm((F.dataFat(o) ? 'Esta OS está faturada em ' + fd(F.dataFat(o)) + ': a recusa tira o valor do faturamento. ' : '') + (F.recebido(o) > 0 ? 'Há ' + brl(F.recebido(o)) + ' recebido: se for devolver, registre em Financeiro → Dono e transferências. ' : '') + 'Continuar?')) return;
  o.comercial = { situ: 'recusado', dt: new Date(), motivo: val('rc_mot') }; if ($('rc_saiu').checked) o.saida = new Date();
  o.hist.push({ dt: new Date(), quem: quem(), txt: 'Orçamento recusado' + (val('rc_mot') ? ': ' + val('rc_mot') : '') }); closeDlg(); refresh(); toast('Recusa registrada');
};
window.desfazerRecusa = function (id) { var o = getOS(id); o.comercial = null; o.saida = null; o.hist.push({ dt: new Date(), quem: quem(), txt: 'Recusa desfeita' }); refresh(); toast('Recusa desfeita'); };

/* ---------- pendências ---------- */
function linhaPend(p, naFicha) {
  var o = getOS(p.os), dias = diff(HOJE, new Date(p.aberta)), venc = p.prev && new Date(p.prev) < HOJE;
  return '<div class="pend-it' + (p.total ? ' total' : '') + '"><div class="row" style="justify-content:space-between;gap:8px"><div>' +
    (naFicha ? '' : '<b>' + N.rotuloOS(o) + '</b> · ') + '<b>' + esc(p.motivo) + '</b> ' + (p.total ? '<span class="b bad">impede tudo</span>' : '<span class="b warn">parcial: ' + esc((p.afeta || []).map(N.tipoNome).concat((p.ativs || []).map(function (x) { var a = N.getA(x); return a ? (a.desc || N.tipoNome(a.tipo)) : null; }).filter(Boolean)).join(', ') || '—') + '</span>') +
    (p.prio >= 2 ? ' <span class="b bad">urgente</span>' : '') + (p.desc ? '<div class="sm">' + esc(p.desc) + '</div>' : '') +
    '<div class="sm mu">Aberta há ' + diasTxt(dias) + (p.resp ? ' · acompanha: ' + esc(p.resp) : '') + (p.depende ? ' · depende de: ' + esc(p.depende) : '') +
    (p.prev ? ' · <span' + (venc ? ' style="color:var(--bad);font-weight:700"' : '') + '>previsão ' + fd(new Date(p.prev)) + '</span>' : '') + (p.prox ? ' · próxima ação: ' + esc(p.prox) : '') + '</div></div>' +
    '<div class="row" style="gap:4px"><button class="btn sm ok" onclick="dlgResolver(' + p.id + ')">Resolvido</button><button class="btn sm" onclick="dlgPendencia(' + p.os + ',' + p.id + ')">Atualizar</button><button class="btn sm" onclick="dlgContato(' + p.id + ')">Registrar contato</button>' +
    (naFicha ? '' : '<button class="btn sm" onclick="openOS(' + p.os + ')">Abrir OS</button>') + '</div></div></div>';
}
window.dlgPendencia = function (osId, id) {
  var p = id ? N.getP(id) : null;
  showDlg((p ? 'Atualizar' : 'Informar') + ' pendência · OS ' + osId, '<div class="fg">' +
    fld('Motivo *', '<select id="pd_mot">' + opts(N.MOTIVOS, p ? p.motivo : '') + '</select>') + fld('Prioridade', '<select id="pd_pri">' + ['Normal', 'Alta', 'Urgente'].map(function (x, i) { return '<option value="' + i + '"' + (p && p.prio === i ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>') +
    fld('Descrição', '<input id="pd_desc" maxlength="200" value="' + esc(p ? p.desc : '') + '" placeholder="Ex.: farol direito">', 1) +
    '<div class="f full"><span>O que fica impedido</span><label class="chk"><input type="radio" name="pd_alc" value="t" ' + (p && p.total ? 'checked' : '') + '> Tudo (impedimento total)</label>' +
    '<label class="chk"><input type="radio" name="pd_alc" value="p" ' + (!p || !p.total ? 'checked' : '') + '> Só estas atividades:</label><div class="chks">' +
    (function () { var as = V2.ativ.filter(function (a) { return a.os === osId && N.situExec(a) !== 'concluida'; });
      return as.length ? '<div class="sm mu" style="margin:6px 0 2px">Atividades desta OS:</div>' + as.map(function (a) { return '<label class="chk"><input type="checkbox" class="pd_aa" value="' + a.id + '"' + (p && (p.ativs || []).indexOf(a.id) >= 0 ? ' checked' : '') + '> ' + esc(N.tipoNome(a.tipo) + (a.desc && a.desc !== N.tipoNome(a.tipo) ? ' — ' + a.desc : '')) + '</label>'; }).join('') + '<div class="sm mu" style="margin:6px 0 2px">Ou por tipo de serviço:</div>' : ''; })() +
    N.TIPOS.map(function (t) { return '<label class="chk"><input type="checkbox" class="pd_af" value="' + t[0] + '"' + (p && (p.afeta || []).indexOf(t[0]) >= 0 ? ' checked' : '') + '> ' + t[1] + '</label>'; }).join('') + '</div></div>' +
    fld('Responsável pelo acompanhamento', '<input id="pd_resp" list="pd_rl" value="' + esc(p ? p.resp || '' : '') + '"><datalist id="pd_rl"><option value="Administrativo"><option value="Proprietário">' + FUNC.map(function (f) { return '<option value="' + esc(f.nome) + '">'; }).join('') + '</datalist>') +
    fld('Depende de (pessoa ou empresa)', '<input id="pd_dep" value="' + esc(p ? p.depende || '' : '') + '" placeholder="Ex.: seguradora, fornecedor">') +
    fld('Previsão de resolução', '<input type="date" id="pd_prev" value="' + (p && p.prev ? isoD(new Date(p.prev)) : '') + '">') + fld('Próxima ação', '<input id="pd_prox" value="' + esc(p ? p.prox || '' : '') + '" placeholder="Ex.: ligar na quinta">') +
    '</div>', '<button class="btn p" onclick="salvarPendencia(' + osId + ',' + (p ? p.id : 0) + ')">Salvar</button>');
};
window.salvarPendencia = function (osId, id) {
  var total = document.querySelector('input[name=pd_alc]:checked').value === 't', afeta = Array.prototype.map.call(document.querySelectorAll('.pd_af:checked'), function (x) { return x.value; });
  var ativs = Array.prototype.map.call(document.querySelectorAll('.pd_aa:checked'), function (x) { return +x.value; });
  if (!total && !afeta.length && !ativs.length) return toast('Marque as atividades afetadas ou “Tudo”', 1);
  var dados = { motivo: val('pd_mot'), desc: val('pd_desc'), total: total, afeta: total ? [] : afeta, ativs: total ? [] : ativs, resp: val('pd_resp'), depende: val('pd_dep'), prev: parseD(val('pd_prev')), prox: val('pd_prox'), prio: +val('pd_pri') };
  if (id) { var p = N.getP(id); var antes = JSON.stringify([p.motivo, p.total, p.afeta, p.prev && isoD(new Date(p.prev))]); Object.assign(p, dados); p.ult = new Date();
    N.hist(p, 'Atualizada' + (antes !== JSON.stringify([p.motivo, p.total, p.afeta, p.prev && isoD(new Date(p.prev))]) ? ' (motivo, alcance ou previsão)' : '')); }
  else N.abrirPendencia(Object.assign({ os: osId }, dados));
  closeDlg(); refresh(); toast('Pendência salva');
};
window.dlgResolver = function (id) {
  var p = N.getP(id);
  showDlg('Marcar como resolvida', '<p><b>' + esc(p.motivo) + '</b>' + (p.desc ? ' — ' + esc(p.desc) : '') + '</p>' + fld('Observação (opcional)', '<input id="rs_obs" maxlength="200">'), '<button class="btn ok" onclick="resolverPendencia(' + id + ',val(\'rs_obs\'));closeDlg();refresh();toast(\'Pendência resolvida\')">Resolvido</button>');
};
window.resolverPendencia = N.resolverPendencia;
window.dlgContato = function (id) {
  showDlg('Registrar contato ou observação', fld('O que foi falado ou feito *', '<textarea id="ct_txt" maxlength="300" placeholder="Ex.: seguradora prometeu a peça para sexta"></textarea>', 1) + fld('Nova previsão (opcional)', '<input type="date" id="ct_prev">'),
    '<button class="btn p" onclick="salvarContato(' + id + ')">Salvar</button>');
};
window.salvarContato = function (id) {
  if (!need(['ct_txt'])) return; var p = N.getP(id); N.hist(p, 'Contato: ' + val('ct_txt')); p.ult = new Date();
  if (val('ct_prev')) { p.prev = parseD(val('ct_prev')); N.hist(p, 'Previsão alterada para ' + fd(p.prev)); }
  closeDlg(); refresh(); toast('Registrado');
};
N.soAdmin(['dlgRegistro', 'salvarRegistro', 'registrarAtividade', 'dlgReatribuir', 'salvarReatribuir', 'atividadeAcao', 'dlgExcecao', 'salvarExcecao', 'removerExcecao', 'definirPrioridade', 'gerarAtividades', 'dlgAtividade', 'salvarAtividade', 'excluirAtividade', 'dlgEditarOS', 'salvarEditarOS', 'dlgRecusa', 'salvarRecusa', 'desfazerRecusa',
  'dlgPendencia', 'salvarPendencia', 'dlgResolver', 'dlgContato', 'salvarContato']);

// a ficha da OS ganha a seção operacional logo depois dos dados do veículo
var openOSOrig = window.openOS;
window.openOS = function (id, keep) {
  var r = openOSOrig.apply(this, arguments), o = getOS(id), box = document.querySelector('#mdlBox .mb');
  if (!o || !box || !isAdm()) return r;
  var info = box.querySelector('.info'), div = document.createElement('div'); div.innerHTML = secaoOperacional(o);
  if (recusada(o)) div.firstChild.insertAdjacentHTML('afterbegin', '<div class="al bad">Orçamento recusado em ' + fd(new Date(o.comercial.dt)) + (o.comercial.motivo ? ': ' + esc(o.comercial.motivo) : '') + '. <a href="#" onclick="desfazerRecusa(' + id + ');return false">Desfazer</a></div>');
  if (info) info.after(div.firstChild); else box.prepend(div.firstChild);
  return r;
};

/* ================= Central de pendências: Aguardando resolução ================= */
var rsF = { motivo: '', resp: '', prio: '' };
N.registrarPagina('resolucao', 'Aguardando resolução', 1, function () {
  var abertas = N.pendAbertas().filter(function (p) { var o = getOS(p.os); return o && emProducao(o) && (!rsF.motivo || p.motivo === rsF.motivo) && (!rsF.resp || p.resp === rsF.resp) && (rsF.prio === '' || p.prio === +rsF.prio); })
    .sort(function (a, b) { return (b.prio - a.prio) || (b.total - a.total) || (new Date(a.aberta) - new Date(b.aberta)); });
  var aut = OS.filter(function (o) { return emProducao(o) && !N.autorizada(o); }), pec = OS.filter(function (o) { return emProducao(o) && N.pecasFaltando(o).length; });
  var h = head('Aguardando resolução', 'Tudo o que precisa de uma ação para a produção continuar. Impedimento parcial bloqueia só as atividades afetadas; as demais seguem sendo sugeridas.');
  h += '<div class="filters">' + fld('Motivo', '<select onchange="rsFiltro(\'motivo\',this.value)"><option value="">Todos</option>' + opts(N.MOTIVOS, rsF.motivo) + '</select>') +
    fld('Responsável', '<select onchange="rsFiltro(\'resp\',this.value)"><option value="">Todos</option>' + opts(uniq(N.pendAbertas().map(function (p) { return p.resp; }).filter(Boolean)), rsF.resp) + '</select>') +
    fld('Prioridade', '<select onchange="rsFiltro(\'prio\',this.value)"><option value="">Todas</option>' + ['Normal', 'Alta', 'Urgente'].map(function (x, i) { return '<option value="' + i + '"' + (rsF.prio === String(i) ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>') + '</div>';
  h += '<div class="card"><h2>Pendências informadas <span class="b ' + (abertas.length ? 'bad' : 'ok') + '">' + abertas.length + '</span></h2>' +
    (abertas.length ? abertas.map(function (p) {
      var o = getOS(p.os), ctx = N.contexto(), ainda = N.atividadesDaOS(o.id).filter(function (a) { var s = N.situAtividade(a, ctx); return s === 'disponivel' || s === 'fila'; });
      return linhaPend(p, false) + (ainda.length ? '<p class="sm ainda">Ainda pode ser feito neste carro: ' + ainda.map(function (a) { return esc(N.tipoNome(a.tipo)); }).join(', ') + '</p>' : '');
    }).join('') : N.vazio('Nenhuma pendência aberta' + (rsF.motivo || rsF.resp || rsF.prio !== '' ? ' com estes filtros.' : '.'))) + '</div>';
  h += '<div class="grid g2 mt"><div class="card"><h2>Aguardando autorização <span class="b">' + aut.length + '</span></h2>' + (aut.length ? aut.map(function (o) { return '<div class="al go" role="button" tabindex="0" onclick="openOS(' + o.id + ')"><span>' + N.rotuloOS(o) + ' · ' + esc(o.origem) + (o.seg && o.seg.envio ? ' · orçamento enviado em ' + fd(new Date(o.seg.envio)) : '') + '</span></div>'; }).join('') : N.vazio('Nada aguardando autorização.')) + '</div>' +
    '<div class="card"><h2>Peças a chegar <span class="b">' + pec.length + '</span></h2>' + (pec.length ? pec.map(function (o) { return '<div class="al go" role="button" tabindex="0" onclick="openOS(' + o.id + ')"><span>' + N.rotuloOS(o) + ': ' + N.pecasFaltando(o).map(function (p) { return esc(p.nome); }).join(', ') + '</span></div>'; }).join('') : N.vazio('Nenhuma peça pendente.')) + '</div></div>';
  return h + N.nota('Autorização e peças a chegar são detectadas automaticamente (dados da OS). As demais pendências são informadas pela equipe na ficha da OS ou aqui.');
});
function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
window.rsFiltro = function (k, v) { rsF[k] = v; render(); };

/* ================= Central de Produção ================= */
function cartao(k, titulo, n, cls, sub) { return '<div class="kpi ' + (cls || '') + '" role="button" tabindex="0" onclick="filtroCentral(\'' + k + '\')"><div class="kl">' + titulo + '</div><div class="kv">' + n + '</div>' + (sub ? '<div class="ks">' + sub + '</div>' : '') + '</div>'; }
function conta(k) { return OS.filter(FILTROS[k].fn).length; }
function periodo(ini) { // entradas e saídas desde "ini" (entradas com data conhecida; saídas = entregas e recusas que saíram)
  var e = OS.filter(function (o) { return o.entrada && o.entrada >= ini; }).length, cad = OS.filter(function (o) { return !o.entrada && o.cadastro && new Date(o.cadastro) >= ini; }).length;
  var s = OS.filter(function (o) { return (o.entregue && o.entregue >= ini && et(o) === 10) || (o.saida && new Date(o.saida) >= ini); }).length;
  return { e: e, s: s, cad: cad };
}
N.registrarPagina('producao', 'Central de Produção', 1, function () {
  var ctx = N.contexto();
  var semana = new Date(HOJE); semana.setDate(semana.getDate() - ((semana.getDay() + 6) % 7)); var mes = new Date(HOJE.getFullYear(), HOJE.getMonth(), 1);
  var h = head('Central de Produção', 'O que exige ação agora, o que pode andar e quem está livre. Clique em um número para ver os veículos.', '<button class="btn" onclick="nav(\'kanban\')">Quadro</button><button class="btn p" onclick="nav(\'plano\')">Planejamento do dia</button>');
  var urg = [['atrasados', 'Atrasados', conta('atrasados'), 'bad', 'prazo de entrega vencido'], ['risco', 'Risco de atraso', conta('risco'), 'warn', 'pelo prazo e o que falta'],
    ['resolucao', 'Aguardando resolução', conta('resolucao'), 'bad', 'total ou parcial'], ['hoje', 'Entregas hoje', conta('hoje'), 'pri', 'previstas']];
  h += '<h2 class="sec">Ação imediata</h2><div class="kpis k4">' + urg.map(function (c) { return cartao(c[0], c[1], c[2], c[2] ? c[3] : 'ok', c[4]); }).join('') + '</div>';
  h += '<h2 class="sec">Produção</h2><div class="kpis">' + cartao('oficina', 'Na oficina', conta('oficina'), '', 'presentes fisicamente') + cartao('disponiveis', 'Podem receber serviço', conta('disponiveis'), 'ok', 'disponíveis ou na fila') +
    cartao('execucao', 'Em execução', conta('execucao'), 'pri') + cartao('espera', 'Espera técnica', conta('espera'), 'mut') + cartao('autorizacao', 'Aguardando autorização', conta('autorizacao'), 'warn') +
    cartao('pecas', 'Aguardando peças', conta('pecas'), 'warn') + cartao('prontos', 'Prontos para entrega', conta('prontos'), 'ok') + cartao('amanha', 'Entregas amanhã', conta('amanha'), '') +
    cartao('retrabalho', 'Retrabalhos pendentes', conta('retrabalho'), conta('retrabalho') ? 'bad' : 'ok') + cartao('semplano', 'Aguardando avaliação', conta('semplano'), conta('semplano') ? 'warn' : 'mut', 'sem atividades: avaliar antes de planejar') + '</div>';
  h += N.nota('Os cartões se sobrepõem (um carro pode estar atrasado e aguardando resolução ao mesmo tempo): <b>não some os números</b>. “Na oficina” é o total de carros presentes.');
  var p = [['Hoje', periodo(HOJE)], ['Semana', periodo(semana)], ['Mês', periodo(mes)]];
  h += '<div class="grid g3 mt"><div class="card"><h2>Entradas e saídas</h2><table class="mini"><thead><tr><th></th><th class="n">Entradas</th><th class="n">Saídas</th></tr></thead><tbody>' +
    p.map(function (x) { return '<tr><td>' + x[0] + '</td><td class="n">' + x[1].e + (x[1].cad ? ' <span class="mu sm" title="cadastrados com entrada desconhecida">+' + x[1].cad + '*</span>' : '') + '</td><td class="n">' + x[1].s + '</td></tr>'; }).join('') +
    '</tbody></table><p class="sm mu">* cadastrados com entrada desconhecida (não contam como entrada).</p></div>';
  // equipe hoje
  var eq = N.funcAtivos().filter(function (f) { return (f.principal || (f.comps || []).length) && (f.tipo !== 'parceiro' || N.horasDisponiveis(f, HOJE) > 0); });
  h += '<div class="card"><h2>Equipe hoje</h2>' + (eq.length ? eq.map(function (f) {
    var hd = N.horasDisponiveis(f, HOJE), at = V2.ativ.find(function (a) { return a.resp === f.id && N.situExec(a) === 'execucao'; }), au = N.ausencia(f, HOJE);
    return '<div class="eq-it"><b>' + esc(f.nome.split(' ')[0]) + '</b><span class="sm mu">' + esc(N.tipoNome(f.principal) || f.cargo) + '</span><span class="sp"></span>' +
      (hd ? (at ? '<span class="b pri">' + esc(N.tipoNome(at.tipo)) + ' · OS ' + at.os + '</span>' : '<span class="b ok">livre · ' + N.h1(hd) + '</span>') : '<span class="b mut">' + (au ? esc(au.tipo || 'ausente') : N.feriado(HOJE) ? 'feriado' : [0, 6].indexOf(HOJE.getDay()) >= 0 ? 'folga' : 'indisponível') + '</span>') + '</div>';
  }).join('') : N.vazio('Cadastre a equipe (menu Equipe) com função principal e competências.')) + '</div>';
  // cabine
  var ca = N.cabineAgora(), cp = N.cabineProxima();
  h += '<div class="card"><h2>Cabine de pintura</h2>' + (ca ? '<p><span class="b bad">Ocupada</span> ' + descCab(ca) + '<br><span class="sm mu">até ' + fdhc(new Date(ca.fim)) + '</span></p>' : '<p><span class="b ok">Livre agora</span></p>') +
    '<p class="sm">Livre a partir de: <b>' + fdhc(N.cabineLivreEm()) + '</b></p>' + (cp ? '<p class="sm mu">Próxima reserva: ' + descCab(cp) + ' em ' + fdhc(new Date(cp.ini)) + '</p>' : '<p class="sm mu">Nenhuma reserva futura.</p>') +
    '<button class="btn sm" onclick="nav(\'cabine\')">Abrir agenda da cabine</button></div></div>';
  // pendências administrativas
  var adm = [];
  var retirar = []; OS.forEach(function (o) { (o.pecas || []).forEach(function (pc) { if (pc.situ === 'retirada') retirar.push(pc); }); });
  if (retirar.length) adm.push(['peca', plural(retirar.length, 'peça disponível', 'peças disponíveis') + ' para retirada', 'pecas']);
  var compl = 0; OS.forEach(function (o) { ((o.seg && o.seg.compl) || []).forEach(function (c) { if (c.situ === 'solicitado') compl++; }); });
  if (compl) adm.push(['escudo', plural(compl, 'complemento aguardando', 'complementos aguardando') + ' a seguradora', 'seguradoras']);
  var semPrev = OS.filter(function (o) { return emProducao(o) && !o.previsao; }).length; if (semPrev) adm.push(['relogio', plural(semPrev, 'veículo sem', 'veículos sem') + ' previsão de entrega', 'f:incompletos']);
  var inc = conta('incompletos'); if (inc) adm.push(['lista', plural(inc, 'cadastro incompleto', 'cadastros incompletos'), 'f:incompletos']);
  var vencidas = N.pendAbertas().filter(function (p) { return p.prev && new Date(p.prev) < HOJE; }).length; if (vencidas) adm.push(['alerta', plural(vencidas, 'pendência com previsão vencida', 'pendências com previsão vencida'), 'resolucao']);
  var semResp = N.pendAbertas().filter(function (p) { return !p.resp; }).length; if (semResp) adm.push(['pessoas', plural(semResp, 'pendência sem responsável', 'pendências sem responsável'), 'resolucao']);
  if ((V2.agParc || []).length === 0 && OS.some(function (o) { return emProducao(o) && N.atividadesDaOS(o.id).some(function (a) { return a.tipo === 'polimento' && N.situExec(a) !== 'concluida'; }); })) adm.push(['parceiro', 'Polimento a fazer sem parceiro agendado', 'parceiros']);
  h += '<div class="card mt"><h2>Pendências administrativas</h2>' + (adm.length ? adm.map(function (x) { var go = x[2].indexOf('f:') === 0 ? 'filtroCentral(\'' + x[2].slice(2) + '\')' : 'nav(\'' + x[2] + '\')'; return '<div class="al go" role="button" tabindex="0" onclick="' + go + '">' + icone(x[0]) + '<span>' + x[1] + '</span></div>'; }).join('') : N.vazio('Nenhuma pendência administrativa.')) + '</div>';
  return h;
});
function descCab(r) { var o = getOS(r.os); return r.tipo === 'manutencao' ? 'Manutenção' : r.tipo === 'indisponivel' ? 'Indisponível' : o ? 'OS ' + o.id + ' · ' + esc(o.veiculo) + (r.tipo === 'cura' ? ' (secagem/cura)' : '') : '—'; }
window.descCab = descCab;

/* ================= Quadro Kanban ================= */
var kb = { q: '', resp: '', ori: '', prio: '', so: '', compacto: false };
try { kb.compacto = localStorage.getItem(N.LSP + 'kb-compacto') === '1'; } catch (e) {}
N.registrarPagina('kanban', 'Quadro Kanban', 1, function () {
  var ctx = N.contexto(), wip = N.cfg().wip || {};
  var lista = OS.filter(function (o) {
    if (recusada(o)) return false; if (et(o) === 10 && !(o.entregue && diff(HOJE, o.entregue) <= 7)) return false;
    var q = kb.q.toLowerCase(); if (q && (o.cliente + o.veiculo + o.placa + o.id + (o.cor || '')).toLowerCase().indexOf(q) < 0) return false;
    if (kb.resp && !N.atividadesDaOS(o.id).some(function (a) { return String(a.resp) === kb.resp && N.situExec(a) !== 'concluida'; })) return false;
    if (kb.ori === 'p' && o.origem !== 'Particular' || kb.ori === 's' && o.origem === 'Particular' || kb.ori && kb.ori.length > 1 && o.origem !== kb.ori) return false;
    if (kb.prio !== '' && (o.prioridade || 0) !== +kb.prio) return false;
    if (kb.so === 'atr' && !atrasado(o)) return false; if (kb.so === 'res' && !FILTROS.resolucao.fn(o)) return false;
    return true;
  });
  var h = head('Quadro Kanban', 'Arraste o cartão para mudar a etapa (ou use “Mover” no cartão). Mesmos dados da lista de veículos.', '<button class="btn" onclick="kbAlternar()">' + (kb.compacto ? 'Visão detalhada' : 'Visão compacta') + '</button>');
  h += '<div class="filters">' + fld('Buscar', '<input class="inp" id="kbq" value="' + esc(kb.q) + '" placeholder="OS, placa, modelo, cliente" oninput="kbFiltro(\'q\',this.value)">') +
    fld('Responsável', '<select onchange="kbFiltro(\'resp\',this.value)"><option value="">Todos</option>' + N.funcAtivos().map(function (f) { return '<option value="' + f.id + '"' + (kb.resp === String(f.id) ? ' selected' : '') + '>' + esc(f.nome) + '</option>'; }).join('') + '</select>') +
    fld('Origem', '<select onchange="kbFiltro(\'ori\',this.value)"><option value="">Todas</option><option value="p"' + (kb.ori === 'p' ? ' selected' : '') + '>Particular</option><option value="s"' + (kb.ori === 's' ? ' selected' : '') + '>Seguradoras</option>' + ORIGENS.slice(1).map(function (x) { return '<option' + (kb.ori === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>') +
    fld('Prioridade', '<select onchange="kbFiltro(\'prio\',this.value)"><option value="">Todas</option>' + ['Normal', 'Alta', 'Urgente'].map(function (x, i) { return '<option value="' + i + '"' + (kb.prio === String(i) ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>') +
    fld('Mostrar', '<select onchange="kbFiltro(\'so\',this.value)"><option value="">Todos</option><option value="atr"' + (kb.so === 'atr' ? ' selected' : '') + '>Atrasados</option><option value="res"' + (kb.so === 'res' ? ' selected' : '') + '>Aguardando resolução</option></select>') + '</div>';
  h += '<div class="kanban' + (kb.compacto ? ' compacto' : '') + '" id="kanban">' + ORDEM.map(function (e) {
    var l = lista.filter(function (o) { return et(o) === e; }).sort(function (a, b) { return (b.prioridade || 0) - (a.prioridade || 0) || (atrasado(b) - atrasado(a)) || ((a.previsao || 9e15) - (b.previsao || 9e15)); });
    var lim = +wip[e] || 0, exc = lim && l.length > lim;
    return '<section class="kcol' + (exc ? ' exc' : '') + '" data-et="' + e + '" ondragover="event.preventDefault();this.classList.add(\'sobre\')" ondragleave="this.classList.remove(\'sobre\')" ondrop="kbSoltar(event,' + e + ')">' +
      '<header><b>' + ETAPAS[e] + '</b><span class="b' + (exc ? ' bad' : '') + '" title="' + (lim ? 'limite sugerido: ' + lim : 'sem limite') + '">' + l.length + (lim ? '/' + lim : '') + '</span></header>' +
      '<div class="kitens">' + (l.length ? l.map(function (o) { return cardKb(o, ctx); }).join('') : '<p class="sm mu kvazio">—</p>') + '</div></section>';
  }).join('') + '</div>';
  var rec = OS.filter(recusada).length; if (rec) h += N.nota(plural(rec, 'orçamento recusado não aparece', 'orçamentos recusados não aparecem') + ' no quadro. <a href="#" onclick="filtroCentral(\'recusados\');return false">Ver</a>. Entregues aparecem por 7 dias.');
  return h;
});
function cardKb(o, ctx) {
  var s = N.situOS(o, ctx), r = risco(o), prox = N.proximaAtividade(o), resp = N.respOS(o), de = diasEtapa(o), da = diasAcomp(o);
  var pend = N.pendAbertas(o.id), pf = N.pecasFaltando(o);
  return '<article class="kcard' + (atrasado(o) ? ' atr' : r ? ' risco' : '') + ((o.prioridade || 0) ? ' p' + o.prioridade : '') + '" draggable="true" ondragstart="event.dataTransfer.setData(\'text\',\'' + o.id + '\')" tabindex="0" onclick="if(!event.target.closest(\'select,button\'))openOS(' + o.id + ')" onkeydown="if(event.key===\'Enter\')openOS(' + o.id + ')">' +
    '<div class="row kc1"><b>OS ' + o.id + '</b><span class="placa">' + esc(o.placa) + '</span>' + ((o.prioridade || 0) ? '<span class="b ' + (o.prioridade > 1 ? 'bad' : 'warn') + '">' + ['', 'Alta', 'Urgente'][o.prioridade] + '</span>' : '') + '</div>' +
    '<div class="kc2">' + esc(o.veiculo) + (o.cor && o.cor !== '—' ? ' · ' + esc(o.cor) : '') + '</div>' +
    '<div class="row kc3">' + chip(s.k, s.txt) + (s.parcial ? chip('resolucao', 'parcial') : '') + (atrasado(o) ? '<span class="b bad">Atrasado</span>' : r ? '<span class="b warn" title="' + esc(r.motivo) + '">Risco</span>' : '') + '</div>' +
    '<div class="kdet">' + (resp ? '<div>Com: <b>' + esc(resp) + '</b></div>' : '') + (prox ? '<div>Próxima: ' + esc(N.tipoNome(prox.tipo)) + (prox.resp ? ' · ' + esc(N.primeiroNome(prox.resp)) : '') + '</div>' : '') +
    '<div class="mu">Prazo: ' + (o.previsao ? fd(o.previsao) : 'sem previsão') + ' · ' + (o.entrada ? diasOS(o) + ' dias na oficina' : 'acompanhado há ' + diasTxtN(da)) + (de != null ? ' · ' + diasTxt(de) + ' na etapa' : '') + '</div>' +
    (pend.length || pf.length ? '<div style="color:var(--bad)">' + (pend.length ? esc(pend.map(function (p) { return p.motivo; }).join(', ')) : '') + (pf.length ? (pend.length ? ' · ' : '') + plural(pf.length, 'peça a chegar', 'peças a chegar') : '') + '</div>' : '') + '</div>' +
    '<select class="kmover" aria-label="Mover OS ' + o.id + ' para" onchange="kbMover(' + o.id + ',+this.value)"><option value="">Mover…</option>' + ORDEM.map(function (e) { return '<option value="' + e + '"' + (e === et(o) ? ' disabled' : '') + '>' + ETAPAS[e] + '</option>'; }).join('') + '</select></article>';
}
window.kbFiltro = function (k, v) { kb[k] = v; var a = document.activeElement && document.activeElement.id; render(); if (a === 'kbq') { var e = $('kbq'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); } };
window.kbAlternar = function () { kb.compacto = !kb.compacto; try { localStorage.setItem(N.LSP + 'kb-compacto', kb.compacto ? '1' : '0'); } catch (e) {} render(); };
window.kbSoltar = function (ev, e) { ev.preventDefault(); var id = +ev.dataTransfer.getData('text'); if (id) kbMover(id, e); };
// validação das movimentações: avisa (não trava) quando há motivo para não mover
window.kbMover = function (id, to) {
  var o = getOS(id); if (!o || isNaN(to) || et(o) === to) return render();
  var avisos = [];
  if (to === 10 && et(o) !== 9) avisos.push('o carro não está “Pronto para entrega”');
  if (to === 10 && N.atividadesDaOS(id).some(function (a) { return N.situExec(a) !== 'concluida'; })) avisos.push('há atividades não concluídas');
  if ([0, 1, 2, 10].indexOf(to) < 0 && !N.autorizada(o)) avisos.push('o serviço ainda não foi autorizado');
  var tot = N.pendAbertas(id).filter(function (p) { return p.total; }); if (tot.length && ORDEM.indexOf(to) > ORDEM.indexOf(et(o))) avisos.push('há pendência que impede tudo (' + tot[0].motivo + ')');
  var lim = +(N.cfg().wip || {})[to]; if (lim && OS.filter(function (x) { return et(x) === to && naOficina(x); }).length >= lim) avisos.push('a coluna “' + ETAPAS[to] + '” já está no limite sugerido (' + lim + ')');
  if (avisos.length && !confirm('Atenção: ' + avisos.join('; ') + '.\n\nMover a OS ' + id + ' para “' + ETAPAS[to] + '” mesmo assim?')) return render();
  moverEtapa(id, to, avisos.length ? 'movida com aviso: ' + avisos.join('; ') : 'pelo quadro');
};
N.soAdmin(['kbMover', 'kbSoltar']);
})();
