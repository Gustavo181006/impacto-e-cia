/* Impacto e Cia 2.0 — financeiro
   Onde ficam os dados (sempre no documento RESTRITO, que o pátio nunca recebe):
   - V2R.fin.os[<OS>]: valores totais do orçamento. Campo ausente ou null = "não informado" (nunca é tratado como zero).
   - FIN: um único livro de lançamentos (t 'r' a receber, 'p' a pagar). Despesa, folha e conta de veículo são o MESMO registro,
     por isso não existe segunda lista para duplicar. Campos novos: comp (AAAA-MM), tipo, rec, parc, func, nat, direto, anexos.
   - V2R.fin.rec: modelos das despesas que se repetem. Cada mês gera um lançamento identificado por (rec, comp).
   Regras:
   - Competência: receita entra no FATURAMENTO do veículo (por padrão, na entrega; pode ser antes, depois ou "ainda não"); despesa entra no mês de competência.
     A situação operacional (etapa do pátio) e a financeira (faturado, recebido) são independentes.
   - Caixa: entra e sai na data do pagamento.
   - Conta ligada a veículo é o PAGAMENTO de um custo direto: aparece no caixa, nunca nas despesas gerais.
   - Falta informação: o lucro fica "a apurar". */
(function () {
'use strict';
var N = window.V2N;

/* ---------- categorias ---------- */
var CAT_FUNC = 'Pagamento dos funcionários', CAT_PECA = 'Peças de veículos', CAT_DIR = 'Outros custos de veículos';
var CATD = [['Aluguel', 'fixa'], [CAT_FUNC, 'fixa'], ['Água', 'variavel'], ['Energia elétrica', 'variavel'], ['Internet e telefone', 'fixa'], ['Boletos', 'variavel'],
  ['Materiais e insumos', 'variavel'], ['Impostos e taxas', 'variavel'], ['Equipamentos e manutenção', 'variavel'], ['Outras despesas', 'variavel']];
var NOMES_CAT = CATD.map(function (c) { return c[0]; });
var ANTIGAS = { Folha: CAT_FUNC, 'Peças': 'Materiais e insumos', Operacional: 'Outras despesas', 'Serviços': 'Outras despesas' }; // só para exibir: o registro antigo não é alterado
var NATS = [['salario', 'Salário ou adiantamento'], ['extra', 'Extra (bônus, hora extra, 13º, férias…)']];
var RE_REC_FUNC = /Sal[áa]rio|Pagamento semanal|Adiantamento|B[ôo]nus|Premia|Horas extras/i;

/* ---------- utilidades ---------- */
function c2(v) { return Math.round((+v || 0) * 100) / 100; }
function ler(id) { // null = vazio; NaN = inválido; nunca converte vazio em zero
  var t = val(id); return t === '' ? null : valorBR(t);
}
function valorBR(t) { t = String(t).replace(/R\$|\s/g, ''); if (!/^-?[\d.,]+$/.test(t)) return NaN; if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.'); else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); return /^-?\d*\.?\d+$/.test(t.replace(/\.$/, '')) ? c2(t) : NaN; } // "1.234,56", "1234,56" e "1234.56"; "1.234" é mil duzentos e trinta e quatro
function txtV(v) { return v == null ? '' : (+v).toFixed(2).replace('.', ','); }
function ym(x) { return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); }
function mesD(m) { var p = m.split('-'); return new Date(+p[0], +p[1] - 1, 1); }
function somaMes(m, n) { var x = mesD(m); x.setMonth(x.getMonth() + n); return ym(x); }
function difMes(a, b) { var x = mesD(a), y = mesD(b); return (x.getFullYear() - y.getFullYear()) * 12 + x.getMonth() - y.getMonth(); }
function nomeMes(m) { var t = mesD(m).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''); return t + '/' + m.slice(0, 4); }
function diaNoMes(m, dia) { var x = mesD(m), ult = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); return new Date(x.getFullYear(), x.getMonth(), Math.min(dia, ult)); } // dia 31 em mês curto = último dia
function mesAtual() { return ym(HOJE); }
function base() { var b = V2R.fin = V2R.fin || {}; b.os = b.os || {}; b.rec = b.rec || []; b.cfg = b.cfg || {}; return b; }
function fo(o) { return ((V2R.fin || {}).os || {})[o.id] || null; }
function campo(o, k) { var f = fo(o), v = f ? f[k] : null; return v == null ? null : v; }
function getL(id) { return FIN.find(function (f) { return f.id === +id; }); }
function compDe(f) { return f.comp || ym(f.venc); }
function direta(f) { return f.t === 'p' && !!(f.os || f.direto); }
function catDe(f) { return f.varios ? (f.cat === 'Peças' ? CAT_PECA : CAT_DIR) : direta(f) ? (f.cat === 'Peças' ? CAT_PECA : CAT_DIR) : ANTIGAS[f.cat] || (NOMES_CAT.indexOf(f.cat) >= 0 ? f.cat : 'Outras despesas'); }
function tipoDe(f) { if (f.tipo) return f.tipo; var c = CATD.find(function (x) { return x[0] === catDe(f); }); return c ? c[1] : 'variavel'; }
function selMes(id, atual, ini, fim) { var h = ''; for (var i = fim; i >= ini; i--) { var m = somaMes(mesAtual(), i); h += '<option value="' + m + '"' + (m === atual ? ' selected' : '') + '>' + nomeMes(m) + '</option>'; } if (atual && h.indexOf('"' + atual + '"') < 0) h = '<option value="' + atual + '" selected>' + nomeMes(atual) + '</option>' + h; return '<select id="' + id + '">' + h + '</select>'; }
function ehSeg(o) { return o.origem && o.origem !== 'Particular'; }

/* ================= valores do veículo ================= */
function orcado(o) { return fo(o) && 'orcado' in fo(o) ? campo(o, 'orcado') : o.cobrado > 0 ? o.cobrado : null; } // valor lançado antes = valor orçado (não vira "aprovado" sozinho)
function aprovado(o) { return campo(o, 'aprovado'); }
// receita da oficina: aprovado menos as peças que a seguradora forneceu, só quando elas estão dentro do aprovado
function semValorSeg(o) { return ehSeg(o) && campo(o, 'pecasSeg') == null && campo(o, 'segIncl') !== 'nao' && o.pecas.some(function (p) { return p.origem === 'Seguradora'; }); } // há peças dela na lista, mas ninguém disse quanto valem
function receita(o) { var a = aprovado(o); if (a == null || semValorSeg(o)) return null; var p = campo(o, 'pecasSeg'); if (!p) return a; var i = campo(o, 'segIncl'); return i === 'sim' ? c2(a - p) : i === 'nao' ? a : null; }
function custoPecasOS(o) { return campo(o, 'custoPecas'); }
function retrabalhoOS(o) { var t = 0; (V2.retrab || []).forEach(function (r) { var c = (V2R.retrab || {})[r.id]; if (r.os === o.id && c && !c.jaNaOS) t += +c.valor || 0; }); return t; }
// custos lançados na versão anterior: a conta com categoria Peças já aparece como custo de peças, então não entra aqui de novo
function custosLeg(o) { var pecas = contasOS(o, true).filter(function (f) { return !f.comp; }).slice(); return c2(sum((o.custos || []).filter(function (c) { var i = pecas.findIndex(function (f) { return c2(f.valor) === c2(c.valor) && f.desc.indexOf(c.desc) === 0; }); if (i >= 0) { pecas.splice(i, 1); return false; } return true; }), function (c) { return c.valor; })); }
function outrosOS(o) { var v = campo(o, 'outros'); return c2((v == null ? custosLeg(o) : v) + retrabalhoOS(o)); }
function custosOS(o) { return c2((custoPecasOS(o) || 0) + outrosOS(o)); } // custos conhecidos
function devolvidoOS(o) { return c2(sum(CAIXA.filter(function (c) { return c.nat === 'devol' && c.os === o.id; }), function (c) { return c.valor; })); }
function recebidoOS(o) { return c2(Math.max(o.recebido || 0, sum(FIN.filter(function (f) { return f.t === 'r' && f.pag && f.os === o.id; }), function (f) { return f.valor; })) - devolvidoOS(o)); }
function pendenteOS(o) { var r = receita(o); return r == null ? null : c2(Math.max(0, r - recebidoOS(o))); }
function contasOS(o, peca, menos) { return FIN.filter(function (f) { return f !== menos && f.t === 'p' && f.os === o.id && (f.cat === 'Peças') === peca; }); }
function sugestaoPecas(o, menos) { return c2(Math.max(sum(o.pecas.filter(function (p) { return p.origem === 'Oficina'; }), function (p) { return p.qtd * p.custo; }), sum(contasOS(o, true, menos), function (f) { return f.valor; }))); }
// o que falta para o lucro do veículo poder ser calculado (bloq) e o que só merece conferência
function faltas(o) {
  var l = [], p = campo(o, 'pecasSeg');
  if (aprovado(o) == null) l.push({ bloq: 1, t: 'valor aprovado não informado' });
  if (p > 0 && ['sim', 'nao'].indexOf(campo(o, 'segIncl')) < 0) l.push({ bloq: 1, t: 'falta dizer se as peças da seguradora estão dentro do valor aprovado' });
  if (semValorSeg(o)) l.push({ bloq: 1, t: 'há peças da seguradora na lista: informe o valor delas ou marque que são à parte' });
  if (custoPecasOS(o) == null) l.push({ bloq: 1, t: 'custo das peças não informado' });
  (V2.agParc || []).forEach(function (g) { var v = (V2R.parc || {})[g.id]; if (g.os === o.id && g.situ === 'feito' && !(v && (v.fin || v.zero))) l.push({ bloq: 1, t: v && v.valor ? 'serviço de parceiro (' + brl(v.valor) + ') ainda não lançado' : 'serviço de parceiro sem valor' }); });
  if (custoPecasOS(o) != null && sugestaoPecas(o) > custoPecasOS(o) + 0.009) l.push({ t: 'as peças já registradas neste veículo somam ' + brl(sugestaoPecas(o)) + ', mais que o custo informado' });
  if (campo(o, 'outros') != null && sum(contasOS(o, false), function (f) { return f.valor; }) > campo(o, 'outros') + 0.009) l.push({ t: 'as contas ligadas somam mais que os outros custos informados' });
  if (campo(o, 'outros') == null) { var lg = c2(sum(contasOS(o, false).filter(function (f) { return f.comp; }), function (f) { return f.valor; })); if (lg > 0) l.push({ bloq: 1, t: 'há ' + brl(lg) + ' em contas ligadas, mas “Outros custos” está vazio' }); }
  if (entregue(o) && campo(o, 'fat') === 'nao') l.push({ t: 'veículo entregue e ainda não faturado' });
  if (receita(o) != null && recebidoOS(o) > receita(o) + 0.009) l.push({ t: 'recebido maior que a receita do veículo' });
  return l;
}
function completo(o) { return !faltas(o).some(function (x) { return x.bloq; }); }
function lucroOS(o) { return completo(o) ? c2(receita(o) - custosOS(o)) : null; }
function margemDe(l, r) { return l == null || !(r > 0) ? null : l / r * 100; }
function entregue(o) { return et(o) === 10 && !recusada(o); }
// quando o veículo conta como faturado: na entrega (automático), numa data informada, ou ainda não
function dataFat(o) { if (recusada(o)) return null; var m = campo(o, 'fat'); if (m === 'nao') return null; var d = m === 'data' ? campo(o, 'fatDt') : entregue(o) ? o.entregue : null; return d ? new Date(d) : null; }
function faturado(o) { return !!dataFat(o); }
function situFin(o) {
  if (recusada(o)) return ['Cancelado', 'mut']; if (aprovado(o) == null) return ['Sem aprovação', 'mut']; var rec = receita(o), pago = recebidoOS(o);
  if (rec != null && pago >= rec - 0.009 && faturado(o)) return ['Quitado', 'ok'];
  if (faturado(o)) return pago > 0 ? ['Recebido em parte', 'warn'] : ['Faturado, a receber', 'warn'];
  if (pago > 0) return ['Adiantado', 'ok'];
  return entregue(o) ? ['A faturar', 'bad'] : ['Não faturado', 'mut'];
}
function bFin(o) { var x = situFin(o); return '<span class="b ' + x[1] + '">' + x[0] + '</span>'; }

/* ================= período ================= */
var per = { t: 'mes', m: null, a: null, ini: null, fim: null };
function intervalo(p) {
  p = p || per; var a, b;
  if (p.t === 'ano') { var y = +(p.a || HOJE.getFullYear()); a = new Date(y, 0, 1); b = new Date(y + 1, 0, 1); }
  else if (p.t === 'per' && p.ini && p.fim) { a = new Date(p.ini); b = new Date(p.fim); b.setDate(b.getDate() + 1); }
  else { a = mesD(p.m || mesAtual()); b = mesD(somaMes(ym(a), 1)); }
  var ms = [], m = ym(a), ult = ym(new Date(b - 1)); while (m <= ult && ms.length < 120) { ms.push(m); m = somaMes(m, 1); }
  var inteiro = {}; ms.forEach(function (k) { inteiro[k] = mesD(k) >= a && mesD(somaMes(k, 1)) <= b; });
  return { ini: a, fim: b, meses: ms, inteiro: inteiro, quebrado: ms.some(function (k) { return !inteiro[k]; }), rot: p.t === 'ano' ? String(a.getFullYear()) : p.t === 'per' && p.ini && p.fim ? fd(p.ini) + ' a ' + fd(p.fim) : nomeMes(ym(a)) };
}
function dentro(x, I) { if (!x) return false; x = new Date(x); return x >= I.ini && x < I.fim; }
function compNo(f, I) { var m = compDe(f); return m in I.inteiro && (I.inteiro[m] || dentro(f.venc, I)); } // mês cortado pelo período: vale o vencimento
function inicioDados() { var l = FIN.map(compDe).concat(OS.map(dataFat).filter(Boolean).map(ym)).sort(); return l[0] || mesAtual(); }

/* ================= apuração ================= */
function semSalario(m) { return daFolha(m).filter(function (f) { return !(f.salario > 0) && !f.semSalario && !FIN.some(function (x) { return x.func === f.id && compDe(x) === m; }); }); }
function folhaInteira(m) { return FIN.some(function (f) { return f.t === 'p' && !direta(f) && catDe(f) === CAT_FUNC && !f.func && compDe(f) === m; }); }
function custoRec(o) { return c2((custoPecasOS(o) == null ? sugestaoPecas(o) : custoPecasOS(o)) + outrosOS(o)); } // recusado: o que já foi gasto é perda
function folhaFaltando(m) { // funcionários com salário cadastrado e sem salário lançado no mês
  if (folhaInteira(m)) return []; // folha lançada em um valor só
  return daFolha(m).filter(function (f) { return f.salario > 0 && !FIN.some(function (x) { return x.func === f.id && x.nat === 'salario' && compDe(x) === m; }); });
}
function saiu(c) { return c.tipo !== 'e' && c.tipo !== 't'; } // transferência entre contas não muda o total
function apurar(p) {
  var I = intervalo(p), R = { I: I }, at = mesAtual(), veio = function (m) { return I.meses.length === 1 || m <= at; }; // no ano em curso, os meses que ainda não chegaram ficam de fora
  R.ent = OS.filter(function (o) { return dentro(dataFat(o), I); }); // veículos FATURADOS no período
  R.avulsas = FIN.filter(function (f) { return f.t === 'r' && !f.os && dentro(f.venc, I) && veio(ym(f.venc)); });
  R.fat = c2(sum(R.ent, receita) + sum(R.avulsas, function (f) { return f.valor; }));
  R.perd = OS.filter(function (o) { return recusada(o) && custoRec(o) > 0 && dentro(o.saida || o.comercial.dt, I); }); R.vPerd = c2(sum(R.perd, custoRec));
  R.semReceita = R.ent.filter(function (o) { return receita(o) == null; });
  R.completos = R.ent.filter(completo);
  R.pecas = c2(sum(R.ent, custoPecasOS)); R.outros = c2(sum(R.ent, outrosOS) + R.vPerd);
  R.bruto = c2(sum(R.completos, lucroOS) - R.vPerd + sum(R.avulsas, function (f) { return f.valor; }));
  R.brutoOk = R.completos.length === R.ent.length;
  R.desp = FIN.filter(function (f) { return f.t === 'p' && !direta(f) && compNo(f, I); }); R.futuras = R.desp.filter(function (f) { return !veio(compDe(f)); }); R.desp = R.desp.filter(function (f) { return veio(compDe(f)); });
  R.fixas = R.desp.filter(function (f) { return tipoDe(f) === 'fixa'; }); R.vars = R.desp.filter(function (f) { return tipoDe(f) !== 'fixa'; });
  R.vDesp = c2(sum(R.desp, function (f) { return f.valor; }));
  R.pend = R.ent.filter(function (o) { return !completo(o); }).map(function (o) { return { os: o.id, t: 'OS ' + o.id + ' · ' + o.veiculo + ': ' + faltas(o).filter(function (x) { return x.bloq; }).map(function (x) { return x.t; }).join('; ') }; });
  R.desp.filter(function (f) { return f.semValor; }).forEach(function (f) { R.pend.push({ fin: f.id, t: f.desc + ' (' + nomeMes(compDe(f)) + '): valor ainda não informado' }); });
  var prim = inicioDados();
  I.meses.filter(function (m) { return m >= prim && m <= at; }).forEach(function (m) {
    if (!FIN.some(function (f) { return f.t === 'p' && !direta(f) && compDe(f) === m; })) R.pend.push({ go: 'contas', m: m, t: 'Nenhuma despesa lançada em ' + nomeMes(m) });
    var ff = folhaFaltando(m); if (ff.length) R.pend.push({ go: 'folha', m: m, t: 'Folha de ' + nomeMes(m) + ': ' + plural(ff.length, 'funcionário sem salário lançado', 'funcionários sem salário lançado') });
    var ss = folhaInteira(m) ? [] : semSalario(m); if (ss.length) R.pend.push({ go: 'folha', m: m, t: nomeMes(m) + ': ' + plural(ss.length, 'funcionário sem salário cadastrado', 'funcionários sem salário cadastrado') });
  });
  OS.forEach(function (o) { if (entregue(o) && !o.entregue && !campo(o, 'fat')) R.pend.push({ os: o.id, t: 'OS ' + o.id + ' · ' + o.veiculo + ': entregue sem data, não entra em nenhum mês' }); });
  if (I.quebrado) R.pend.push({ t: 'O período corta um mês ao meio. Salário, aluguel e outras contas mensais não se dividem por dia: para o lucro líquido, use meses inteiros' });
  if (I.meses[0] > at) R.pend.push({ t: 'Este mês ainda não começou' });
  R.ok = !R.pend.length;
  R.liq = c2(R.bruto - R.vDesp); R.margem = R.ok ? margemDe(R.liq, R.fat) : null; R.margemB = R.brutoOk ? margemDe(R.bruto, R.fat) : null;
  R.receb = FIN.filter(function (f) { return f.t === 'r' && dentro(f.pag, I); }); R.pagos = FIN.filter(function (f) { return f.t === 'p' && dentro(f.pag, I); });
  R.caixa = CAIXA.filter(function (c) { return dentro(c.dt, I); });
  R.vReceb = c2(sum(R.receb, function (f) { return f.valor; })); R.vPagos = c2(sum(R.pagos, function (f) { return f.valor; }));
  R.vEntr = c2(R.vReceb + sum(R.caixa, function (c) { return c.tipo === 'e' ? c.valor : 0; })); R.vSai = c2(R.vPagos + sum(R.caixa, function (c) { return saiu(c) ? c.valor : 0; }));
  R.env = OS.filter(function (o) { return orcado(o) != null && dentro((o.seg && o.seg.envio) || o.entrada || o.cadastro, I); });
  R.apr = OS.filter(function (o) { return aprovado(o) != null && !recusada(o) && dentro(campo(o, 'aprovDt'), I); });
  return R;
}
// posição de hoje (não depende do período). Cada valor a receber aparece uma vez: pelo saldo do veículo entregue OU pelo lançamento
function aReceber() {
  var l = [], sem = [];
  OS.filter(function (o) { return !recusada(o); }).forEach(function (o) {
    if (entregue(o) || faturado(o)) { var s = pendenteOS(o); if (s == null) sem.push(o); else if (s > 0) l.push({ o: o, v: s }); }
    else { var p = FIN.filter(function (f) { return f.t === 'r' && !f.pag && f.os === o.id; }), s2 = pendenteOS(o), t = sum(p, function (f) { return f.valor; }); if (t) l.push({ o: o, v: c2(s2 == null ? t : Math.min(t, s2)), prev: 1 }); }
  });
  FIN.forEach(function (f) { if (f.t === 'r' && !f.pag && !f.os) l.push({ f: f, v: f.valor }); });
  l = l.filter(function (x) { return x.v > 0; }); return { l: l, sem: sem, v: c2(sum(l, function (x) { return x.v; })) };
}
function aPagar() { var l = FIN.filter(function (f) { return f.t === 'p' && !f.pag; }); return { l: l, v: c2(sum(l, function (f) { return f.valor; })), venc: l.filter(function (f) { return f.venc < HOJE; }) }; }
function pendGerais() { // todas as pendências, sem depender do período
  var l = OS.filter(function (o) { return (faturado(o) && !completo(o)) || (entregue(o) && !o.entregue && !campo(o, 'fat')); }), a = OS.filter(function (o) { return !faturado(o) && !recusada(o) && !completo(o) && l.indexOf(o) < 0; });
  return { ent: l, and: a, conf: OS.filter(function (o) { return !recusada(o) && faltas(o).some(function (x) { return !x.bloq; }); }), semV: FIN.filter(function (f) { return f.semValor && !f.pag; }) };
}

/* ================= de onde vem cada número ================= */
function linhaOS(o, v, sub) { return { v: v, t: 'OS ' + o.id + ' · ' + o.veiculo, s: (sub ? sub + ' · ' : '') + o.cliente, on: 'finIrOS(' + o.id + ')' }; }
function linhaF(f) { return { v: f.valor, sem: f.semValor, t: f.desc, s: catF(f) + (f.parte && f.parte !== '—' ? ' · ' + f.parte : '') + ' · ' + (f.pag ? (f.t === 'r' ? 'recebido' : 'pago') + ' em ' + fd(f.pag) : 'vence em ' + fd(f.venc)), on: f.t === 'p' ? 'dlgDespesa(' + f.id + ')' : f.os ? 'finIrOS(' + f.os + ')' : 'dlgReceita(' + f.id + ')' }; }
function linhaC(c) { return { v: c.valor, t: c.desc, s: fd(c.dt), on: c.id ? "dlgMovVer('" + c.id + "')" : null }; }
function catF(f) { return f.t === 'p' ? catDe(f) : f.os ? 'OS ' + f.os : 'Receita avulsa'; }
function fonte(k) {
  var R = apurar(), r = R.I.rot, perda = function (o) { return linhaOS(o, -custoRec(o), 'orçamento recusado: custo já gasto'); }, neg = function (l) { l.forEach(function (x) { x.v = -x.v; }); return l; };
  if (k.indexOf('cat:') === 0) { var c = k.slice(4); return { t: c + ' · ' + r, e: 'Despesas desta categoria, pelo mês de competência.', l: R.desp.filter(function (f) { return catDe(f) === c; }).map(linhaF) }; }
  if (k.indexOf('pg:') === 0) { var q = k.slice(3), x = prazos()[q]; return { t: NOME_PRAZO[q], e: 'Contas em aberto, incluindo as já vencidas.', l: x.l.map(linhaF).concat(x.sal.map(linhaSal)) }; }
  if (k.indexOf('prev:') === 0) { var P = previsao(+k.slice(5)); return { t: 'Previsão para ' + P.n + ' dias', e: 'Saldo de hoje, mais o que há previsto a receber, menos o que vence (incluindo vencidas). É estimativa.', l: (P.saldo.v == null ? [] : [{ v: P.saldo.v, t: 'Dinheiro disponível hoje', s: P.saldo.inf ? 'saldo conferido' : 'calculado pelos lançamentos' }]).concat(P.rec.map(function (x) { return linhaPrev(x, 1); }), neg(P.pag.map(linhaF)), neg(P.sal.map(linhaSal))) }; }
  switch (k) {
    case 'afat': var AF = OS.filter(function (o) { return entregue(o) && !faturado(o); }); return { t: 'Entregues, a faturar', e: 'Veículos entregues que você marcou como ainda não faturados.', l: AF.map(function (o) { var y = linhaOS(o, receita(o) || 0); y.sem = receita(o) == null; return y; }) };
    case 'adiant': return { t: 'Recebido antes de faturar', e: 'Dinheiro que já entrou de veículos ainda não faturados. Está no caixa, mas não no faturamento.', l: OS.filter(function (o) { return !recusada(o) && !faturado(o) && recebidoOS(o) > 0; }).map(function (o) { return linhaOS(o, recebidoOS(o)); }) };
    case 'env': return { t: 'Orçamentos enviados · ' + r, e: 'Valor total dos orçamentos, pela data de envio à seguradora ou de entrada do veículo. É proposta, não é faturamento.', l: R.env.map(function (o) { return linhaOS(o, orcado(o), recusada(o) ? 'recusado' : aprovado(o) != null ? 'aprovado' : 'sem aprovação registrada'); }) };
    case 'apr': return { t: 'Orçamentos aprovados · ' + r, e: 'Valor aprovado, pela data da aprovação. Só vira faturamento quando o veículo é faturado.', l: R.apr.map(function (o) { return linhaOS(o, aprovado(o), 'aprovado em ' + fd(new Date(campo(o, 'aprovDt')))); }) };
    case 'fat': return { t: 'Faturamento efetivo · ' + r, e: 'Receita dos veículos faturados no período (valor aprovado, sem as peças fornecidas pela seguradora) mais as receitas avulsas.', l: R.ent.map(function (o) { var x = linhaOS(o, receita(o) || 0, 'faturado em ' + fd(dataFat(o))); x.sem = receita(o) == null; return x; }).concat(R.avulsas.map(linhaF)) };
    case 'pecas': return { t: 'Peças compradas pela oficina · ' + r, e: 'Custo total de peças informado nos veículos faturados no período.', l: R.ent.map(function (o) { var x = linhaOS(o, custoPecasOS(o) || 0); x.sem = custoPecasOS(o) == null; return x; }) };
    case 'outros': return { t: 'Outros custos diretos · ' + r, e: 'Guincho, terceiros e retrabalho dos veículos faturados no período.', l: R.ent.filter(outrosOS).map(function (o) { return linhaOS(o, outrosOS(o)); }).concat(R.perd.map(function (o) { return linhaOS(o, custoRec(o), 'recusado, já gasto'); })) };
    case 'bruto': return { t: 'Lucro bruto · ' + r, e: 'Receita menos os custos diretos de cada veículo faturado. Veículos com informação faltando não entram na soma.', l: R.ent.map(function (o) { var x = linhaOS(o, lucroOS(o) || 0); x.sem = lucroOS(o) == null; return x; }).concat(R.avulsas.map(linhaF), R.perd.map(perda)) };
    case 'fixas': return { t: 'Despesas fixas · ' + r, e: 'Pelo mês de competência, pagas ou não.', l: R.fixas.map(linhaF) };
    case 'vars': return { t: 'Despesas variáveis · ' + r, e: 'Pelo mês de competência, pagas ou não.', l: R.vars.map(linhaF) };
    case 'desp': return { t: 'Despesas da oficina · ' + r, e: 'Pelo mês de competência, pagas ou não. Contas ligadas a veículos não entram aqui: já estão no custo do veículo.', l: R.desp.map(linhaF) };
    case 'liq': return { t: 'Lucro líquido estimado · ' + r, e: 'Lucro bruto menos as despesas e impostos do período.', l: [{ v: R.bruto, t: 'Lucro bruto', s: R.brutoOk ? 'todos os veículos apurados' : R.completos.length + ' de ' + R.ent.length + ' veículos apurados', on: "finFonte('bruto')" }].concat(R.fixas.length ? neg([{ v: sum(R.fixas, function (f) { return f.valor; }), t: 'Despesas fixas', s: plural(R.fixas.length, 'lançamento', 'lançamentos'), on: "finFonte('fixas')" }]) : [], R.vars.length ? neg([{ v: sum(R.vars, function (f) { return f.valor; }), t: 'Despesas variáveis e impostos', s: plural(R.vars.length, 'lançamento', 'lançamentos'), on: "finFonte('vars')" }]) : []), pend: R.pend };
    case 'receb': return { t: 'Recebido · ' + r, e: 'Dinheiro que entrou, pela data do recebimento.', l: R.receb.map(linhaF) };
    case 'pagos': return { t: 'Pago · ' + r, e: 'Dinheiro que saiu, pela data do pagamento. Inclui as contas de veículos.', l: R.pagos.map(linhaF) };
    case 'entr': return { t: 'Entradas · ' + r, e: 'Todo dinheiro que entrou no período.', l: R.receb.map(linhaF).concat(R.caixa.filter(function (c) { return c.tipo === 'e'; }).map(linhaC)) };
    case 'sai': return { t: 'Saídas · ' + r, e: 'Todo dinheiro que saiu no período.', l: R.pagos.map(linhaF).concat(R.caixa.filter(saiu).map(linhaC)) };
    case 'vence': return { t: 'Ainda vence · ' + r, e: 'Contas com vencimento no período que não foram pagas.', l: aPagar().l.filter(function (f) { return dentro(f.venc, R.I); }).map(linhaF) };
    case 'saldo': return { t: 'Resultado de caixa · ' + r, e: 'Entradas menos saídas de dinheiro no período.' + (R.caixa.length ? ' Aportes, retiradas, devoluções e movimentos antigos do caixa entram aqui, mas não no faturamento nem no lucro.' : ''), l: R.receb.map(linhaF).concat(R.caixa.filter(function (c) { return c.tipo === 'e'; }).map(linhaC), neg(R.pagos.map(linhaF)), neg(R.caixa.filter(saiu).map(linhaC))) };
    case 'areceber': var A = aReceber(); return { t: 'Contas a receber hoje', e: 'Saldo dos veículos entregues ou faturados, parcelas previstas e receitas avulsas em aberto.', l: A.l.map(function (x) { return x.o ? linhaOS(x.o, x.v, x.prev ? 'parcela prevista, veículo na oficina' : faturado(x.o) ? 'faturado em ' + fd(dataFat(x.o)) : 'entregue, ainda não faturado') : linhaF(x.f); }).concat(A.sem.map(function (o) { var x = linhaOS(o, 0, 'entregue'); x.sem = 1; return x; })) };
    case 'apagar': return { t: 'Contas a pagar hoje', e: 'Tudo que ainda não foi pago, de qualquer mês.', l: aPagar().l.slice().sort(function (a, b) { return a.venc - b.venc; }).map(linhaF) };
    case 'pend': return { t: 'O que falta para apurar · ' + r, e: 'Complete estas informações para o lucro ser calculado. Nada é preenchido automaticamente.', l: [], pend: R.pend };
  }
}
function subSaldo(R) { var x = c2(R.vEntr - R.vReceb - (R.vSai - R.vPagos)); return x ? 'recebidos − pagos ' + (x < 0 ? '− ' : '+ ') + brl(Math.abs(x)) + ' de aportes, retiradas e caixa' : 'entradas − saídas'; }
window.finFonte = function (k) {
  var F = fonte(k); if (!F) return;
  var tot = sum(F.l, function (x) { return x.v; });
  showDlg(esc(F.t), '<p class="sm mu" style="margin-top:0">' + F.e + '</p>' + (F.pend && F.pend.length ? listaPend(F.pend) : '') +
    (F.l.length ? '<div class="flista">' + F.l.map(function (x) { return '<button type="button"' + (x.on ? ' onclick="' + x.on + '"' : ' disabled') + '><span><b>' + esc(x.t) + '</b><small>' + esc(x.s) + '</small></span><span class="fv">' + (x.sem ? '<span class="b warn">não informado</span>' : brl(x.v)) + '</span></button>'; }).join('') + '</div><div class="ftot"><span>Total</span><b id="fonteTot" data-v="' + c2(tot) + '">' + brl(tot) + '</b></div>' : k === 'pend' ? (F.pend.length ? '' : N.vazio('Nenhuma pendência neste período.')) : N.vazio('Nenhum registro neste período.')), '');
  var b = $('dlgBox').querySelector('.mf .btn'); if (b) b.textContent = 'Fechar';
};
function listaPend(l) { return '<div class="fpend">' + l.map(function (p) { return !(p.os || p.fin || p.go) ? '<div class="al warn" style="margin:0"><span>' + esc(p.t) + '</span></div>' : '<button type="button" onclick="' + (p.os ? 'dlgOrc(' + p.os + ')' : p.fin ? 'dlgDespesa(' + p.fin + ')' : "finIrDesp('" + p.go + "','" + p.m + "')") + '"><span>' + esc(p.t) + '</span><b>Preencher</b></button>'; }).join('') + '</div>'; }
window.finIrOS = function (id) { closeDlg(); openOS(id); };
window.finIrDesp = function (aba, m) { closeDlg(); closeModal(); despTab = aba; if (m) despM = folhaM = m; nav('despesas'); };

/* ================= painel (dashboard e Financeiro) ================= */
function fk(l, v, cls, sub, k) { return '<div class="kpi ' + (cls || '') + '" role="button" tabindex="0" data-k="' + k + '" onclick="finFonte(\'' + k + '\')"><div class="kl">' + l + '</div><div class="kv">' + v + '</div><div class="ks">' + (sub || '&nbsp;') + '</div></div>'; }
function filtroPer() {
  var t = per.t, anos = []; for (var y = HOJE.getFullYear() + 1; y >= Math.min(HOJE.getFullYear() - 1, +inicioDados().slice(0, 4)); y--) anos.push(y);
  return '<div class="filters fper"><div class="seg" role="group" aria-label="Período">' + [['mes', 'Mês'], ['ano', 'Ano'], ['per', 'Período']].map(function (x) { return '<button type="button" class="' + (t === x[0] ? 'on' : '') + '" aria-pressed="' + (t === x[0]) + '" onclick="finPer(\'' + x[0] + '\')">' + x[1] + '</button>'; }).join('') + '</div>' +
    (t === 'mes' ? '<div class="row passo"><button type="button" class="btn sm" aria-label="Mês anterior" onclick="finMes(-1)">‹</button>' + selMes('fp_m', per.m || mesAtual(), -24, 1).replace('<select', '<select aria-label="Mês" onchange="finPerV(this.value)"') + '<button type="button" class="btn sm" aria-label="Próximo mês" onclick="finMes(1)">›</button></div>' :
     t === 'ano' ? '<select aria-label="Ano" onchange="finPerV(this.value)">' + anos.map(function (y) { return '<option' + (y === +(per.a || HOJE.getFullYear()) ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select>' :
     '<div class="row passo"><input type="date" class="inp" id="fp_i" aria-label="De" value="' + (per.ini ? isoD(per.ini) : '') + '"><input type="date" class="inp" id="fp_f" aria-label="Até" value="' + (per.fim ? isoD(per.fim) : '') + '"><button type="button" class="btn sm p" onclick="finPerD()">Aplicar</button></div>') + '</div>';
}
window.finPer = function (t) { if (t === 'per' && !per.ini) { per.ini = mesD(mesAtual()); per.fim = diaNoMes(mesAtual(), 31); } per.t = t; render(); };
window.finPerV = function (v) { if (per.t === 'mes') per.m = v; else per.a = +v; render(); };
window.finMes = function (n) { per.m = somaMes(per.m || mesAtual(), n); render(); };
window.finPerD = function () { var a = parseD(val('fp_i')), b = parseD(val('fp_f')); if (!a || !b) return toast('Informe as duas datas', 1); if (b < a) return toast('A data final é antes da inicial', 1); per.ini = a; per.fim = b; render(); };
window.finVerMes = function (m) { per.t = 'mes'; per.m = m; render(); };
function mesesGrafico() { var I = intervalo(); if (per.t === 'mes') { var l = []; for (var i = 5; i >= 0; i--) l.push(somaMes(I.meses[0], -i)); return l; } return I.meses.slice(-24); }
// barras por mês; null = "a apurar" (contorno tracejado, nunca zero)
function grafico(ms, ser) {
  var max = 1; ser.forEach(function (s) { s.v.forEach(function (x) { if (x != null) max = Math.max(max, Math.abs(x)); }); });
  return '<div class="vc fvc" style="--n:' + ms.length + '">' + ms.map(function (m, i) {
    return '<button type="button" class="vcol" onclick="finVerMes(\'' + m + '\')" aria-label="' + esc(nomeMes(m) + ': ' + ser.map(function (s) { return s.l + ' ' + (s.v[i] == null ? 'a apurar' : brl(s.v[i])); }).join(', ')) + '"><div class="vb">' + ser.map(function (s) { var x = s.v[i];
      return x == null ? '<i class="nd" title="' + s.l + ': a apurar" style="height:22%"></i>' : '<i class="' + (x < 0 ? 'c4' : s.c) + '" title="' + s.l + ': ' + brl(x) + '" style="height:' + Math.max(1.5, Math.abs(x) / max * 92) + '%"></i>'; }).join('') + '</div><b>' + nomeMes(m).slice(0, 3) + (ms.length > 12 || m.slice(5) === '01' ? '/' + m.slice(2, 4) : '') + '</b></button>'; }).join('') + '</div>' +
    '<div class="lg">' + ser.map(function (s) { return '<span><i class="' + s.c + '"></i>' + s.l + '</span>'; }).join('') + (ser.some(function (s) { return s.v.some(function (x) { return x == null; }); }) ? '<span><i class="nd"></i>A apurar</span>' : '') + '</div>';
}
function tabelaMes(ms, ser) { return '<details class="ftab"><summary class="sm">Ver os números</summary><div class="tw sm"><table><thead><tr><th>Mês</th>' + ser.map(function (s) { return '<th class="n">' + s.l + '</th>'; }).join('') + '</tr></thead><tbody>' + ms.map(function (m, i) { return '<tr><td class="nw">' + nomeMes(m) + '</td>' + ser.map(function (s) { return '<td class="n">' + (s.v[i] == null ? 'a apurar' : brl(s.v[i])) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></details>'; }
function avisoPend(R) { return R.pend.length ? '<div class="al warn go" role="button" tabindex="0" onclick="finFonte(\'pend\')"><span><b>O lucro deste período ainda não foi completamente apurado.</b> ' + plural(R.pend.length, 'informação pendente', 'informações pendentes') + '. Toque para ver e preencher.</span></div>' : ''; }
window.finPainel = function () {
  var R = apurar(), A = aReceber(), P = aPagar(), so = function (v) { return 'até agora ' + brl(v); };
  var h = '<h2 class="sec" id="secFin">Financeiro</h2>' + filtroPer() + avisoPend(R) + (R.futuras.length ? N.nota('Meses que ainda não chegaram ficam de fora: ' + brl(sum(R.futuras, function (f) { return f.valor; })) + ' em despesas futuras.') : '') + (R.I.quebrado ? N.nota('O período corta um mês ao meio: nesse mês entram só as despesas com vencimento dentro das datas escolhidas.') : '');
  h += '<h3 class="fgr">Resultado <small>competência: conta no faturamento (por padrão, na entrega)</small></h3><div class="kpis">' +
    fk('Faturamento efetivo', brl(R.fat), '', plural(R.ent.length, 'veículo faturado', 'veículos faturados') + (R.avulsas.length ? ' + ' + plural(R.avulsas.length, 'avulsa', 'avulsas') : '') + (R.semReceita.length ? ' · ' + R.semReceita.length + ' sem valor' : ''), 'fat') +
    fk('Peças compradas pela oficina', brl(R.pecas), 'mut', 'custo dos veículos faturados', 'pecas') + fk('Outros custos diretos', brl(R.outros), 'mut', 'guincho, terceiros, retrabalho', 'outros') +
    fk('Lucro bruto', R.brutoOk ? brl(R.bruto) : 'A apurar', R.brutoOk ? (R.bruto >= 0 ? 'ok' : 'bad') : 'warn', R.brutoOk ? (R.margemB == null ? 'receita − custos diretos' : 'margem bruta ' + pct(R.margemB)) : R.completos.length + ' de ' + R.ent.length + ' veículos · ' + so(R.bruto), 'bruto') +
    fk('Despesas fixas', brl(sum(R.fixas, function (f) { return f.valor; })), 'mut', plural(R.fixas.length, 'lançamento', 'lançamentos'), 'fixas') + fk('Despesas variáveis', brl(sum(R.vars, function (f) { return f.valor; })), 'mut', 'inclui impostos', 'vars') +
    fk('Lucro líquido estimado', R.ok ? brl(R.liq) : 'A apurar', R.ok ? (R.liq >= 0 ? 'ok' : 'bad') : 'warn', R.ok ? 'lucro bruto − despesas' : so(R.liq), 'liq') +
    fk('Margem de lucro', R.margem == null ? '—' : pct(R.margem), R.margem == null ? 'warn' : R.margem >= 0 ? 'ok' : 'bad', R.ok ? (R.margem == null ? 'sem faturamento no período' : 'líquido ÷ faturamento') : 'depende das pendências', 'liq') + '</div>';
  h += '<h3 class="fgr">Caixa <small>conta na data do pagamento</small></h3><div class="kpis">' + fk('Valores recebidos', brl(R.vReceb), 'ok', plural(R.receb.length, 'recebimento', 'recebimentos'), 'receb') + fk('Valores pagos', brl(R.vPagos), 'mut', plural(R.pagos.length, 'pagamento', 'pagamentos'), 'pagos') +
    fk('Resultado de caixa', brl(R.vEntr - R.vSai), R.vEntr >= R.vSai ? 'ok' : 'bad', subSaldo(R), 'saldo') + '</div>';
  h += '<h3 class="fgr">Orçamentos e contas em aberto</h3><div class="kpis">' + fk('Orçamentos enviados', brl(sum(R.env, orcado)), '', plural(R.env.length, 'orçamento', 'orçamentos') + ' no período', 'env') + fk('Orçamentos aprovados', brl(sum(R.apr, aprovado)), '', plural(R.apr.length, 'aprovado', 'aprovados') + ' no período', 'apr') +
    fk('Contas a receber', brl(A.v), '', 'hoje' + (A.sem.length ? ' · ' + A.sem.length + ' sem valor' : ''), 'areceber') + fk('Contas a pagar', brl(P.v), P.venc.length ? 'bad' : 'warn', P.venc.length ? plural(P.venc.length, 'vencida', 'vencidas') : 'nenhuma vencida', 'apagar') +
    fk('Entregues, a faturar', brl(sum(OS.filter(function (o) { return entregue(o) && !faturado(o); }), receita)), 'warn', 'ver veículos', 'afat') + fk('Recebido antes de faturar', brl(sum(OS.filter(function (o) { return !recusada(o) && !faturado(o); }), recebidoOS)), 'mut', 'no caixa, ainda não é faturamento', 'adiant') + '</div>' + blocoPrevisao();
  var ms = mesesGrafico(), rs = ms.map(function (m) { return apurar({ t: 'mes', m: m }); });
  var s1 = [{ l: 'Faturamento', c: 'c1', v: rs.map(function (r) { return r.fat; }) }, { l: 'Despesas', c: 'c2', v: rs.map(function (r) { return r.vDesp; }) }, { l: 'Lucro líquido', c: 'c3', v: rs.map(function (r) { return r.ok ? r.liq : null; }) }];
  var s2 = [{ l: 'Entradas', c: 'c1', v: rs.map(function (r) { return r.vEntr; }) }, { l: 'Saídas', c: 'c2', v: rs.map(function (r) { return r.vSai; }) }];
  h += '<div class="grid g2 mt"><div class="card"><h2>Faturamento, despesas e lucro</h2>' + grafico(ms, s1) + tabelaMes(ms, s1) + '</div><div class="card"><h2>Fluxo de caixa</h2>' + grafico(ms, s2) + tabelaMes(ms, s2) + '</div>';
  var cats = NOMES_CAT.concat([CAT_PECA, CAT_DIR]).map(function (c) { return { l: c, v: sum(R.desp.filter(function (f) { return catDe(f) === c; }), function (f) { return f.valor; }) }; }).filter(function (x) { return x.v > 0; }).sort(function (a, b) { return b.v - a.v; });
  h += '<div class="card"><h2>Despesas por categoria · ' + R.I.rot + '</h2>' + (cats.length ? '<div class="fcat">' + cats.map(function (c) { return '<button type="button" onclick="finFonte(\'cat:' + c.l + '\')"><span>' + c.l + '</span><span class="bar"><i style="width:' + (c.v / cats[0].v * 100) + '%"></i></span><b>' + brl(c.v) + '</b><small>' + pct(c.v / R.vDesp * 100) + '</small></button>'; }).join('') + '</div>' : N.vazio('Nenhuma despesa neste período.', '<button class="btn sm p" onclick="dlgDespesa()">+ Despesa</button>')) + '</div>';
  h += '<div class="card"><h2>Lucro por seguradora · ' + R.I.rot + '</h2>' + porSegHtml(R.ent) + '<p style="margin:10px 0 0"><a href="#" onclick="finTab=\'lucro\';nav(\'fin\');return false">Ver a rentabilidade de cada veículo</a></p></div></div>';
  return h;
};
function porSeg(l) {
  var g = {}; l.forEach(function (o) { var k = ehSeg(o) ? o.origem : 'Particular', x = g[k] = g[k] || { n: 0, ok: 0, r: 0, c: 0, l: 0, rl: 0 }; x.n++; x.r += receita(o) || 0; x.c += custosOS(o); if (completo(o)) { x.ok++; x.l += lucroOS(o); x.rl += receita(o); } });
  return Object.keys(g).map(function (k) { return Object.assign({ k: k }, g[k]); }).sort(function (a, b) { return b.l - a.l; });
}
function porSegHtml(l) {
  var g = porSeg(l); if (!g.length) return N.vazio('Nenhum veículo faturado neste período.');
  return '<div class="tw cel"><table><thead><tr><th>Origem</th><th class="n">Veículos</th><th class="n">Receita</th><th class="n">Lucro bruto</th><th class="n">Margem</th></tr></thead><tbody>' + g.map(function (x) { return '<tr><td data-l="Origem"><b>' + esc(x.k) + '</b></td><td class="n" data-l="Veículos">' + x.n + '</td><td class="n" data-l="Receita">' + brl(x.r) + '</td><td class="n" data-l="Lucro bruto">' + (x.ok ? '<b>' + brl(x.l) + '</b>' : 'a apurar') + (x.ok && x.ok < x.n ? '<br><small class="mu">' + x.ok + ' de ' + x.n + '</small>' : '') + '</td><td class="n" data-l="Margem">' + (x.ok && x.rl ? pct(x.l / x.rl * 100) : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>';
}

/* ================= página Financeiro ================= */
var lucroTodos = false;
window.finLucroTodos = function (v) { lucroTodos = v; render(); };
function lin(v) { return v == null ? '<span class="b warn">falta</span>' : brl(v); }
PG.fin = function () {
  if (['resumo', 'veic', 'rec', 'fluxo', 'lucro', 'pend', 'prev'].indexOf(finTab) < 0) finTab = 'resumo';
  var G = pendGerais(), np = G.ent.length + G.semV.length + G.conf.length;
  var h = head('Financeiro', 'Orçamentos, faturamento, recebimentos e lucro da oficina.', '<button class="btn" onclick="dlgMov()">Dono e transferências</button><button class="btn" onclick="dlgReceita()">+ Receita avulsa</button><button class="btn p" onclick="dlgDespesa()">+ Despesa</button>');
  h += '<div class="tabs">' + [['resumo', 'Resumo'], ['veic', 'Orçamentos'], ['rec', 'A receber'], ['fluxo', 'Fluxo de caixa'], ['prev', 'Previsão'], ['lucro', 'Rentabilidade'], ['pend', 'Pendências' + (np ? ' <span class="b warn">' + np + '</span>' : '')]].map(function (t) { return '<button class="' + (finTab === t[0] ? 'on' : '') + '" onclick="finTab=\'' + t[0] + '\';render()">' + t[1] + '</button>'; }).join('') + '</div>';
  if (finTab === 'resumo') return h + finPainel();
  if (finTab === 'prev') return h + '<h3 class="fgr">Contas a pagar</h3>' + cartoesPrazo() + blocoPrevisao() + N.nota('Toque em cada valor para ver a lista. Recebimentos atrasados ou sem data não entram na previsão.');
  if (finTab === 'veic') {
    var l = OS.slice().sort(function (a, b) { return b.id - a.id; });
    return h + '<div class="tw cel"><table><thead><tr><th>Veículo</th><th>Pátio e financeiro</th><th class="n">Orçado</th><th class="n">Aprovado</th><th class="n">Receita da oficina</th><th class="n">Recebido</th><th class="n">Pendente</th><th></th></tr></thead><tbody>' + (l.length ? l.map(function (o) {
      return '<tr><td data-l="Veículo"><a href="#" onclick="openOS(' + o.id + ');return false"><b>OS ' + o.id + '</b> · ' + esc(o.veiculo) + '</a><br><span class="sm mu">' + esc(o.cliente) + ' · ' + esc(o.origem) + '</span></td><td data-l="Situação"><span class="duas">' + etB(o) + bFin(o) + '</span></td><td class="n" data-l="Orçado">' + (recusada(o) && orcado(o) == null ? '—' : lin(orcado(o))) + '</td><td class="n" data-l="Aprovado">' + (recusada(o) ? '—' : lin(aprovado(o))) + '</td><td class="n" data-l="Receita">' + (recusada(o) ? '—' : lin(receita(o))) + '</td><td class="n" data-l="Recebido">' + brl(recebidoOS(o)) + '</td><td class="n" data-l="Pendente">' + (recusada(o) || pendenteOS(o) == null ? '—' : brl(pendenteOS(o))) + '</td><td><button class="btn sm" onclick="dlgOrc(' + o.id + ')">Valores</button></td></tr>'; }).join('') : '<tr><td colspan="8" class="empty">Nenhum veículo cadastrado.</td></tr>') + '</tbody></table></div>';
  }
  if (finTab === 'rec') {
    var A = aReceber(), andam = OS.filter(function (o) { return !recusada(o) && !entregue(o) && !faturado(o) && pendenteOS(o) > 0; });
    h += '<div class="kpis">' + fk('Contas a receber hoje', brl(A.v), '', plural(A.l.length, 'registro', 'registros'), 'areceber') + '</div><div class="grid g2"><div class="card"><h2>A receber</h2>' + (A.l.length ? '<div class="flista">' + A.l.map(function (x) { var y = x.o ? linhaOS(x.o, x.v, x.prev ? 'parcela prevista' : faturado(x.o) ? 'faturado' : 'entregue, a faturar') : linhaF(x.f); return '<div class="fl"><span><b>' + esc(y.t) + '</b><small>' + esc(y.s) + '</small></span><span class="fv">' + brl(x.v) + '</span><button class="btn sm ok" onclick="' + (x.o ? 'dlgReceb(' + x.o.id + ')' : 'dlgPagar(' + x.f.id + ')') + '">Receber</button></div>'; }).join('') + '</div>' : N.vazio('Nada a receber no momento.')) + '</div>';
    h += '<div class="card"><h2>Aprovado, ainda não entregue nem faturado</h2><p class="sm mu">Vira conta a receber na entrega ou no faturamento. Pode receber adiantado.</p>' + (andam.length ? '<div class="flista">' + andam.map(function (o) { return '<div class="fl"><span><b>OS ' + o.id + ' · ' + esc(o.veiculo) + '</b><small>' + esc(o.origem) + ' · ' + esc(nomeEtapa(o)) + '</small></span><span class="fv">' + brl(pendenteOS(o)) + '</span><button class="btn sm" onclick="dlgReceb(' + o.id + ')">Receber</button></div>'; }).join('') + '</div>' : N.vazio('Nenhum.')) + '</div></div>';
    var rc = FIN.filter(function (f) { return f.t === 'r' && f.pag; }).sort(function (a, b) { return b.pag - a.pag; }).slice(0, 60);
    return h + '<div class="card mt"><h2>Últimos recebimentos</h2>' + (rc.length ? '<div class="flista">' + rc.map(function (f) { var y = linhaF(f); return '<div class="fl"><span><b>' + esc(y.t) + '</b><small>' + esc((f.parte ? f.parte + ' · ' : '') + fd(f.pag) + ' · ' + (f.forma || '')) + '</small></span><span class="fv">' + brl(f.valor) + '</span><button class="btn sm" onclick="dlgReceita(' + f.id + ')">Abrir</button></div>'; }).join('') + '</div>' : N.vazio('Nenhum recebimento registrado.')) + '</div>';
  }
  if (finTab === 'fluxo') {
    var R = apurar(), mv = movs(), saldo = SALDO_INI; mv.forEach(function (m) { if (m.dt < R.I.ini) saldo += m.v; });
    var ini = c2(saldo), ls = mv.filter(function (m) { return dentro(m.dt, R.I); }), ap = FIN.filter(function (f) { return !f.pag && dentro(f.venc, R.I); });
    h += filtroPer() + '<div class="kpis">' + fk('Entradas', brl(R.vEntr), 'ok', R.I.rot, 'entr') + fk('Saídas', brl(R.vSai), 'mut', R.I.rot, 'sai') + fk('Resultado de caixa', brl(R.vEntr - R.vSai), R.vEntr >= R.vSai ? 'ok' : 'bad', subSaldo(R), 'saldo') + fk('Ainda vence no período', brl(sum(ap, function (f) { return f.t === 'p' ? f.valor : 0; })), 'warn', 'a pagar, sem baixa', 'vence') + '</div>';
    return h + '<div class="card"><h2>Extrato <small class="sm mu">soma dos registros anteriores: ' + brl(ini) + '</small></h2><div class="tw cel"><table><thead><tr><th>Data</th><th>Histórico</th><th class="n">Entrada</th><th class="n">Saída</th><th class="n">Acumulado</th></tr></thead><tbody>' + (ls.length ? ls.map(function (m) { saldo += m.v; return '<tr><td class="nw" data-l="Data">' + fd(m.dt) + '</td><td data-l="Histórico">' + esc(m.desc) + '</td><td class="n" data-l="Entrada" style="color:var(--ok)">' + (m.v > 0 ? brl(m.v) : '') + '</td><td class="n" data-l="Saída" style="color:var(--bad)">' + (m.v < 0 ? brl(-m.v) : '') + '</td><td class="n" data-l="Acumulado"><b>' + brl(saldo) + '</b></td></tr>'; }).join('') : '<tr><td colspan="5" class="empty">Nenhum movimento neste período.</td></tr>') + '</tbody></table></div>' + N.nota('O acumulado soma só o que foi registrado no sistema; não é o saldo do banco.') + '</div>';
  }
  if (finTab === 'lucro') {
    var R2 = apurar(), L = lucroTodos ? OS.filter(function (o) { return !recusada(o); }) : R2.ent;
    h += filtroPer() + '<label class="chk" style="margin-bottom:12px"><input type="checkbox"' + (lucroTodos ? ' checked' : '') + ' onchange="finLucroTodos(this.checked)"> Mostrar todos os veículos, inclusive os que ainda estão na oficina</label>';
    h += '<div class="card"><h2>Por seguradora</h2>' + porSegHtml(L) + '</div><div class="card mt"><h2>Por veículo</h2>' + lucroTabela(L) + '</div>';
    return h + N.nota('Lucro do veículo = receita − peças compradas − outros custos diretos. Salários, aluguel e impostos são da oficina inteira e aparecem no lucro líquido, não aqui.');
  }
  h += '<div class="grid g2"><div class="card"><h2>Faturados com informação faltando</h2>' + (G.ent.length ? cartaoPend(G.ent) : N.vazio('Nenhum. Todos os faturados estão completos.')) + '</div><div class="card"><h2>Ainda não faturados</h2><p class="sm mu">Não atrapalham o lucro atual; complete até faturar.</p>' + (G.and.length ? cartaoPend(G.and) : N.vazio('Nenhum.')) + '</div>';
  if (G.conf.length) h += '<div class="card"><h2>Conferir</h2>' + G.conf.map(function (o) { return '<div class="fl"><span><b>OS ' + o.id + ' · ' + esc(o.veiculo) + '</b><small>' + esc(faltas(o).filter(function (x) { return !x.bloq; }).map(function (x) { return x.t; }).join('; ')) + '</small></span><button class="btn sm" onclick="dlgOrc(' + o.id + ')">Abrir</button></div>'; }).join('') + '</div>';
  if (G.semV.length) h += '<div class="card"><h2>Despesas sem valor</h2>' + G.semV.map(function (f) { return '<div class="fl"><span><b>' + esc(f.desc) + '</b><small>' + nomeMes(compDe(f)) + '</small></span><button class="btn sm" onclick="dlgDespesa(' + f.id + ')">Informar</button></div>'; }).join('') + '</div>';
  return h + '</div>';
};
function cartaoPend(l) {
  return '<div class="flista">' + l.map(function (o) { var ig = aprovado(o) == null && orcado(o) != null;
    return '<div class="fl col"><span><b>OS ' + o.id + ' · ' + esc(o.veiculo) + '</b><small>' + esc(faltas(o).filter(function (x) { return x.bloq; }).map(function (x) { return x.t; }).join('; ') || 'sem data de entrega registrada') + '</small></span><span class="row" style="gap:6px">' + (ig ? '<button class="btn sm" onclick="finAprovar(' + o.id + ')">Aprovado = ' + brl(orcado(o)) + '</button>' : '') + (custoPecasOS(o) == null && !sugestaoPecas(o) ? '<button class="btn sm" onclick="finSemPecas(' + o.id + ')">Não comprei peças</button>' : '') + '<button class="btn sm p" onclick="dlgOrc(' + o.id + ')">Preencher</button></span></div>'; }).join('') + '</div>';
}
function movs() {
  var m = CAIXA.map(function (c) { return { dt: new Date(c.dt), desc: c.tipo === 't' ? c.desc + ' (' + brl(c.valor) + ', não muda o total)' : c.desc, v: c.tipo === 'e' ? c.valor : saiu(c) ? -c.valor : 0 }; });
  FIN.forEach(function (f) { if (f.pag) m.push({ dt: new Date(f.pag), desc: f.desc + (f.parte && f.parte !== '—' ? ' · ' + f.parte : ''), v: f.t === 'r' ? f.valor : -f.valor }); });
  return m.sort(function (a, b) { return a.dt - b.dt; });
}
function lucroTabela(L) {
  return '<div class="tw cel"><table><thead><tr><th>Veículo</th><th class="n">Receita</th><th class="n">Peças</th><th class="n">Outros custos</th><th class="n">Lucro bruto</th><th class="n">Margem</th></tr></thead><tbody>' + (L.length ? L.map(function (o) { var l = lucroOS(o);
    return '<tr class="click" onclick="openOS(' + o.id + ')"><td data-l="Veículo"><b>OS ' + o.id + '</b> · ' + esc(o.veiculo) + '<br><span class="sm mu">' + esc(o.cliente) + ' · ' + esc(o.origem) + '</span></td><td class="n" data-l="Receita">' + lin(receita(o)) + '</td><td class="n" data-l="Peças">' + lin(custoPecasOS(o)) + '</td><td class="n" data-l="Outros custos">' + brl(outrosOS(o)) + '</td><td class="n" data-l="Lucro bruto">' + (l == null ? 'a apurar' : '<b style="color:' + (l >= 0 ? 'var(--ok)' : 'var(--bad)') + '">' + brl(l) + '</b>') + '</td><td class="n" data-l="Margem">' + (margemDe(l, receita(o)) == null ? '—' : pct(margemDe(l, receita(o)))) + '</td></tr>'; }).join('') : '<tr><td colspan="6" class="empty">Nenhum veículo entregue neste período.</td></tr>') + '</tbody></table></div>';
}

/* ================= valores do orçamento (cadastro e edição) ================= */
function campoV(id, rot, v, dica) { return fld(rot, '<input id="' + id + '" inputmode="decimal" autocomplete="off" placeholder="0,00" value="' + txtV(v) + '" oninput="orcConta()">' + (dica ? '<small class="dica">' + dica + '</small>' : '')); }
window.camposOrc = function (o) {
  var g = function (k) { return o ? campo(o, k) : null; }, sg = o ? ehSeg(o) : false, inc = g('segIncl') || '';
  var sug = o && custoPecasOS(o) == null ? sugestaoPecas(o) : 0, ps = o && g('pecasSeg') == null ? c2(sum(o.pecas.filter(function (p) { return p.origem === 'Seguradora'; }), function (p) { return p.qtd * (p.preco || 0); })) : 0;
  return '<div class="orc" id="orcCampos" data-os="' + (o ? o.id : '') + '"><div class="fg">' + campoV('nv_val', 'Valor total do orçamento (R$)', o ? orcado(o) : null) +
    campoV('oc_apr', '<span>Valor aprovado <span class="so-seg"' + (sg ? '' : ' hidden') + '>pela seguradora </span>(R$)</span>', g('aprovado'), '<a href="#" onclick="orcIgual();return false">Igual ao orçamento</a><span class="so-seg"' + (sg ? '' : ' hidden') + '> · valor cheio, sem descontar a franquia</span>') + '</div><details class="mais"' + (o ? ' open' : '') + '><summary>Peças, franquia, custos e recebimento</summary><div class="fg mt">' +
    '<div class="full fg so-seg"' + (sg ? '' : ' hidden') + '>' + campoV('oc_pseg', 'Peças fornecidas pela seguradora (R$)', g('pecasSeg'), ps ? '<a href="#" onclick="$(\'oc_pseg\').value=\'' + txtV(ps) + '\';orcConta();return false">Usar ' + brl(ps) + ' do PDF do orçamento</a>' : 'Enviadas direto por ela, sem passar pelo caixa da oficina.') +
      '<label class="f" id="oc_incw">Esse valor está dentro do aprovado?<select id="oc_inc" onchange="orcConta()"><option value="">Ainda não sei</option><option value="sim"' + (inc === 'sim' ? ' selected' : '') + '>Sim, está dentro (será descontado)</option><option value="nao"' + (inc === 'nao' ? ' selected' : '') + '>Não, é à parte</option></select></label>' +
      campoV('oc_fra', 'Franquia (R$)', g('franquia'), 'Parte do valor aprovado que o cliente paga. Não soma de novo.') + '</div>' +
    campoV('oc_pven', 'Peças da oficina: valor cobrado (R$)', g('pecasVenda'), 'Quanto do aprovado é de peças vendidas pela oficina.') +
    campoV('oc_pcus', 'Peças da oficina: custo da compra (R$)', g('custoPecas'), (sug ? '<a href="#" onclick="$(\'oc_pcus\').value=\'' + txtV(sug) + '\';orcConta();return false">Usar ' + brl(sug) + ' já registrado</a> · ' : '') + '<a href="#" onclick="$(\'oc_pcus\').value=\'0,00\';orcConta();return false">Não comprei peças</a>') +
    campoV('oc_out', 'Outros custos diretos (R$)', o ? (g('outros') != null ? g('outros') : custosLeg(o) || null) : null, 'Guincho, serviço de terceiro. Só se houver.') +
    campoV('oc_rec', 'Valor recebido até hoje (R$)', o && recebidoOS(o) ? recebidoOS(o) : null) + '<label class="f" id="oc_rdtw" hidden>Data do recebimento<input type="date" id="oc_rdt" value="' + isoD(HOJE) + '"></label>' + (o ? '<label class="f">Faturamento<select id="oc_fat" onchange="$(\'oc_fatdw\').hidden=this.value!==\'data\'"><option value="">Na entrega (automático)</option><option value="data"' + (g('fat') === 'data' ? ' selected' : '') + '>Faturei em outra data</option><option value="nao"' + (g('fat') === 'nao' ? ' selected' : '') + '>Ainda não faturar</option></select></label><label class="f" id="oc_fatdw"' + (g('fat') === 'data' ? '' : ' hidden') + '>Data do faturamento<input type="date" id="oc_fatdt" value="' + isoD(g('fatDt') || HOJE) + '"></label>' + '<label class="f">Previsão para receber o que falta<input type="date" id="oc_prev" value="' + (g('prevRec') ? isoD(g('prevRec')) : '') + '"><small class="dica">Opcional. Entra na previsão de saldo.</small></label>' : '') + (o && entregue(o) && !o.entregue ? fld('Data da entrega', '<input type="date" id="oc_ent"><small class="dica">Sem esta data o veículo não entra em nenhum mês.</small>') : '') + '</div></details>' +
    '<div class="calc orcres" id="orcRes" aria-live="polite"></div></div>';
};
window.orcOrigem = function (v) { document.querySelectorAll('.orc .so-seg').forEach(function (e) { e.hidden = v === 'Particular'; }); orcConta(); };
window.orcIgual = function () { $('oc_apr').value = $('nv_val').value; orcConta(); };
function segVisivel() { var e = document.querySelector('.orc div.so-seg'); return !!e && !e.hidden; }
window.orcConta = function () { // prévia ao digitar
  if (!$('orcRes')) return; var o = getOS($('orcCampos').dataset.os), s = segVisivel(), a = ler('oc_apr'), p = s ? ler('oc_pseg') : null, i = val('oc_inc'), cp = ler('oc_pcus'), ou = (ler('oc_out') || 0) + (o ? retrabalhoOS(o) : 0), re = ler('oc_rec') || 0, fr = s ? ler('oc_fra') : null;
  var tl = !!(o && s && p == null && o.pecas.some(function (x) { return x.origem === 'Seguradora'; })); $('oc_incw').hidden = !(p > 0 || tl); $('oc_rdtw').hidden = !(re > (o ? recebidoOS(o) : 0) + 0.009);
  var r = a == null || (tl && i !== 'nao') ? null : !(p > 0) ? a : i === 'sim' ? c2(a - p) : i === 'nao' ? a : null, l = function (t, v, c) { return '<div' + (c ? ' class="' + c + '"' : '') + '><span>' + t + '</span><b>' + v + '</b></div>'; };
  $('orcRes').innerHTML = l('Receita da oficina', r == null ? 'falta ' + (a == null ? 'o valor aprovado' : (tl ? 'o valor das peças da seguradora' : 'dizer se as peças estão dentro')) : brl(r)) + (r != null && fr > 0 ? l('Da seguradora + franquia do cliente', brl(r - fr) + ' + ' + brl(fr)) : '') + l('Pendente de recebimento', r == null ? '—' : brl(Math.max(0, r - re))) +
    l('Lucro bruto do veículo', r == null || cp == null ? 'a apurar' + (cp == null ? ': falta o custo das peças' : '') : brl(r - cp - ou), 'tot');
};
window.lerOrc = function (o) { // valida; devolve null se algo estiver errado
  var L = [['orcado', 'nv_val', 'orçamento'], ['aprovado', 'oc_apr', 'valor aprovado'], ['pecasSeg', 'oc_pseg', 'peças da seguradora'], ['franquia', 'oc_fra', 'franquia'], ['pecasVenda', 'oc_pven', 'valor cobrado das peças'], ['custoPecas', 'oc_pcus', 'custo das peças'], ['outros', 'oc_out', 'outros custos'], ['recebido', 'oc_rec', 'valor recebido']], v = {};
  for (var i = 0; i < L.length; i++) { var x = ler(L[i][1]); if (x != null && !(x >= 0)) { $(L[i][1]).focus(); toast('Confira o campo: ' + L[i][2], 1); return null; } v[L[i][0]] = x; }
  if (!segVisivel()) v.pecasSeg = v.franquia = null;
  v.segIncl = v.pecasSeg > 0 || (o && v.pecasSeg == null && segVisivel()) ? val('oc_inc') || null : null;
  var erro = v.segIncl === 'sim' && v.aprovado != null && v.pecasSeg > v.aprovado ? 'As peças da seguradora são maiores que o valor aprovado' : v.franquia > 0 && v.aprovado != null && v.franquia > v.aprovado ? 'A franquia é maior que o valor aprovado' : v.pecasVenda > 0 && v.aprovado != null && v.pecasVenda > v.aprovado ? 'O valor cobrado das peças é maior que o aprovado' : '';
  if (!erro && o && (v.recebido || 0) < recebidoOS(o) - 0.009) erro = 'Para diminuir o recebido, abra o recebimento em Financeiro → A receber e exclua';
  if (!erro && $('oc_rdt') && parseD(val('oc_rdt')) > HOJE) erro = 'A data do recebimento não pode ser no futuro';
  if ($('oc_fat')) { v.fat = val('oc_fat') || null; v.fatDt = v.fat === 'data' ? parseD(val('oc_fatdt')) : null; v.prevRec = parseD(val('oc_prev')) || null; if (!erro && v.fat === 'data' && (!v.fatDt || v.fatDt > HOJE)) erro = 'Informe uma data de faturamento até hoje'; }
  v.entrega = parseD(val('oc_ent')); if (!erro && v.entrega > HOJE) erro = 'A entrega não pode ser no futuro';
  if (erro) { toast(erro, 1); return null; } v.recDt = parseD(val('oc_rdt')) || new Date(HOJE); return v;
};
window.gravarOrc = function (o, v) {
  var b = base(), f = b.os[o.id], novo = !f; if (novo && ['orcado', 'aprovado', 'pecasSeg', 'franquia', 'pecasVenda', 'custoPecas', 'outros'].every(function (k) { return v[k] == null; }) && !v.recebido && !v.entrega && !v.fat && !v.prevRec) return;
  f = b.os[o.id] = f || {};
  var antes = JSON.stringify(f), eraApr = f.aprovado;
  var legado = custosLeg(o);
  if (f.custoPecas !== v.custoPecas) delete f.custoPecasAuto; if (f.outros !== v.outros) delete f.outrosAuto;
  ['orcado', 'aprovado', 'pecasSeg', 'segIncl', 'franquia', 'pecasVenda', 'custoPecas'].forEach(function (k) { f[k] = v[k]; });
  if (f.outros != null || v.outros !== (legado || null)) f.outros = v.outros == null && legado ? 0 : v.outros;
  if ('fat' in v) ['fat', 'fatDt', 'prevRec'].forEach(function (k) { if (v[k]) f[k] = v[k]; else delete f[k]; });
  if (v.aprovado == null) f.aprovDt = null; else if (eraApr == null || !f.aprovDt) f.aprovDt = (o.seg && o.seg.autorizacao) || new Date(HOJE);
  o.cobrado = v.aprovado != null ? v.aprovado : v.orcado || 0; // campo antigo, lido por telas e versões anteriores
  if (antes !== JSON.stringify(f)) { o.hist.push({ dt: new Date(), quem: quem(), txt: 'Valores do orçamento atualizados' }); logA('💰', 'Valores da OS ' + o.id + ' atualizados'); }
  if (v.entrega && !o.entregue) { o.entregue = v.entrega; o.hist.push({ dt: new Date(), quem: quem(), txt: 'Data da entrega informada: ' + fd(v.entrega) }); }
  var dif = c2((v.recebido || 0) - recebidoOS(o)); if (dif > 0) receber(o, dif, v.recDt, 'PIX', ehSeg(o) ? o.origem : o.cliente);
};
window.dlgOrc = function (id) { var o = getOS(id); if (!o) return; showDlg('Valores do orçamento · OS ' + id, '<p class="sm mu" style="margin-top:0">' + esc(o.veiculo) + ' · ' + esc(o.origem) + '. Preencha o que souber; nada é obrigatório.</p>' + camposOrc(o), '<button class="btn p" onclick="salvarOrc(' + id + ')">Salvar valores</button>'); orcConta(); };
window.salvarOrc = function (id) { var o = getOS(id), v = lerOrc(o); if (!v) return; gravarOrc(o, v); closeDlg(); refresh(); toast('Valores salvos'); };
window.finAprovar = function (id) { var o = getOS(id), b = base(); if (orcado(o) == null) return; var v = orcado(o); b.os[id] = Object.assign({ orcado: v }, b.os[id], { aprovado: v, aprovDt: (o.seg && o.seg.autorizacao) || new Date(HOJE) }); o.cobrado = v; o.hist.push({ dt: new Date(), quem: quem(), txt: 'Valor aprovado confirmado: ' + brl(v) }); refresh(); toast('Aprovado: ' + brl(v)); };
window.finSemPecas = function (id) { var o = getOS(id), b = base(); b.os[id] = Object.assign({ orcado: orcado(o) }, b.os[id], { custoPecas: 0 }); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Confirmado: sem peças compradas pela oficina' }); refresh(); toast('Registrado: sem compra de peças'); };
window.orcImportado = function (o, total) { if (total == null) return; var f = fo(o); if (f && f.orcado == null) f.orcado = total; }; // PDF do orçamento: só preenche o que estava vazio

/* ---------- ficha financeira da OS ---------- */
window.fichaFin = function (o) {
  var l = lucroOS(o), r = receita(o), fl = faltas(o), lan = FIN.filter(function (f) { return f.os === o.id; }), fr = campo(o, 'franquia'), ps = campo(o, 'pecasSeg'), ln = function (t, v, c) { return '<div' + (c ? ' class="' + c + '"' : '') + '><span>' + t + '</span><span>' + v + '</span></div>'; }, na = 'não informado';
  var h = '<div class="card mt" id="fichaFin"><h2>Ficha financeira <span class="row"><button class="btn sm p" onclick="dlgOrc(' + o.id + ')">Editar valores</button><button class="btn sm ok" onclick="dlgReceb(' + o.id + ')">+ Recebimento</button><button class="btn sm" onclick="dlgDespesa(0,{os:' + o.id + '})">+ Conta deste veículo</button></span></h2>';
  h += '<div class="sum3"><div><small>Receita da oficina</small><b>' + (r == null ? 'a definir' : brl(r)) + '</b></div><div><small>Recebido</small><b style="color:var(--ok)">' + brl(recebidoOS(o)) + '</b></div><div><small>Pendente</small><b style="color:var(--warn)">' + (pendenteOS(o) == null ? '—' : brl(pendenteOS(o))) + '</b></div></div>';
  var df = dataFat(o), modo = campo(o, 'fat');
  if (!recusada(o)) h += '<p class="sm" style="margin:8px 0">Situação financeira: ' + bFin(o) + ' · ' + (df ? 'faturado em <b>' + fd(df) + '</b>' + (modo ? '' : ' (na entrega)') : modo === 'nao' ? 'marcado como ainda não faturado' : 'fatura na entrega') + (!df && aprovado(o) != null ? ' <button class="btn sm" onclick="finFaturar(' + o.id + ')">Faturar hoje</button>' : '') + ' <button class="btn sm" onclick="dlgCompl(' + o.id + ')">+ Complemento</button></p>' + compHtml(o);
  if (fl.length && !recusada(o)) h += '<div class="al warn go" role="button" tabindex="0" onclick="dlgOrc(' + o.id + ')"><span>' + (completo(o) ? 'Conferir: ' : '<b>Lucro a apurar.</b> ') + esc(fl.map(function (x) { return x.t; }).join('; ')) + '.</span></div>';
  h += '<div class="grid g2"><div><h3>Cálculo do lucro</h3><div class="calc">' + ln('Orçamento enviado', orcado(o) == null ? na : brl(orcado(o))) + ln('Valor aprovado', aprovado(o) == null ? na : brl(aprovado(o))) + (ps > 0 ? ln('− Peças fornecidas pela seguradora', campo(o, 'segIncl') === 'sim' ? brl(ps) : campo(o, 'segIncl') === 'nao' ? 'à parte (' + brl(ps) + ')' : 'conferir (' + brl(ps) + ')') : '') + ln('<b>= Receita da oficina</b>', '<b>' + (r == null ? 'a definir' : brl(r)) + '</b>') +
    ln('− Custo das peças compradas', custoPecasOS(o) == null ? na : brl(custoPecasOS(o))) + ln('− Outros custos diretos', brl(outrosOS(o))) + ln('= Lucro bruto do veículo', l == null ? 'a apurar' : brl(l), 'tot') + (l != null && r > 0 ? ln('Margem', pct(margemDe(l, r))) : '') + '</div>' +
    (fr > 0 && r != null ? '<p class="sm mu">Franquia de ' + brl(fr) + ' paga pelo cliente; ' + brl(Math.max(0, r - fr)) + ' da seguradora. As duas partes somam a receita, sem duplicar.</p>' : '') + (campo(o, 'pecasVenda') > 0 && custoPecasOS(o) != null ? '<p class="sm mu">Peças da oficina: cobrado ' + brl(campo(o, 'pecasVenda')) + ', custo ' + brl(custoPecasOS(o)) + '.</p>' : '') + '</div>';
  h += '<div><h3>Recebimentos e contas ligadas</h3>' + (lan.length ? '<div class="flista">' + lan.map(function (f) { return '<button type="button" onclick="' + (f.t === 'r' ? 'dlgReceita(' : 'dlgDespesa(') + f.id + ')"><span><b>' + (f.t === 'r' ? 'Entrada: ' : 'Conta: ') + esc(f.desc) + '</b><small>' + esc(f.parte || '') + ' · ' + (f.pag ? fd(f.pag) : 'vence ' + fd(f.venc)) + '</small></span><span class="fv">' + brl(f.valor) + ' ' + situB(f) + '</span></button>'; }).join('') + '</div>' : N.vazio('Sem lançamentos.')) + '</div></div></div>';
  return h;
};

function aoReabrir(o) { if (campo(o, 'fat') || recusada(o) || aprovado(o) == null || !o.entregue || isoD(o.entregue) >= isoD(HOJE)) return; var b = base(); b.os[o.id] = Object.assign({ orcado: orcado(o) }, b.os[o.id], { fat: 'data', fatDt: new Date(o.entregue) }); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Faturamento mantido em ' + fd(new Date(o.entregue)) }); }
window.finFaturar = function (id) { var o = getOS(id), b = base(); if (!confirm('Contar a OS ' + id + ' como faturada hoje (' + fd(HOJE) + ')?')) return; b.os[id] = Object.assign({ orcado: orcado(o) }, b.os[id], { fat: 'data', fatDt: new Date(HOJE) }); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Faturado em ' + fd(HOJE) }); refresh(); toast('Faturado'); };
function compHtml(o) { var l = (fo(o) || {}).compl || []; return l.length ? '<div class="flista">' + l.map(function (c, i) { return '<div class="fl"><span><b>Complemento: ' + esc(c.desc || 'sem descrição') + '</b><small>' + fd(new Date(c.dt)) + ' · ' + (c.apr ? 'aprovado' : 'aguardando aprovação') + '</small></span><span class="fv">' + brl(c.v) + '</span>' + (c.apr ? '' : '<button class="btn sm" onclick="aprovarCompl(' + o.id + ',' + i + ')">Aprovar</button><button class="btn sm" onclick="retirarCompl(' + o.id + ',' + i + ')">Retirar</button>') + '</div>'; }).join('') + '</div>' : ''; }
window.dlgCompl = function (id) {
  var o = getOS(id); showDlg('Complemento de orçamento · OS ' + id, '<p class="sm mu" style="margin-top:0">Serviço que apareceu depois. O valor é somado ao orçamento, sem apagar o que já existe.</p><div class="fg">' + fld('Valor do complemento (R$) *', '<input id="cp_v" inputmode="decimal" placeholder="0,00">') + fld('O que é (opcional)', '<input id="cp_d" maxlength="80">') + (ehSeg(o) && campo(o, 'segIncl') !== 'nao' ? fld('Peças da seguradora dentro deste valor (R$)', '<input id="cp_p" inputmode="decimal" placeholder="0,00">') : '') + '<label class="f chk full"><input type="checkbox" id="cp_a"' + (aprovado(o) != null ? ' checked' : '') + '> Já foi aprovado</label></div>', '<button class="btn p" onclick="salvarCompl(' + id + ')">Somar complemento</button>');
};
function somaCompl(o, c) { // soma um complemento aprovado ao valor aprovado
  var f = base().os[o.id]; if (orcado(o) != null) f.orcado = c2(orcado(o) + c.v); f.aprovado = c2((f.aprovado || 0) + c.v); if (c.p) { f.pecasSeg = c2((f.pecasSeg || 0) + c.p); if (!f.segIncl) f.segIncl = 'sim'; } o.cobrado = f.aprovado; c.apr = true;
}
function pecasEmAberto(o, c) { if (!c.p || !(semValorSeg(o) || (campo(o, 'pecasSeg') > 0 && !campo(o, 'segIncl')))) return false; toast('Antes, informe em Valores o total das peças da seguradora deste orçamento', 1); return true; }
function avisaMes(o) { var d = dataFat(o); return !d || ym(d) === mesAtual() || confirm('Esta OS foi faturada em ' + nomeMes(ym(d)) + '. O complemento vai aumentar o faturamento daquele mês. Continuar?'); }
window.salvarCompl = function (id) {
  var o = getOS(id), v = ler('cp_v'), p = $('cp_p') ? ler('cp_p') : null, apr = $('cp_a').checked, b = base(); if (!(v > 0)) return toast('Informe o valor do complemento', 1); if (p != null && !(p >= 0 && p <= v)) return toast('As peças não podem passar do valor do complemento', 1);
  if (apr && aprovado(o) == null) return toast('Informe primeiro o valor aprovado do orçamento', 1); if (apr && !avisaMes(o)) return;
  if (apr && pecasEmAberto(o, { p: p })) return;
  var f = b.os[id] = b.os[id] || { orcado: orcado(o) };
  var c = { dt: new Date(HOJE), v: c2(v), p: p ? c2(p) : null, desc: val('cp_d'), apr: false }; (f.compl = f.compl || []).push(c); if (apr) somaCompl(o, c);
  o.hist.push({ dt: new Date(), quem: quem(), txt: 'Complemento de orçamento: ' + brl(v) }); logA('💰', 'Complemento de ' + brl(v) + ' na OS ' + id); closeDlg(); refresh(); toast(apr && custoPecasOS(o) != null ? 'Somado. Confira se o custo das peças mudou.' : 'Complemento somado');
};
window.retirarCompl = function (id, i) { var o = getOS(id), l = base().os[id].compl, c = l[i]; if (!c || c.apr || !confirm('Retirar o complemento de ' + brl(c.v) + ', não aprovado?')) return; l.splice(i, 1); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Complemento não aprovado retirado: ' + brl(c.v) }); refresh(); toast('Complemento retirado'); };
window.aprovarCompl = function (id, i) { var o = getOS(id), c = base().os[id].compl[i]; if (!c || c.apr) return; if (aprovado(o) == null) return toast('Informe primeiro o valor aprovado do orçamento', 1); if (pecasEmAberto(o, c) || !avisaMes(o) || !confirm('Aprovar o complemento de ' + brl(c.v) + '?')) return; somaCompl(o, c); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Complemento aprovado: ' + brl(c.v) }); refresh(); toast('Complemento aprovado'); };

/* ================= dinheiro que não é receita nem despesa ================= */
var MOVS_CX = { aporte: ['Aporte do dono (entra dinheiro)', 'e', 'Aporte do dono'], retirada: ['Retirada do dono (sai dinheiro)', 's', 'Retirada do dono'], devol: ['Devolução a um cliente (sai dinheiro)', 's', 'Devolução ao cliente'], transf: ['Transferência entre contas da oficina', 't', 'Transferência entre contas'] };
window.dlgMov = function () {
  showDlg('Dono e transferências', '<p class="sm mu" style="margin-top:0">Mexe no dinheiro, mas não é faturamento nem despesa: não entra no lucro.</p><div class="fg">' + fld('O que foi', '<select id="mv_t" onchange="$(\'mv_osw\').hidden=this.value!==\'devol\'">' + Object.keys(MOVS_CX).map(function (k) { return '<option value="' + k + '">' + MOVS_CX[k][0] + '</option>'; }).join('') + '</select>', 1) + '<label class="f full" id="mv_osw" hidden>Veículo<select id="mv_os">' + osOpts('', 1) + '</select></label>' + fld('Valor (R$) *', '<input id="mv_v" inputmode="decimal" placeholder="0,00">') + fld('Data', '<input type="date" id="mv_d" value="' + isoD(HOJE) + '">') + fld('Observação', '<input id="mv_o" maxlength="80">', 1) + '</div>', '<button class="btn p" onclick="salvarMov()">Registrar</button>');
};
window.salvarMov = function () {
  var k = val('mv_t'), x = MOVS_CX[k], v = ler('mv_v'), dt = parseD(val('mv_d')), os = k === 'devol' ? +val('mv_os') || null : null; if (!(v > 0)) return toast('Informe um valor válido', 1); if (!dt || dt > HOJE) return toast('Confira a data', 1);
  if (k === 'devol') { if (!os) return toast('Escolha o veículo da devolução', 1); if (v > recebidoOS(getOS(os)) + 0.009) return toast('Maior que o recebido deste veículo (' + brl(recebidoOS(getOS(os))) + ')', 1); }
  var c = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), dt: dt, desc: x[2] + (os ? ' — OS ' + os : '') + (val('mv_o') ? ' — ' + val('mv_o') : ''), tipo: x[1], valor: c2(v), nat: k }; if (os) c.os = os;
  CAIXA.push(c); logA('💱', x[2] + ': ' + brl(v)); closeDlg(); refresh(); toast('Registrado');
};
window.dlgMovVer = function (id) { var c = CAIXA.find(function (x) { return x.id === id; }); if (!c) return; showDlg(esc(c.desc), '<p>' + brl(c.valor) + ' em ' + fd(c.dt) + '. Não entra no faturamento nem no lucro.</p>', '<button class="btn" onclick="excluirMov(\'' + id + '\')">Excluir</button>'); };
window.excluirMov = function (id) { var i = CAIXA.findIndex(function (x) { return x.id === id; }); if (i < 0 || !confirm('Excluir este movimento?')) return; var c = CAIXA.splice(i, 1)[0]; logA('🗑️', 'Movimento excluído: ' + c.desc); closeDlg(); refresh(); toast('Excluído'); };

/* ================= quanto pagar e previsão de saldo ================= */
function maisDias(n) { var x = new Date(HOJE); x.setDate(x.getDate() + n); x.setHours(23, 59, 59, 999); return x; }
function salFaltando(lim) { var l = [], prim = inicioDados(); [somaMes(mesAtual(), -1), mesAtual()].forEach(function (m) { var pula = base().cfg.pulaFolha || []; if (m >= prim && vencFolha(m) <= lim) folhaFaltando(m).forEach(function (f) { if (pula.indexOf(f.id + '|' + m) < 0) l.push({ f: f, m: m, v: f.salario }); }); }); return l; }
function linhaSal(x) { return { v: x.v, t: 'Salário — ' + x.f.nome, s: nomeMes(x.m) + ', ainda não lançado' }; }
function prazos() { // até quando, sempre incluindo o que já venceu
  var dom = maisDias((7 - HOJE.getDay()) % 7), fim = diaNoMes(mesAtual(), 31); fim.setHours(23, 59, 59, 999);
  var ab = aPagar().l, ate = function (d) { var l = ab.filter(function (f) { return new Date(f.venc) <= d; }); var sal = salFaltando(d); return { l: l.sort(function (a, b) { return a.venc - b.venc; }), sal: sal, v: c2(sum(l, function (f) { return f.valor; }) + sum(sal, function (x) { return x.v; })), venc: l.filter(function (f) { return new Date(f.venc) < HOJE; }).length, sem: l.filter(function (f) { return f.semValor; }).length }; };
  return { hoje: ate(maisDias(0)), semana: ate(dom), mes: ate(fim) };
}
var NOME_PRAZO = { hoje: 'Pagar hoje', semana: 'Pagar até domingo', mes: 'Pagar até o fim do mês' };
function cartoesPrazo() { var P = prazos(); return '<div class="kpis k3">' + Object.keys(NOME_PRAZO).map(function (k) { var x = P[k]; return fk(NOME_PRAZO[k], brl(x.v), x.venc ? 'bad' : x.v ? 'warn' : 'ok', plural(x.l.length, 'conta', 'contas') + (x.sal.length ? ' + ' + plural(x.sal.length, 'salário não lançado', 'salários não lançados') : '') + (x.venc ? ' · ' + x.venc + ' vencida' + (x.venc > 1 ? 's' : '') : '') + (x.sem ? ' · ' + x.sem + ' sem valor' : ''), 'pg:' + k); }).join('') + '</div>'; }
function movDia(teste) { return c2(sum(movs().filter(function (m) { return m.dt <= maisDias(0) && teste(isoD(m.dt)); }), function (m) { return m.v; })); }
function saldoHoje() { // dinheiro que existe agora; null = nunca informado (não se inventa)
  var c = base().cfg;
  if (c.saldoVal != null) { var d = isoD(new Date(c.saldoDt)); return { v: c2(c.saldoVal + movDia(function (x) { return x > d; }) + movDia(function (x) { return x === d; }) - c.saldoMesmo), inf: true }; }
  return SALDO_INI ? { v: c2(SALDO_INI + movDia(function () { return true; })), inf: false } : { v: null, inf: false };
}
function previstos() { // recebimentos esperados, cada valor uma vez
  var l = [];
  OS.filter(function (o) { return !recusada(o); }).forEach(function (o) {
    var falta = pendenteOS(o), plan = FIN.filter(function (f) { return f.t === 'r' && !f.pag && f.os === o.id; }).sort(function (a, b) { return a.venc - b.venc; });
    plan.forEach(function (f) { var v = falta == null ? f.valor : Math.min(f.valor, falta); if (falta != null) falta = c2(falta - v); if (v > 0) l.push({ o: o, v: v, dt: new Date(f.venc) }); });
    var pr = campo(o, 'prevRec'); if (falta > 0 && (pr || entregue(o) || faturado(o))) l.push({ o: o, v: falta, dt: pr ? new Date(pr) : null });
  });
  FIN.forEach(function (f) { if (f.t === 'r' && !f.pag && !f.os) l.push({ f: f, v: f.valor, dt: new Date(f.venc) }); });
  return l;
}
function previsao(n) {
  var lim = maisDias(n), ini = new Date(HOJE); ini.setHours(0, 0, 0, 0);
  var rec = previstos(), P = { n: n, saldo: saldoHoje(), rec: rec.filter(function (x) { return x.dt && x.dt >= ini && x.dt <= lim; }), atras: rec.filter(function (x) { return x.dt && x.dt < ini; }), semData: rec.filter(function (x) { return !x.dt; }) };
  P.pag = aPagar().l.filter(function (f) { return new Date(f.venc) <= lim; }); P.semValor = P.pag.filter(function (f) { return f.semValor; }).length;
  P.sal = salFaltando(lim);
  P.vRec = c2(sum(P.rec, function (x) { return x.v; })); P.vPag = c2(sum(P.pag, function (f) { return f.valor; }) + sum(P.sal, function (x) { return x.v; }));
  P.final = P.saldo.v == null ? null : c2(P.saldo.v + P.vRec - P.vPag); return P;
}
function linhaPrev(x, sinal) { var y = x.o ? linhaOS(x.o, sinal * x.v, x.dt ? 'previsto para ' + fd(x.dt) : 'sem data prevista') : linhaF(x.f); y.v = sinal * x.v; return y; }
function blocoPrevisao() {
  var S = saldoHoje(), h = '<h3 class="fgr">Previsão <small>estimativa, não é dinheiro garantido</small></h3><div class="kpis">' +
    '<div class="kpi ok" role="button" tabindex="0" onclick="dlgSaldo()"><div class="kl">Dinheiro disponível hoje</div><div class="kv">' + (S.v == null ? 'Não informado' : brl(S.v)) + '</div><div class="ks">' + (S.inf ? 'conferido · toque para corrigir' : S.v == null ? 'toque para informar o saldo' : 'calculado pelos lançamentos · toque para conferir') + '</div></div>';
  [7, 15, 30].forEach(function (n) { var P = previsao(n); h += fk('Previsto em ' + n + ' dias', P.final == null ? (P.vRec - P.vPag >= 0 ? '+' : '') + brl(P.vRec - P.vPag) : brl(P.final), 'prev ' + ((P.final == null ? P.vRec - P.vPag : P.final) >= 0 ? 'mut' : 'bad'), (P.final == null ? 'variação · ' : '') + '+' + brl(P.vRec) + ' · −' + brl(P.vPag), 'prev:' + n); });
  var P30 = previsao(30), a = sum(P30.atras, function (x) { return x.v; }), sd = sum(P30.semData, function (x) { return x.v; });
  return h + '</div>' + (a || sd || P30.semValor ? N.nota('Fora da previsão: ' + [a ? brl(a) + ' a receber já atrasado' : '', sd ? brl(sd) + ' a receber sem data prevista (informe em Valores)' : '', P30.semValor ? plural(P30.semValor, 'conta sem valor', 'contas sem valor') : ''].filter(Boolean).join('; ') + '.') : '');
}
window.dlgSaldo = function () { var S = saldoHoje(); showDlg('Dinheiro disponível hoje', '<p class="sm mu" style="margin-top:0">Quanto a oficina tem agora, somando conta do banco e caixa. O sistema acompanha a partir daí: lançamentos com data anterior a hoje não mudam este saldo.</p><div class="fg">' + fld('Saldo de hoje (R$)', '<input id="sd_v" inputmode="decimal" value="' + (S.v == null ? '' : txtV(S.v)) + '">') + '</div>', '<button class="btn p" onclick="salvarSaldo()">Salvar saldo</button>'); };
window.salvarSaldo = function () { var t = val('sd_v').trim(), neg = /^-/.test(t), v = valorBR(t.replace(/^-/, '')); if (!(v >= 0)) return toast('Informe o saldo', 1); if (neg) v = -v; var c = base().cfg, hj = isoD(HOJE); c.saldoVal = c2(v); c.saldoMesmo = movDia(function (x) { return x === hj; }); c.saldoDt = new Date(HOJE); logA('💱', 'Saldo disponível conferido: ' + brl(v)); closeDlg(); refresh(); toast('Saldo salvo'); };

/* ================= recebimentos e receitas avulsas ================= */
function receber(o, v, dt, forma, parte, franq) {
  var f = { id: finSeq++, t: 'r', desc: (franq ? 'Franquia OS ' : 'Recebimento OS ') + o.id + ' — ' + o.veiculo.split(' ').slice(0, 2).join(' '), parte: parte || o.cliente, cat: ehSeg(o) && !franq ? 'Seguradora' : 'Serviços', os: o.id, valor: c2(v), venc: dt, pag: dt, forma: forma }; if (franq) f.franq = true;
  FIN.push(f); o.recebido = c2((o.recebido || 0) + v); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Recebimento registrado: ' + brl(v) }); logA('💰', 'Recebimento de ' + brl(v) + ' na OS ' + o.id);
  // baixa as parcelas previstas da mesma OS, para o valor não continuar "a receber"
  var resta = c2(v); FIN.filter(function (x) { return x !== f && x.t === 'r' && !x.pag && x.os === o.id; }).sort(function (a, b) { return a.venc - b.venc; }).forEach(function (x) { if (resta <= 0) return; var q = Math.min(resta, x.valor); (f.baixou = f.baixou || []).push(Object.assign({}, x, { valor: q })); x.valor = c2(x.valor - q); resta = c2(resta - q); });
  for (var i = FIN.length - 1; i >= 0; i--) if (FIN[i].t === 'r' && !FIN[i].pag && FIN[i].os === o.id && FIN[i].valor <= 0) FIN.splice(i, 1);
}
window.dlgReceb = function (id) {
  var o = getOS(id), p = pendenteOS(o), fr = campo(o, 'franquia'), jaF = FIN.some(function (f) { return f.os === id && f.franq && f.pag; });
  showDlg('Recebimento · OS ' + id, '<div class="fg">' + (ehSeg(o) ? fld('Quem pagou', '<select id="rc_q" onchange="if(this.value===\'f\'&&' + (fr > 0 && !jaF) + ')$(\'rc_val\').value=\'' + txtV(fr) + '\'"><option value="s">' + esc(o.origem) + '</option><option value="f">Cliente (franquia)</option></select>') : '') + fld('Valor (R$) *', '<input id="rc_val" inputmode="decimal" value="' + (p ? txtV(p) : '') + '">') + fld('Data', '<input type="date" id="rc_dt" value="' + isoD(HOJE) + '">') + fld('Forma', '<select id="rc_for">' + opts(FORMAS, 'PIX') + '</select>') + '</div>' +
    (p == null ? '<div class="al warn mt">O valor aprovado ainda não foi informado. O recebimento pode ser registrado assim mesmo.</div>' : ''), '<button class="btn ok" onclick="salvarReceb(' + id + ')">Registrar recebimento</button>');
};
window.salvarReceb = function (id) {
  var o = getOS(id), v = ler('rc_val'), dt = parseD(val('rc_dt')) || new Date(HOJE), fr = val('rc_q') === 'f', p = pendenteOS(o); if (!(v > 0)) return toast('Informe um valor válido', 1); if (dt > HOJE) return toast('A data não pode ser no futuro', 1);
  if (p != null && v > p + 0.009 && !confirm('O valor é maior que o pendente (' + brl(p) + '). Registrar mesmo assim?')) return;
  receber(o, v, dt, val('rc_for'), fr || !ehSeg(o) ? o.cliente : o.origem, fr); closeDlg(); refresh(); toast('Recebimento registrado');
};
window.dlgReceita = function (id) {
  var f = id ? getL(id) : null;
  if (f && f.os) return showDlg('Recebimento · OS ' + f.os, '<div class="info">' + [['Valor', brl(f.valor)], ['Pagador', esc(f.parte || '—')], ['Data', f.pag ? fd(f.pag) : 'previsto para ' + fd(f.venc)], ['Forma', esc(f.forma || '—')]].map(function (x) { return '<div><small>' + x[0] + '</small><b>' + x[1] + '</b></div>'; }).join('') + '</div>', '<button class="btn" onclick="excluirL(' + f.id + ')">Excluir</button>' + bDesf(f) + (f.pag ? '' : '<button class="btn ok" onclick="dlgPagar(' + f.id + ')">Receber</button>'));
  showDlg(f ? 'Receita avulsa' : 'Nova receita avulsa', '<p class="sm mu" style="margin-top:0">Dinheiro que não vem de um veículo com OS. Para veículo, use “+ Recebimento” na ficha dele. Dinheiro do dono não é receita: use “Dono e transferências”.</p><div class="fg">' + fld('Descrição *', '<input id="ra_d" maxlength="120" value="' + esc(f ? f.desc : '') + '">', 1) + fld('Valor (R$) *', '<input id="ra_v" inputmode="decimal" value="' + txtV(f && f.valor) + '">') + fld('Data prevista', '<input type="date" id="ra_dt" value="' + isoD(f ? f.venc : HOJE) + '">') + fld('Recebido em', '<input type="date" id="ra_pg" value="' + (f && f.pag ? isoD(f.pag) : '') + '"><small class="dica">Deixe vazio se ainda não recebeu.</small>') + fld('Quem paga', '<input id="ra_p" maxlength="80" value="' + esc(f ? f.parte : '') + '">') + '</div>', (f ? '<button class="btn" onclick="excluirL(' + f.id + ')">Excluir</button>' + bDesf(f) : '') + '<button class="btn p" onclick="salvarReceita(' + (f ? f.id : 0) + ')">Salvar</button>');
};
window.salvarReceita = function (id) {
  if (!need(['ra_d', 'ra_v'])) return; var v = ler('ra_v'), pg = parseD(val('ra_pg')); if (!(v > 0)) return toast('Informe um valor válido', 1); if (pg > HOJE) return toast('A data do recebimento não pode ser no futuro', 1);
  var f = id ? getL(id) : { id: finSeq++, t: 'r', cat: 'Serviços', os: null, forma: 'PIX' }; if (f.pag && !pg) limpaPag(f); Object.assign(f, { desc: val('ra_d'), valor: c2(v), venc: parseD(val('ra_dt')) || pg || new Date(HOJE), pag: pg, parte: val('ra_p') || '—' }); if (!id) FIN.push(f); closeDlg(); refresh(); toast('Receita salva');
};

/* ================= DESPESAS ================= */
var despTab = 'contas', despM = null, despC = '', despS = '', arqs = [];
function situD(f) { if (f.pag) return ['Paga', 'ok', 'paga']; if (f.semValor) return ['Sem valor', 'warn', 'semvalor']; var n = diff(f.venc, HOJE); return n < 0 ? ['Vencida', 'bad', 'vencida'] : n <= 7 ? [n ? 'Vence em ' + plural(n, 'dia', 'dias') : 'Vence hoje', 'warn', 'proxima'] : ['Pendente', 'mut', 'pendente']; }
function bSit(f) { var s = situD(f); return '<span class="b ' + s[1] + '">' + s[0] + '</span>'; }
N.registrarPagina('despesas', 'Despesas', 1, function () {
  var h = head('Despesas', 'Contas da oficina: fixas, variáveis, parceladas e pagamento da equipe.', '<button class="btn p" onclick="dlgDespesa()">+ Despesa</button>');
  h += '<div class="tabs">' + [['contas', 'Contas'], ['folha', 'Funcionários'], ['rec', 'Todo mês']].map(function (t) { return '<button class="' + (despTab === t[0] ? 'on' : '') + '" onclick="despAba(\'' + t[0] + '\')">' + t[1] + '</button>'; }).join('') + '</div>';
  return h + (despTab === 'folha' ? pgFolha() : despTab === 'rec' ? pgRec() : pgContas());
});
window.despAba = function (t) { despTab = t; render(); };
window.despF = function (k, v) { if (k === 'm') despM = v; else if (k === 'c') despC = v; else despS = v; render(); };
function pgContas() {
  var m = despM == null ? mesAtual() : despM, todas = FIN.filter(function (f) { return f.t === 'p'; }), doMes = todas.filter(function (f) { return m === '*' || compDe(f) === m; });
  var L = doMes.filter(function (f) { if (despC && catDe(f) !== despC) return false; if (!despS) return true; var s = situD(f)[2]; return despS === 'aberto' ? !f.pag : despS === 'paga' ? !!f.pag : s === despS; }).sort(function (a, b) { return a.venc - b.venc; });
  var ab = todas.filter(function (f) { return !f.pag; }), vc = ab.filter(function (f) { return situD(f)[2] === 'vencida'; }), px = ab.filter(function (f) { return situD(f)[2] === 'proxima'; }), v = function (l) { return brl(sum(l, function (f) { return f.valor; })); };
  var ger = doMes.filter(function (f) { return !direta(f); }), pg = ger.filter(function (f) { return f.pag; }), rot = m === '*' ? 'todos os meses' : nomeMes(m), h = '';
  h += cartoesPrazo();
  h += '<div class="kpis k4">' + kc('Despesas · ' + rot, v(ger), '', '', "despF('s','')") + kc('Pago', v(pg), 'ok', '', "despF('s','paga')") + kc('Falta pagar', v(ger.filter(function (f) { return !f.pag; })), 'warn', '', "despF('s','aberto')") + '</div>';
  h += '<div class="filters">' + fld('Mês', selMes('dp_m', m === '*' ? '' : m, -24, 2).replace('<select', '<select onchange="despF(\'m\',this.value)"').replace('">', '"><option value="*"' + (m === '*' ? ' selected' : '') + '>Todos os meses</option>')) + fld('Categoria', '<select id="dp_c" onchange="despF(\'c\',this.value)"><option value="">Todas</option>' + opts(NOMES_CAT.concat([CAT_PECA, CAT_DIR]), despC) + '</select>') + fld('Situação', '<select id="dp_s" onchange="despF(\'s\',this.value)">' + [['', 'Todas'], ['aberto', 'Em aberto'], ['vencida', 'Vencidas'], ['proxima', 'Vencem em até 7 dias'], ['paga', 'Pagas'], ['semvalor', 'Sem valor']].map(function (x) { return '<option value="' + x[0] + '"' + (despS === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>') + '</div>';
  h += '<div class="tw cel" id="despLista"><table><thead><tr><th>Despesa</th><th>Categoria</th><th>Competência</th><th>Vencimento</th><th class="n">Valor</th><th>Situação</th><th></th></tr></thead><tbody>' + (L.length ? L.map(function (f) {
    return '<tr class="click" onclick="dlgDespesa(' + f.id + ')"><td data-l="Despesa"><b>' + esc(f.desc) + '</b>' + (f.rec ? ' <span class="b mut">todo mês</span>' : f.parc ? ' <span class="b mut">' + f.parc.n + '/' + f.parc.de + '</span>' : '') + (f.anexos && f.anexos.length ? ' <span class="b mut">' + plural(f.anexos.length, 'anexo', 'anexos') + '</span>' : '') + '</td><td data-l="Categoria">' + esc(catDe(f)) + (f.os ? '<br><span class="sm mu">OS ' + f.os + ', já no custo do veículo</span>' : '') + '</td><td data-l="Competência" class="nw">' + nomeMes(compDe(f)) + '</td><td data-l="Vencimento" class="nw">' + fd(f.venc) + '</td><td class="n" data-l="Valor"><b>' + (f.semValor ? '—' : brl(f.valor)) + '</b></td><td data-l="Situação">' + bSit(f) + (f.pag ? '<br><span class="sm mu">' + fd(f.pag) + '</span>' : '') + '</td><td>' + (f.pag ? '' : '<button class="btn sm ok" onclick="event.stopPropagation();dlgPagar(' + f.id + ')">Pagar</button>') + '</td></tr>'; }).join('') : '<tr><td colspan="7" class="empty">Nenhuma despesa com esses filtros.</td></tr>') + '</tbody></table></div>';
  if (L.some(direta)) h += N.nota('Contas ligadas a veículos aparecem para você pagar, mas não somam no total de despesas: elas já estão no custo do veículo.');
  return h;
}
function kc(l, v, c, s, on) { return '<div class="kpi ' + c + '" role="button" tabindex="0" onclick="' + on + '"><div class="kl">' + l + '</div><div class="kv">' + v + '</div><div class="ks">' + (s || 'ver lançamentos') + '</div></div>'; }
window.folhaVer = function (s) { despTab = 'contas'; despM = folhaM || mesAtual(); despC = CAT_FUNC; despS = s; render(); };
window.despVer = function (s) { despM = '*'; despC = ''; despS = s; render(); };
function pgRec() {
  var l = base().rec.filter(function (r) { return !r.fim || r.fim >= mesAtual(); });
  return '<div class="card"><h2>Despesas que se repetem todo mês</h2><p class="sm mu">O sistema lança sozinho o mês atual e o próximo. Para mudar o valor, abra uma conta do mês e escolha “este e os próximos”.</p>' + (l.length ? '<div class="flista">' + l.map(function (r) { return '<div class="fl"><span><b>' + esc(r.desc) + '</b><small>' + esc(r.cat) + ' · dia ' + r.dia + ' · desde ' + nomeMes(r.ini) + (r.fim ? ' · termina em ' + nomeMes(r.fim) : '') + '</small></span><span class="fv">' + (r.valor == null ? 'valor varia' : brl(r.valor)) + '</span>' + (r.fim ? '' : '<button class="btn sm" onclick="encerrarRec(' + r.id + ')">Encerrar</button>') + '</div>'; }).join('') + '</div>' : N.vazio('Nenhuma despesa repetida. Ao cadastrar uma despesa, escolha “Todo mês”.', '<button class="btn sm p" onclick="dlgDespesa(0,{rep:\'mes\'})">+ Despesa de todo mês</button>')) + '</div>';
}
var dspEd = null, dspCh = null; // despesa em edição e a última escolha de categoria/veículo
window.dlgDespesa = function (id, pre) {
  var f = id ? getL(id) : null, pp = f ? pagoParte(f) : 0; pre = pre || {}; arqs = [];
  dspEd = f; dspCh = null; var cat = f ? catDe(f) : pre.os ? CAT_PECA : 'Aluguel', os = f ? f.os : pre.os || null, dir = f ? direta(f) || !!f.varios : !!pre.os, m = f ? compDe(f) : (despM && despM !== '*' ? despM : mesAtual());
  var h = '<div class="fg" id="despCampos">' + fld('Categoria', '<select id="ds_c" onchange="despCampos()">' + '<optgroup label="Da oficina">' + opts(NOMES_CAT, dir ? '' : cat) + '</optgroup><optgroup label="De um veículo">' + opts([CAT_PECA, CAT_DIR], dir ? cat : '') + '</optgroup></select>') +
    fld('Valor (R$)', '<input id="ds_v" inputmode="decimal" placeholder="0,00" value="' + (f && !f.semValor ? txtV(c2(f.valor + pp)) : '') + '"><small class="dica" id="ds_vd">' + (pp ? 'Valor total desta conta. Já foram pagos ' + brl(pp) + ', que continuam registrados.' : 'Se ainda não sabe, deixe vazio: a conta fica marcada como “sem valor”.') + '</small>') + fld('Descrição', '<input id="ds_d" maxlength="120" placeholder="Opcional: usa o nome da categoria" value="' + esc(f ? f.desc : '') + '">', 1) +
    '<label class="f full" id="ds_osw">Veículo<select id="ds_os" onchange="despCampos()"><option value="*"' + (dir && !os ? ' selected' : '') + '>Vários veículos</option>' + osOpts(os || '', 0) + '</select></label>' +
    '<label class="f full" id="ds_fw">Funcionário<select id="ds_f"><option value="">Escolha</option>' + FUNC.map(function (x) { return '<option value="' + x.id + '"' + (f && f.func === x.id ? ' selected' : '') + '>' + esc(x.nome) + '</option>'; }).join('') + '<option value="*"' + (f && !f.func ? ' selected' : '') + '>Folha inteira em um valor só</option></select></label>' +
    '<label class="f chk full" id="ds_sw"><input type="checkbox" id="ds_s"> <span id="ds_st"></span></label>' +
    fld('Mês de competência', selMes('ds_m', m, -24, 12)) + fld('Vencimento', '<input type="date" id="ds_ve" value="' + isoD(f ? f.venc : diaNoMes(m, HOJE.getDate())) + '">') +
    (f ? '' : fld('Repetir', '<select id="ds_r" onchange="despCampos()"><option value="">Só esta vez</option><option value="mes"' + (pre.rep === 'mes' ? ' selected' : '') + '>Todo mês</option><option value="parc">Parcelada</option></select>') + '<label class="f" id="ds_nw">Número de parcelas<input type="number" inputmode="numeric" id="ds_n" min="2" max="60" value="2"><small class="dica">O valor acima é o total; ele é dividido entre as parcelas.</small></label>') +
    '<label class="f">Pago em<input type="date" id="ds_p" value="' + (f && f.pag ? isoD(f.pag) : '') + '"><small class="dica">Deixe vazio se ainda não pagou.</small></label>' +
    (f && f.rec ? fld('Aplicar alteração', '<select id="ds_ap"><option value="">Só neste mês</option><option value="prox">Neste e nos próximos</option></select>') : '') + '</div>' +
    '<details class="mt"' + (f && (f.obs || (f.anexos || []).length) ? ' open' : '') + '><summary>Mais detalhes: anexos, observação, fornecedor</summary><div class="fg mt">' + fld('Boleto ou comprovante', '<input type="file" id="ds_a" accept="application/pdf,image/jpeg,image/png,image/webp" multiple><small class="dica">PDF ou foto, até 10 MB.</small>') +
    (f && f.anexos && f.anexos.length ? '<div class="f">Anexos<div>' + f.anexos.map(function (a, i) { return '<div class="row sm anx"><a href="#" onclick="abrirAnexo(' + f.id + ',' + i + ');return false">' + esc(a.n) + '</a><button type="button" class="btn sm" onclick="tirarAnexo(' + f.id + ',' + i + ')">Remover</button></div>'; }).join('') + '</div></div>' : '') +
    fld('Fornecedor', '<input id="ds_pa" maxlength="80" value="' + esc(f && f.parte !== '—' ? f.parte : '') + '">') + fld('Forma de pagamento', '<select id="ds_fo">' + opts(FORMAS, f ? f.forma : 'Boleto') + '</select>') + '<label class="f" id="ds_tw">Tipo<select id="ds_t"><option value="">Pela categoria</option><option value="fixa"' + (f && f.tipo === 'fixa' ? ' selected' : '') + '>Fixa</option><option value="variavel"' + (f && f.tipo === 'variavel' ? ' selected' : '') + '>Variável</option></select></label>' + fld('Observações', '<textarea id="ds_o" maxlength="500">' + esc(f ? f.obs || '' : '') + '</textarea>', 1) + '</div></details>';
  showDlg(f ? 'Despesa' : 'Nova despesa', h, (f ? '<button class="btn" onclick="excluirL(' + f.id + ')">Excluir</button>' + bDesf(f) : '') + '<button class="btn p" onclick="salvarDespesa(' + (f ? f.id : 0) + ')">Salvar</button>'); despCampos();
};
window.despCampos = function () {
  var c = val('ds_c'), dir = c === CAT_PECA || c === CAT_DIR, o = dir && val('ds_os') !== '*' ? getOS(val('ds_os')) : null, novo = !!$('ds_r');
  var vd = $('ds_vd'); if (vd && !dspEd) vd.textContent = c === 'Boletos' || c === 'Materiais e insumos' ? 'Boleto de peça de um carro? Use a categoria “Peças de veículos”, para não contar duas vezes.' : 'Se ainda não sabe, deixe vazio: a conta fica marcada como “sem valor”.';
  $('ds_osw').hidden = !dir; $('ds_fw').hidden = c !== CAT_FUNC; $('ds_tw').hidden = dir;
  if (novo) { var fu = c === CAT_FUNC; $('ds_r').options[1].disabled = fu || dir; $('ds_r').options[2].disabled = fu; if (fu || (dir && val('ds_r') === 'mes')) $('ds_r').value = ''; $('ds_nw').hidden = val('ds_r') !== 'parc'; }
  var k = c === CAT_PECA ? 'custoPecas' : 'outros', at = o ? campo(o, k) : null, ed = dspEd, ja = o && k === 'custoPecas' ? sugestaoPecas(o, ed) : 0; $('ds_sw').hidden = !dir;
  var ch = c + '|' + val('ds_os'); if (!dir || ch === dspCh) { dspCh = ch; return; } dspCh = ch; // só sugere quando a escolha muda, para não desfazer o que a pessoa marcou
  if (!o) { var dentroOs = ed && ed.os && !ed.somou && direta(ed) && getOS(ed.os) && campo(getOS(ed.os), chaveSoma(ed)) != null; $('ds_s').checked = ed && ed.varios ? !ed.direto : !dentroOs; $('ds_st').textContent = dentroOs ? 'Contar como despesa do mês. Esta conta já está no custo informado da OS ' + ed.os + ': marque só se você for tirar o valor de lá em Valores.' : 'Contar como despesa do mês. Desmarque só se este gasto já está nos custos informados em cada veículo.'; return; }
  var mesma = ed && ed.os === o.id && chaveSoma(ed) === k, geral = ed && !direta(ed);
  var jaDentro = ed && ed.os && !ed.somou && direta(ed) && !mesma && getOS(ed.os) && campo(getOS(ed.os), chaveSoma(ed)) != null; // o valor já está no custo informado do veículo de origem
  if (jaDentro) { $('ds_s').checked = false; $('ds_st').textContent = 'Somar ao custo. Esta conta já faz parte do custo informado da OS ' + ed.os + ': marque só se você for tirar o valor de lá em Valores.'; return; }
  $('ds_s').checked = mesma ? !!ed.somou : at == null && ja ? false : geral || !!(ed && ed.somou) || at == null;
  $('ds_st').textContent = mesma && !ed.somou ? 'Somar ao custo do veículo. Hoje esta conta já faz parte do custo informado' + (at == null ? '.' : ' (' + brl(at) + ').') : at == null || (mesma && ed.somou) ? 'Somar ao custo do veículo.' + (ja ? ' Já há ' + brl(ja) + ' em peças registradas: marque só se esta conta é de outras peças.' : '') : 'Somar ao custo do veículo (já informado: ' + brl(at) + '). ' + ((ed && ed.somou) || geral ? 'Desmarque só se' : 'Deixe desmarcado se') + ' esta conta já faz parte desse valor.';
};
// fixa o que já estava lançado na versão anterior antes de mexer nas contas ligadas: o custo do veículo não pode mudar por causa da edição
function fixarLeg(o) { if (!o || !(o.custos || []).length || campo(o, 'outros') != null) return; var b = base(), v = custosLeg(o); b.os[o.id] = b.os[o.id] || { orcado: orcado(o) }; b.os[o.id].outros = v; }
function pagoParte(f) { return c2(sum(FIN.filter(function (x) { return x.parteDe === f.id && x.pag; }), function (x) { return x.valor; })); }
function mesRec(f) { return f.rm || compDe(f); } // mês em que a repetição gerou a conta; continua o mesmo se a competência for corrigida
function somarCusto(o, k, v, ini) { var b = base(), f = b.os[o.id] = b.os[o.id] || { orcado: orcado(o) }; if (f[k] == null) { f[k] = k === 'outros' ? custosLeg(o) : ini || 0; f[k + 'Auto'] = true; } f[k] = c2(Math.max(0, f[k] + v)); }
function chaveSoma(f) { return f.cat === 'Peças' ? 'custoPecas' : 'outros'; }
function tirarSoma(f) { var o = f.os && getOS(f.os), v = f.somou, k = chaveSoma(f); delete f.somou; if (!v || !o) return; somarCusto(o, k, -v); var r = fo(o); // o valor só existia por causa das contas somadas: volta a "não informado"
  if (r[k + 'Auto'] && !FIN.some(function (x) { return x.somou && x.os === o.id && chaveSoma(x) === k; })) { r[k] = null; delete r[k + 'Auto']; } }
window.salvarDespesa = function (id) {
  var c = val('ds_c'), dir = c === CAT_PECA || c === CAT_DIR, v = ler('ds_v'), ve = parseD(val('ds_ve')), pg = parseD(val('ds_p')), m = val('ds_m'), rep = val('ds_r'), n = parseInt(val('ds_n'), 10), fu = c === CAT_FUNC ? val('ds_f') : '', f = id ? getL(id) : null;
  if (v != null && !(v > 0)) return toast('Confira o valor', 1);
  if (!ve) return toast('Informe o vencimento', 1);
  var pp = f ? pagoParte(f) : 0; if (pp && !(v > pp + 0.009)) return toast('Já foram pagos ' + brl(pp) + ' desta conta. O total precisa ser maior que isso; se não falta pagar nada, exclua o saldo.', 1); if (pp) v = c2(v - pp); // daqui em diante, v é o que falta
  if (pg > HOJE) return toast('A data do pagamento não pode ser no futuro', 1);
  if (v == null && (pg || rep === 'parc' || dir)) return toast('Informe o valor', 1);
  if (c === CAT_FUNC && !fu) return toast('Escolha o funcionário', 1);
  if (c === CAT_FUNC && rep) return toast('Para a folha se repetir, use o “Automático” na aba Funcionários', 1);
  if (f && f.rec && dir && val('ds_ap') === 'prox') return toast('Conta de veículo não se repete todo mês. Escolha “Só neste mês”.', 1);
  if (rep === 'parc' && !(n >= 2 && n <= 60)) return toast('Informe de 2 a 60 parcelas', 1);
  var os = dir && val('ds_os') !== '*' ? +val('ds_os') : null, marca = dir && $('ds_s').checked, func = fu && fu !== '*' ? +fu : null, desc = val('ds_d') || (func ? 'Salário — ' + N.nomeFunc(func) : c) + (os ? ' (OS ' + os + ')' : '');
  var mesmo = f && f.func === func && compDe(f) === m;
  if (func && !mesmo && !(f && f.nat === 'extra') && FIN.some(function (x) { return x !== f && x.t === 'p' && !direta(x) && !x.func && catDe(x) === CAT_FUNC && compDe(x) === m; })) return toast('A folha de ' + nomeMes(m) + ' já foi lançada em um valor só. Exclua aquele lançamento antes, senão conta duas vezes.', 1);
  if (func && !mesmo && FIN.some(function (x) { return x !== f && x.func === func && x.nat === 'salario' && compDe(x) === m; }) && !(f && f.nat === 'extra')) return toast('O salário deste funcionário em ' + nomeMes(m) + ' já está lançado. Use a aba Funcionários para registrar o pagamento.', 1);
  if (c === CAT_FUNC && !func && !(f && !f.func) && FIN.some(function (x) { return x !== f && x.t === 'p' && x.func && compDe(x) === m; })) return toast('Já há salários lançados por funcionário em ' + nomeMes(m) + '. Lançar a folha inteira contaria duas vezes.', 1);
  if (!f && FIN.some(function (x) { return x.t === 'p' && compDe(x) === m && c2(x.valor) === c2(v) && x.desc.trim().toLowerCase() === desc.trim().toLowerCase(); }) && !confirm('Já existe “' + desc + '” com este valor em ' + nomeMes(m) + '. Lançar outra?')) return;
  if (!f && !dir && (c === 'Boletos' || c === 'Materiais e insumos') && v > 0) { var dp = OS.find(function (o) { return !recusada(o) && (campo(o, 'custoPecas') === c2(v) || FIN.some(function (x) { return x.t === 'p' && x.os === o.id && x.cat === 'Peças' && x.valor === c2(v); })); });
    if (dp && !confirm('A OS ' + dp.id + ' (' + dp.veiculo + ') já tem ' + brl(v) + ' de peças. Se este boleto é dessas peças, cancele: use “Peças de veículos” ou pague a conta que já existe, senão o valor conta duas vezes. Salvar mesmo assim como despesa geral?')) return; }
  var dados = { t: 'p', cat: dir ? (c === CAT_PECA ? 'Peças' : 'Serviços') : c, comp: m, os: os, parte: val('ds_pa') || '—', forma: val('ds_fo'), obs: val('ds_o') }, alvo = f;
  if (val('ds_t') && !dir) dados.tipo = val('ds_t'); if (dir && !os) { dados.varios = true; if (!marca) dados.direto = true; } if (func) { dados.func = func; dados.nat = f && f.nat || 'salario'; }
  if (f && (f.parteDe || FIN.some(function (x) { return x.parteDe === f.id; })) && ((f.os || null) !== os || catDe(f) !== c || (dir && marca !== !!f.somou))) return toast('Esta conta foi paga em partes. Para mudar o veículo ou a categoria, desfaça os pagamentos antes.', 1);
  if (f) {
    if (f.pag && !pg) limpaPag(f);
    var venAnt = isoD(f.venc), velho = f.valor, vCat = f.cat, vOs = f.os, tinha = os ? sugestaoPecas(getOS(os), f) : 0, orig = mesRec(f); fixarLeg(getOS(vOs)); if (os) fixarLeg(getOS(os)); tirarSoma(f); if (f.rec) f.rm = orig; if (!dados.tipo) delete f.tipo; if (!dados.direto) delete f.direto; if (!dados.varios) delete f.varios; if (!func) { delete f.func; delete f.nat; }
    if (!dir && catDe(f) === c && !vOs) dados.cat = f.cat; // categoria não mudou: mantém o registro como estava
    Object.assign(f, dados, { desc: desc, valor: v == null ? 0 : c2(v), venc: ve, pag: pg }); if (v == null) f.semValor = true; else delete f.semValor;
    if (marca && os) { somarCusto(getOS(os), chaveSoma(f), f.valor, tinha); f.somou = f.valor; }
    if (velho !== f.valor) N.hist(f, 'Valor: ' + brl(velho) + ' → ' + brl(f.valor));
    if (f.rec && val('ds_ap') === 'prox') { var r = base().rec.find(function (x) { return x.id === f.rec; }); if (r) { Object.assign(r, { desc: desc, cat: f.cat, valor: v == null ? null : c2(f.valor + pagoParte(f)), parte: f.parte, forma: f.forma, tipo: f.tipo || null }); if (isoD(ve) !== venAnt) { r.dia = ve.getDate(); r.dm = difMes(ym(ve), orig); } FIN.slice().forEach(function (x) { if (x.rec !== r.id || x === f || x.pag || mesRec(x) <= orig) return; var pp = pagoParte(x), cx = compDe(x); deRec(r, mesRec(x), x); x.comp = cx; if (pp && r.valor != null) { x.valor = c2(r.valor - pp); if (x.valor <= 0) { FIN.splice(FIN.indexOf(x), 1); (r.pulados = r.pulados || []).push(mesRec(x)); } } }); } }
  } else {
    if (os) fixarLeg(getOS(os)); var jaTinha = os ? sugestaoPecas(getOS(os)) : 0, nv = function (x) { var y = Object.assign({ id: finSeq++, pag: null }, dados, x); FIN.push(y); return y; };
    if (rep === 'parc') { var tot = Math.round(v * 100), cada = Math.floor(tot / n), g = finSeq; for (var i = 0; i < n; i++) { var y = nv({ desc: desc + ' (' + (i + 1) + '/' + n + ')', valor: (i === n - 1 ? tot - cada * (n - 1) : cada) / 100, comp: somaMes(m, i), venc: diaNoMes(somaMes(ym(ve), i), ve.getDate()), pag: i ? null : pg, parc: { n: i + 1, de: n, g: g } }); if (!i) alvo = y; } }
    else { alvo = nv({ desc: desc, valor: v == null ? 0 : c2(v), venc: ve, pag: pg }); if (v == null) alvo.semValor = true;
      if (rep === 'mes') { var b = base(), rid = (b.seq = (b.seq || 0) + 1); b.rec.push({ id: rid, desc: desc, cat: c, valor: v == null ? null : c2(v), dia: ve.getDate(), dm: difMes(ym(ve), m), parte: alvo.parte, forma: alvo.forma, tipo: dados.tipo || null, ini: m, fim: null, pulados: [] }); alvo.rec = rid; alvo.rm = m; gerar(); } }
    if (os && marca) { somarCusto(getOS(os), chaveSoma(alvo), v, jaTinha); if (rep === 'parc') FIN.filter(function (x) { return x.parc && x.parc.g === alvo.parc.g; }).forEach(function (x) { x.somou = x.valor; }); else alvo.somou = c2(v); }
    if (os) getOS(os).hist.push({ dt: new Date(), quem: quem(), txt: 'Conta ligada ao veículo: ' + desc });
    logA('🧾', 'Despesa lançada: ' + desc);
  }
  var arq = $('ds_a') ? Array.prototype.slice.call($('ds_a').files) : [];
  if (page === 'despesas' && despM !== '*') despM = m;
  closeDlg(); refresh(); toast('Despesa salva'); if (arq.length) enviarAnexos(alvo.id, arq);
};
/* ---------- repetição mensal ---------- */
function deRec(r, m, f) { f = f || { id: finSeq++, t: 'p', os: null, pag: null, rec: r.id, rm: m, comp: m, obs: '' }; Object.assign(f, { desc: r.desc, cat: r.cat, valor: r.valor || 0, venc: diaNoMes(somaMes(m, r.dm || 0), r.dia), parte: r.parte || '—', forma: r.forma || 'Boleto' }); if (r.tipo) f.tipo = r.tipo; else delete f.tipo; if (r.valor == null) f.semValor = true; else delete f.semValor; return f; }
// cria o que falta até o mês que vem. A chave (rec, comp) impede repetir, mesmo com dois aparelhos: quem grava depois recarrega e encontra pronto
function gerar() {
  if (!isAdm() || !V2R.fin) return 0; var n = 0, ate = somaMes(mesAtual(), 1), tem = {}; FIN.forEach(function (f) { if (f.rec) tem[f.rec + '|' + mesRec(f)] = 1; });
  base().rec.forEach(function (r) { for (var m = r.ini, i = 0; m <= ate && (!r.fim || m <= r.fim) && i < 240; m = somaMes(m, 1), i++) if (!tem[r.id + '|' + m] && (r.pulados || []).indexOf(m) < 0) { FIN.push(deRec(r, m)); n++; } });
  if (base().cfg.folhaAuto) n += lancarFolha(mesAtual(), 1);
  return n;
}
window.finGerar = function () { if (gerar()) persistir(); };
window.encerrarRec = function (id) { var r = base().rec.find(function (x) { return x.id === id; }); if (!r || !confirm('Parar de lançar “' + r.desc + '” a partir do mês que vem? O que já foi pago continua registrado.')) return; r.fim = mesAtual(); for (var i = FIN.length - 1; i >= 0; i--) if (FIN[i].rec === id && !FIN[i].pag && mesRec(FIN[i]) > r.fim) FIN.splice(i, 1); logA('🧾', 'Despesa mensal encerrada: ' + r.desc); refresh(); toast('Encerrada'); };
/* ---------- pagar, desfazer e excluir ---------- */
window.dlgPagar = function (id) {
  var f = getL(id); if (!f || f.pag) return; if (f.func) return dlgPagarFunc(f.func, compDe(f), f.id); var r = f.t === 'r';
  showDlg((r ? 'Receber: ' : 'Pagar: ') + esc(f.desc), '<div class="fg">' + fld(r ? 'Recebido em' : 'Pago em', '<input type="date" id="pg_d" value="' + isoD(HOJE) + '">') + fld('Valor (R$)', '<input id="pg_v" inputmode="decimal" value="' + (f.semValor ? '' : txtV(f.valor)) + '"><small class="dica">Se for só uma parte, o restante continua em aberto.</small>') + fld('Forma', '<select id="pg_f">' + opts(FORMAS, f.forma) + '</select>') + '</div>', '<button class="btn ok" onclick="salvarPagar(' + id + ')">' + (r ? 'Registrar recebimento' : 'Registrar pagamento') + '</button>');
};
function quitar(f, v, dt, forma) { if (f.t === 'p' && f.os) fixarLeg(getOS(f.os)); // parte do valor: separa em dois registros; a soma continua a mesma
  var x = f; if (!f.semValor && v < f.valor - 0.009) { x = Object.assign({}, f, { id: finSeq++, valor: c2(v), anexos: [], hist: [] }); if (f.somou) { x.somou = c2(v); f.somou = c2(f.somou - v); } x.parteDe = f.parteDe || f.id; delete x.rec; delete x.baixou; delete x.antes; delete x.juros; delete x.quit; f.valor = c2(f.valor - v); FIN.push(x); } else { if (f.semValor) f.antes = null; else if (v > f.valor + 0.009) f.antes = f.valor; if (!f.semValor && v > f.valor + 0.009) { N.hist(f, 'Pago ' + brl(v - f.valor) + ' a mais (juros ou multa)');
    if (direta(f)) { delete f.antes; f.juros = finSeq; FIN.push({ id: finSeq++, t: 'p', desc: 'Juros ou multa — ' + f.desc, cat: 'Outras despesas', os: null, comp: ym(dt), valor: c2(v - f.valor), venc: dt, pag: dt, parte: f.parte, forma: forma, obs: '' }); v = f.valor; } } // conta de veículo: o acréscimo é despesa da oficina, não custo do serviço
    f.valor = c2(v); delete f.semValor; }
  x.pag = dt; x.forma = forma; x.quit = true; N.hist(x, (x.t === 'r' ? 'Recebido em ' : 'Pago em ') + fd(dt)); if (x.t === 'r' && x.os && getOS(x.os)) { var o = getOS(x.os); o.recebido = c2((o.recebido || 0) + x.valor); } return x;
}
window.salvarPagar = function (id) {
  var f = getL(id), v = ler('pg_v'), dt = parseD(val('pg_d')); if (!f || f.pag) return closeDlg(); if (!(v > 0)) return toast('Informe um valor válido', 1); if (!dt || dt > HOJE) return toast('Confira a data', 1);
  if (!f.semValor && v > f.valor + 0.009 && !confirm('O valor é maior que o da conta (' + brl(f.valor) + '). Registrar a diferença como juros ou multa?')) return;
  quitar(f, v, dt, val('pg_f')); logA(f.t === 'r' ? '💰' : '🧾', (f.t === 'r' ? 'Recebido: ' : 'Pago: ') + f.desc + ' — ' + brl(v)); closeDlg(); refresh(); toast('Registrado: ' + brl(v));
};
function limpaPag(f) { if (f.juros) { var j = getL(f.juros); if (j) FIN.splice(FIN.indexOf(j), 1); } delete f.juros; delete f.antes; delete f.quit; delete f.recibo; }
function bDesf(f) { return podeDesfazer(f) ? '<button class="btn" onclick="desfazerPag(' + f.id + ')">Desfazer ' + (f.t === 'r' ? 'recebimento' : 'pagamento') + '</button>' : ''; }
// desfaz só o pagamento: a conta volta a ficar em aberto, com o valor que tinha
function podeDesfazer(f) { return !!f.pag && (f.t === 'p' || !!f.quit || !f.os) && !(f.baixou || []).length; }
function presoNaDevolucao(f) { var o = f && f.t === 'r' && f.pag && f.os && getOS(f.os); if (!o || !devolvidoOS(o) || recebidoOS(o) - f.valor > -0.009) return false; toast('Há devolução registrada deste veículo. Exclua antes a devolução (Fluxo de caixa).', 1); return true; }
window.desfazerPag = function (id) {
  if (presoNaDevolucao(getL(id))) return;
  var f = getL(id); if (!f || !podeDesfazer(f) || !confirm('Desfazer o ' + (f.t === 'r' ? 'recebimento' : 'pagamento') + ' de ' + brl(f.valor) + '? A conta volta a ficar em aberto.' + (f.recibo ? ' O recibo nº ' + nRec(f.recibo) + ' continua em Recibos.' : ''))) return;
  if (f.t === 'r' && f.os && getOS(f.os)) { var o = getOS(f.os); o.recebido = c2(Math.max(0, (o.recebido || 0) - f.valor)); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Recebimento desfeito: ' + brl(f.valor) }); }
  if (f.juros) { var j = getL(f.juros); if (j) FIN.splice(FIN.indexOf(j), 1); delete f.juros; }
  if (f.antes !== undefined) { if (f.antes == null) { f.semValor = true; f.valor = 0; } else f.valor = f.antes; delete f.antes; }
  f.pag = null; delete f.quit; delete f.recibo; N.hist(f, (f.t === 'r' ? 'Recebimento' : 'Pagamento') + ' desfeito');
  var raiz = f.parteDe ? getL(f.parteDe) : f;
  if (raiz && !raiz.pag && !raiz.semValor) FIN.filter(function (x) { return x !== raiz && x.parteDe === raiz.id && !x.pag && x.os === raiz.os && x.cat === raiz.cat && !!x.direto === !!raiz.direto; }).forEach(function (x) {
    raiz.valor = c2(raiz.valor + x.valor); if (x.somou) raiz.somou = c2((raiz.somou || 0) + x.somou); if ((x.anexos || []).length) raiz.anexos = (raiz.anexos || []).concat(x.anexos); FIN.splice(FIN.indexOf(x), 1); N.hist(raiz, 'Pagamento parcial de ' + brl(x.valor) + ' desfeito'); });
  logA('↩️', (f.t === 'r' ? 'Recebimento' : 'Pagamento') + ' desfeito: ' + f.desc + ' — ' + brl(f.valor)); closeDlg(); refresh(); toast('A conta voltou a ficar em aberto');
};
window.excluirL = function (id) {
  var f = getL(id), i = FIN.indexOf(f); if (presoNaDevolucao(f) || !f || !confirm('Excluir “' + f.desc + '” (' + brl(f.valor) + ')? ' + (podeDesfazer(f) ? 'Isto apaga a conta inteira. Se só o pagamento está errado, cancele e use “Desfazer pagamento”.' : f.rec ? 'Os outros meses continuam.' : direta(f) && f.os && !f.somou ? 'O custo do veículo não muda; se precisar, ajuste em Valores.' : 'Não dá para desfazer.'))) return;
  if (f.t === 'p' && f.os) fixarLeg(getOS(f.os)); tirarSoma(f); if (f.nat === 'salario') { var cf = base().cfg; (cf.pulaFolha = cf.pulaFolha || []).push(f.func + '|' + compDe(f)); }
  if (f.juros) { var jr = getL(f.juros); if (jr) FIN.splice(FIN.indexOf(jr), 1); }
  Object.keys(V2R.parc || {}).forEach(function (k) { if (V2R.parc[k].fin === f.id) delete V2R.parc[k].fin; });
  (f.baixou || []).forEach(function (b) { var x = getL(b.id); if (x && !x.pag) x.valor = c2(x.valor + b.valor); else FIN.push(Object.assign({}, b, { id: x ? finSeq++ : b.id })); }); // devolve a parcela prevista que este recebimento tinha baixado
  i = FIN.indexOf(f); if (f.t === 'r' && f.pag && f.os && getOS(f.os)) { var o = getOS(f.os); o.recebido = c2(Math.max(0, (o.recebido || 0) - f.valor)); o.hist.push({ dt: new Date(), quem: quem(), txt: 'Recebimento excluído: ' + brl(f.valor) }); }
  if (f.rec) { var r = base().rec.find(function (x) { return x.id === f.rec; }); if (r) (r.pulados = r.pulados || []).push(mesRec(f)); }
  if ((f.anexos || []).length) sb.storage.from('financeiro').remove(f.anexos.map(function (a) { return a.p; })).catch(function () {});
  FIN.splice(i, 1); logA('🗑️', 'Lançamento excluído: ' + f.desc + ' — ' + brl(f.valor)); closeDlg(); refresh(); toast('Excluído');
};
/* ---------- anexos (balde privado "financeiro"; só o administrador) ---------- */
var TIPOS_ANX = { 'application/pdf': 1, 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1 };
function enviarAnexos(id, l) {
  var ok = 0, erro = ''; return l.reduce(function (p, a) { return p.then(function () {
    if (!TIPOS_ANX[a.type]) { erro = '“' + a.name + '”: use PDF, JPG ou PNG.'; return; } if (a.size > 10485760) { erro = '“' + a.name + '” passa de 10 MB.'; return; }
    var cam = 'despesa/' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10) + '/' + (a.name.normalize('NFD').replace(/[^\w.-]+/g, '_').slice(-60) || 'arquivo');
    return sb.storage.from('financeiro').upload(cam, a, { contentType: a.type }).then(function (r) { if (r.error) { erro = /not found/i.test(r.error.message) ? 'os anexos ainda não foram ativados no banco.' : erroAmigavel(r.error); return; } var f = getL(id); if (f) { (f.anexos = f.anexos || []).push({ p: cam, n: a.name, dt: new Date() }); ok++; } }, function (e) { erro = erroAmigavel(e); });
  }); }, Promise.resolve()).then(function () { if (ok) refresh(); toast(erro ? 'A despesa foi salva, mas ' + (/^“/.test(erro) ? 'o anexo não: ' : '') + erro : plural(ok, 'anexo enviado', 'anexos enviados'), erro ? 1 : 0); });
}
window.abrirAnexo = function (id, i) { var a = (getL(id).anexos || [])[i], w = window.open('', '_blank'); sb.storage.from('financeiro').createSignedUrl(a.p, 120).then(function (r) { if (r.error || !r.data) { if (w) w.close(); return toast('Não foi possível abrir o anexo', 1); } if (w) w.location = r.data.signedUrl; else location.href = r.data.signedUrl; }); };
window.tirarAnexo = function (id, i) { var f = getL(id), a = f.anexos[i]; if (!confirm('Remover “' + a.n + '”?')) return; sb.storage.from('financeiro').remove([a.p]).then(function (r) { if (r.error) return toast('Não foi possível remover: ' + erroAmigavel(r.error), 1); f.anexos.splice(f.anexos.indexOf(a), 1); refresh(); dlgDespesa(id); toast('Anexo removido'); }); };

/* ================= pagamento dos funcionários (o mesmo registro das despesas) ================= */
var folhaM = null;
function daFolha(m) { var fim = mesD(somaMes(m, 1)); return FUNC.filter(function (f) { return f.tipo !== 'parceiro' && f.situ === 'Ativo' && (!f.adm || new Date(f.adm) < fim); }); }
function lancF(id, m) { return FIN.filter(function (f) { return f.t === 'p' && f.func === id && (!m || compDe(f) === m); }); }
function vencFolha(m) { return diaNoMes(somaMes(m, 1), base().cfg.diaFolha || 5); }
function novoSal(f, m, v) { var x = { id: finSeq++, t: 'p', desc: 'Salário — ' + f.nome, parte: f.nome, cat: CAT_FUNC, os: null, func: f.id, nat: 'salario', comp: m, valor: c2(v), venc: vencFolha(m), pag: null, forma: 'PIX', obs: '' }; FIN.push(x); return x; }
function lancarFolha(m, auto) { var pl = base().cfg.pulaFolha || [], l = folhaFaltando(m).filter(function (f) { return !auto || pl.indexOf(f.id + '|' + m) < 0; }); l.forEach(function (f) { novoSal(f, m, f.salario); }); return l.length; }
function recSolto(f, m) { var ini = mesD(m), fim = diaNoMes(somaMes(m, 1), 10); return RECIBOS.filter(function (r) { return r.nome === f.nome && RE_REC_FUNC.test(r.tipo) && new Date(r.data) >= ini && new Date(r.data) <= fim && !FIN.some(function (x) { return x.recibo === r.n; }); }); }
function pgFolha() {
  var m = folhaM || mesAtual(), l = daFolha(m); FUNC.forEach(function (f) { if (l.indexOf(f) < 0 && lancF(f.id, m).length) l.push(f); });
  var falta = folhaFaltando(m), tot = 0, pago = 0, inteira = FIN.filter(function (f) { return f.t === 'p' && !direta(f) && !f.func && catDe(f) === CAT_FUNC && compDe(f) === m; });
  var linhas = l.map(function (f) { var x = lancF(f.id, m), t = c2(sum(x, function (y) { return y.valor; })), p = c2(sum(x.filter(function (y) { return y.pag; }), function (y) { return y.valor; })), rs = recSolto(f, m).filter(function (r) { return /B[ôo]nus|Premia|Horas/.test(r.tipo) || !x.length || t - p > 0.009; }); tot += t; pago += p;
    return '<tr><td data-l="Funcionário"><a href="#" onclick="openFunc(' + f.id + ');return false"><b>' + esc(f.nome) + '</b></a><br><span class="sm mu">' + esc(f.cargo) + '</span>' + rs.map(function (r) { return '<br><button class="btn sm" onclick="dlgPagarFunc(' + f.id + ',\'' + m + '\',0,' + r.n + ')">Lançar recibo nº ' + nRec(r.n) + ' (' + brl(r.bruto - r.desc) + ')</button>'; }).join('') + '</td><td class="n" data-l="Salário">' + (f.salario > 0 ? brl(f.salario) : f.semSalario ? '<button class="btn sm" onclick="semSal(' + f.id + ',0)">Não recebe · mudar</button>' : '<button class="btn sm" onclick="dlgSal(' + f.id + ')">Informar</button>') + '</td><td class="n" data-l="Lançado">' + (x.length ? brl(t) : '—') + '</td><td class="n" data-l="Pago">' + brl(p) + '</td><td class="n" data-l="Pendente"><b>' + (x.length ? brl(t - p) : '—') + '</b></td><td>' + (x.length && t - p < 0.01 ? '<span class="b ok">Pago</span> ' : '') + '<button class="btn sm' + (x.length && t - p < 0.01 ? '' : ' ok') + '" onclick="dlgPagarFunc(' + f.id + ',\'' + m + '\')">' + (x.length && t - p < 0.01 ? 'Extra' : 'Pagar') + '</button></td></tr>'; }).join('');
  var h = '<div class="filters">' + fld('Mês trabalhado', selMes('fl_m', m, -24, 1).replace('<select', '<select onchange="folhaMes(this.value)"')) + (falta.length ? '<button class="btn p" onclick="gerarFolha()">Lançar salários de ' + nomeMes(m) + ' (' + falta.length + ')</button>' : '') + '</div>';
  if (inteira.length) h += '<div class="al warn"><span>A folha de ' + nomeMes(m) + ' já foi lançada em um valor só (' + brl(sum(inteira, function (f) { return f.valor; })) + '). Para controlar por funcionário, exclua esse lançamento em Contas antes, senão o valor conta duas vezes.</span></div>';
  h += '<div class="kpis k4">' + kc('Folha lançada', brl(tot), '', nomeMes(m), "folhaVer('')") + kc('Pago', brl(pago), 'ok', '', "folhaVer('paga')") + kc('Pendente', brl(tot - pago), tot - pago > 0.009 ? 'warn' : 'ok', 'vence em ' + fd(vencFolha(m)), "folhaVer('aberto')") + '</div>';
  h += '<div class="tw cel" id="folhaTab"><table><thead><tr><th>Funcionário</th><th class="n">Salário</th><th class="n">Lançado</th><th class="n">Pago</th><th class="n">Pendente</th><th></th></tr></thead><tbody>' + (linhas || '<tr><td colspan="6" class="empty">Nenhum funcionário ativo. Cadastre em Equipe.</td></tr>') + '</tbody></table></div>';
  return h + '<div class="card mt"><h2>Automático</h2><div class="row" style="gap:18px;align-items:flex-end"><label class="chk"><input type="checkbox" id="fl_auto"' + (base().cfg.folhaAuto ? ' checked' : '') + ' onchange="folhaCfg()"> Lançar os salários cadastrados todo mês</label><label class="f" style="max-width:150px">Dia do pagamento<input type="number" id="fl_dia" min="1" max="31" value="' + (base().cfg.diaFolha || 5) + '" onchange="folhaCfg()"></label></div>' + N.nota('Cada pagamento daqui já é uma despesa da categoria “' + CAT_FUNC + '”. Não lance de novo em Contas. O dia do pagamento é no mês seguinte ao trabalhado.') + '</div>';
}
window.dlgSal = function (id) { var f = FUNC.find(function (x) { return x.id === id; }); showDlg('Salário de ' + esc(f.nome), '<div class="fg">' + fld('Salário mensal (R$)', '<input id="sl_v" inputmode="decimal" value="' + (f.salario ? txtV(f.salario) : '') + '">') + '</div>', '<button class="btn" onclick="semSal(' + id + ',1)">Não recebe salário</button><button class="btn p" onclick="salvarSal(' + id + ')">Salvar</button>'); };
window.salvarSal = function (id) { var v = ler('sl_v'); if (!(v > 0)) return toast('Informe um valor válido', 1); var f = FUNC.find(function (x) { return x.id === id; }); f.salario = v; delete f.semSalario; closeDlg(); refresh(); toast('Salário cadastrado'); };
window.semSal = function (id, s) { var f = FUNC.find(function (x) { return x.id === id; }); if (s) f.semSalario = true; else delete f.semSalario; closeDlg(); refresh(); toast('Salvo'); };
window.folhaMes = function (m) { folhaM = m; render(); };
window.folhaCfg = function () { var c = base().cfg, dd = parseInt(val('fl_dia'), 10); if (!(dd >= 1 && dd <= 31)) return toast('Dia entre 1 e 31', 1); c.folhaAuto = $('fl_auto').checked; c.diaFolha = dd; gerar(); EDITANDO = false; refresh(); toast('Salvo'); };
window.gerarFolha = function () { var m = folhaM || mesAtual(), n = lancarFolha(m); if (n) logA('💸', 'Folha de ' + nomeMes(m) + ' lançada (' + n + ')'); refresh(); toast(n ? plural(n, 'salário lançado', 'salários lançados') : 'Nada a lançar', n ? 0 : 1); };
window.dlgPagarFunc = function (id, m, lanc, rec) {
  var f = FUNC.find(function (x) { return x.id === id; }), x = lancF(id, m), ab = x.filter(function (y) { return !y.pag && y.nat === 'salario'; }), p = c2(sum(ab, function (y) { return y.valor; })), temSal = x.some(function (y) { return y.nat === 'salario'; }), r = rec ? RECIBOS.find(function (y) { return y.n === rec; }) : null, e = lanc && getL(lanc) && getL(lanc).nat === 'extra' ? getL(lanc) : null;
  var sug = r ? c2(r.bruto - r.desc) : e ? e.valor : temSal ? p : f.salario || null, ex = e || (temSal && p < 0.01) || (r && /B[ôo]nus|Premia|Horas/.test(r.tipo));
  showDlg('Pagar ' + esc(f.nome) + ' · ' + nomeMes(m), '<div class="sum3"><div><small>Salário lançado</small><b>' + brl(sum(x.filter(function (y) { return y.nat === 'salario'; }), function (y) { return y.valor; })) + '</b></div><div><small>Já pago</small><b style="color:var(--ok)">' + brl(sum(x.filter(function (y) { return y.pag; }), function (y) { return y.valor; })) + '</b></div><div><small>Pendente</small><b style="color:var(--warn)">' + brl(p) + '</b></div></div><div class="fg">' + fld('O que é', '<select id="pf_n">' + NATS.map(function (n) { return '<option value="' + n[0] + '"' + ((n[0] === 'extra') === !!ex ? ' selected' : '') + '>' + n[1] + '</option>'; }).join('') + '</select>') + fld('Valor pago (R$) *', '<input id="pf_v" inputmode="decimal" value="' + (sug ? txtV(sug) : '') + '"><small class="dica">Menor que o pendente = adiantamento; o resto continua em aberto.</small>') + fld('Pago em', '<input type="date" id="pf_d" value="' + isoD(r ? new Date(r.data) : HOJE) + '">') + fld('Forma', '<select id="pf_f">' + opts(FORMAS, r ? r.forma : 'PIX') + '</select>') + fld('Observação', '<input id="pf_o" maxlength="120" value="' + (r ? 'Recibo nº ' + nRec(r.n) : '') + '">', 1) + '</div>' + (r ? '' : '<label class="chk mt"><input type="checkbox" id="pf_r"> Gerar recibo para assinar</label>') +
    (x.length ? '<h3>Lançamentos do mês</h3><div class="flista">' + x.map(function (y) { return '<button type="button" onclick="dlgDespesa(' + y.id + ')"><span><b>' + esc(y.desc) + '</b><small>' + (y.pag ? 'pago em ' + fd(y.pag) : 'vence em ' + fd(y.venc)) + (y.obs ? ' · ' + esc(y.obs) : '') + '</small></span><span class="fv">' + brl(y.valor) + '</span></button>'; }).join('') + '</div>' : ''), '<button class="btn ok" onclick="salvarPagarFunc(' + id + ',\'' + m + '\',' + (e ? e.id : 0) + ',' + (rec || 0) + ')">Registrar pagamento</button>');
};
window.salvarPagarFunc = function (id, m, ext, rec) {
  var f = FUNC.find(function (x) { return x.id === id; }), v = ler('pf_v'), dt = parseD(val('pf_d')), nat = val('pf_n'), fo_ = val('pf_f'), pg; if (!(v > 0)) return toast('Informe um valor válido', 1); if (!dt || dt > HOJE) return toast('Confira a data', 1); v = c2(v);
  if (rec && FIN.some(function (x) { return x.recibo === rec; })) return toast('Este recibo já foi lançado', 1);
  if (nat === 'salario') {
    if (FIN.some(function (x) { return x.t === 'p' && !direta(x) && !x.func && catDe(x) === CAT_FUNC && compDe(x) === m; }) && !confirm('A folha de ' + nomeMes(m) + ' já foi lançada em um valor só. Registrar também por funcionário vai contar duas vezes. Continuar?')) return;
    var x = lancF(id, m), ab = x.filter(function (y) { return !y.pag && y.nat === 'salario'; }), tem = x.some(function (y) { return y.nat === 'salario'; });
    if (!tem) ab = [novoSal(f, m, Math.max(f.salario || 0, v))];
    if (v > sum(ab, function (y) { return y.valor; }) + 0.009) return toast('Maior que o salário pendente. Para pagar a mais, escolha “Extra”.', 1);
    var resta = v; ab.forEach(function (y) { if (resta < 0.01) return; var q = Math.min(resta, y.valor); pg = quitar(y, q, dt, fo_); resta = c2(resta - q); });
  } else if (ext && getL(ext) && !getL(ext).pag) pg = quitar(getL(ext), v, dt, fo_);
  else { var ja = rec && FIN.find(function (y) { return y.func === id && y.nat === 'extra' && !y.pag && compDe(y) === m && c2(y.valor) === v; });
    if (ja) pg = quitar(ja, v, dt, fo_); else { pg = novoSal(f, m, v); pg.nat = 'extra'; pg.desc = 'Extra — ' + f.nome; pg.venc = dt; quitar(pg, v, dt, fo_); } }
  if (val('pf_o')) pg.obs = val('pf_o'); if (rec) pg.recibo = rec;
  else if ($('pf_r') && $('pf_r').checked) { var parcial = nat === 'salario' && lancF(id, m).some(function (y) { return !y.pag && y.nat === 'salario'; }), n = recSeq++; RECIBOS.push({ n: n, tipo: nat === 'extra' ? 'Bônus' : parcial ? 'Adiantamento' : 'Salário mensal', nome: f.nome, ref: val('pf_o') || (nat === 'extra' ? 'pagamento extra' : 'salário de ' + nomeMes(m)), bruto: v, desc: 0, forma: fo_, data: dt }); pg.recibo = n; lastRecibo = n; toast('Pagamento registrado e recibo nº ' + nRec(n) + ' gerado em Recibos'); }
  logA('💸', 'Pagamento de ' + f.nome + ': ' + brl(v)); closeDlg(); refresh(); if (!pg.recibo || rec) toast('Pagamento registrado: ' + brl(v));
};
window.finFunc = function (f) { if (f.tipo === 'parceiro') return ''; var l = lancF(f.id).sort(function (a, b) { return compDe(a) < compDe(b) ? 1 : -1; }), pe = l.filter(function (x) { return !x.pag; }); return '<div class="card mt"><h2>Pagamentos <span class="row"><button class="btn sm ok" onclick="dlgPagarFunc(' + f.id + ',\'' + mesAtual() + '\')">Registrar pagamento</button></span></h2>' + (pe.length ? '<p class="sm">Pendente: <b>' + brl(sum(pe, function (x) { return x.valor; })) + '</b></p>' : '') + (l.length ? '<div class="flista">' + l.slice(0, 12).map(function (x) { return '<button type="button" onclick="dlgDespesa(' + x.id + ')"><span><b>' + nomeMes(compDe(x)) + ' · ' + (x.nat === 'extra' ? 'extra' : 'salário') + '</b><small>' + (x.pag ? 'pago em ' + fd(x.pag) : 'vence em ' + fd(x.venc)) + '</small></span><span class="fv">' + brl(x.valor) + ' ' + bSit(x) + '</span></button>'; }).join('') + '</div>' : N.vazio('Nenhum pagamento lançado.')) + '</div>'; };
window.finPagoFuncMes = function () { return sum(FIN.filter(function (f) { return f.t === 'p' && !direta(f) && catDe(f) === CAT_FUNC && sameMonth(f.pag); }), function (f) { return f.valor; }); };

/* ---------- usado por outras telas ---------- */
window.custoTotal = custosOS; window.lucro = lucroOS;
N.fin = { num: valorBR, orcado: orcado, aprovado: aprovado, receita: receita, custos: custosOS, lucro: lucroOS, margem: function (o) { return margemDe(lucroOS(o), receita(o)); }, completo: completo, faltas: faltas, recebido: recebidoOS, pendente: pendenteOS, apurar: apurar, fonte: fonte, aoReabrir: aoReabrir, previsao: previsao, saldoHoje: saldoHoje, prazos: prazos, dataFat: dataFat, situFin: situFin, aReceber: aReceber, aPagar: aPagar, compDe: compDe, catDe: catDe, direta: direta, somarCusto: somarCusto, gerar: gerar, entregue: entregue, periodo: per, NOMES_CAT: NOMES_CAT };
N.soAdmin(['dlgOrc', 'salvarOrc', 'finAprovar', 'finSemPecas', 'dlgReceb', 'salvarReceb', 'dlgReceita', 'salvarReceita', 'dlgDespesa', 'salvarDespesa', 'encerrarRec', 'dlgPagar', 'salvarPagar', 'excluirL', 'desfazerPag', 'abrirAnexo', 'tirarAnexo', 'folhaCfg', 'gerarFolha', 'dlgSal', 'salvarSal', 'semSal', 'dlgPagarFunc', 'salvarPagarFunc', 'finFonte', 'finFaturar', 'dlgCompl', 'salvarCompl', 'aprovarCompl', 'retirarCompl', 'dlgMov', 'salvarMov', 'dlgMovVer', 'excluirMov', 'dlgSaldo', 'salvarSaldo']);
})();
