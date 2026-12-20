/* Impacto e Cia 2.0 — Painel da oficina (TV 16:9)
   Mostra só o operacional: quem está em qual serviço, veículos em produção, cabine e entregas do dia.
   Nunca mostra valores, salários, comissões, RH, telefones, dados do cliente ou rankings.
   Login próprio (papel "painel", só leitura) lê uma projeção publicada pelo escritório; o administrador
   também pode abrir a pré-visualização na própria tela. */
(function () {
'use strict';
var N = window.V2N;
var T = window.TV_TEMPOS = { rotacao: 15000, atualiza: 30000, semConexao: 120000 }; // ajustável nos testes

/* ---------- projeção (lista fechada de campos; nada além disto sai do escritório) ---------- */
function projecao() {
  var ctx = N.contexto(), hoje = isoD(HOJE), amanha = isoD(N.proximoDiaUtil(HOJE)), pl = (V2.plano || {})[hoje];
  function v(o) { return { os: o.id, modelo: String(o.veiculo || '').slice(0, 40), placa: N.placaParcial(o.placa) }; }
  var pessoas = N.funcAtivos().filter(function (f) { return f.principal || (f.comps || []).length; }).map(function (f) {
    var atual = V2.ativ.find(function (a) { return a.resp === f.id && N.situExec(a) === 'execucao'; });
    var prox = pl && pl.itens.find(function (i) { var a = N.getA(i.ativ); return i.func === f.id && a && a !== atual && N.situExec(a) === 'pendente'; });
    var pa = prox && N.getA(prox.ativ), disp = N.horasDisponiveis(f, HOJE) > 0;
    if (!disp && !atual) return null;
    return { nome: N.primeiroNome(f.id), agora: atual ? Object.assign({ servico: N.tipoNome(atual.tipo) }, v(getOS(atual.os))) : null, proxima: pa ? Object.assign({ servico: N.tipoNome(pa.tipo) }, v(getOS(pa.os))) : null };
  }).filter(Boolean);
  var veic = OS.filter(emProducao).sort(function (a, b) { return ORDEM.indexOf(et(b)) - ORDEM.indexOf(et(a)); }).map(function (o) {
    var s = N.situOS(o, ctx); return Object.assign(v(o), { etapa: nomeEtapa(o), situacao: s.txt, sk: s.k, atrasado: atrasado(o), prazo: o.previsao ? isoD(o.previsao) : null,
      motivo: s.k === 'resolucao' ? (N.pendAbertas(o.id).map(function (p) { return p.motivo; })[0] || s.txt) : null, prioridade: o.prioridade || 0 });
  });
  var ca = N.cabineAgora(), cp = N.cabineProxima();
  function cab(r) { if (!r) return null; var o = r.os && getOS(r.os); return { tipo: r.tipo, ini: r.ini, fim: r.fim, os: o ? o.id : null, modelo: o ? String(o.veiculo).slice(0, 40) : null }; }
  return {
    gerado: new Date().toISOString(), empresa: EMPRESA.nome, pessoas: pessoas, veiculos: veic, cabine: { agora: cab(ca), proxima: cab(cp), livreEm: N.cabineLivreEm().toISOString() },
    prontos: OS.filter(function (o) { return et(o) === 9; }).map(v),
    entregasHoje: OS.filter(function (o) { return emProducao(o) && o.previsao && isoD(o.previsao) === hoje; }).map(v),
    entregasAmanha: OS.filter(function (o) { return emProducao(o) && o.previsao && isoD(o.previsao) === amanha; }).map(v)
  };
}
window.projecaoPainel = projecao;

/* ---------- publicação automática (escritório → painel) ---------- */
var tPub = null, pubErro = null, pubUlt = null;
function publicar() {
  if (!isAdm() || !N.cfg().tvPublicar || !N.moduloAtivo('tv')) return Promise.resolve();
  return rpc('publicar_painel', { p_dados: projecao() }).then(function () { pubUlt = new Date(); pubErro = null; }, function (e) {
    pubErro = /publicar_painel|function|404|PGRST202/i.test((e && (e.message || e.code)) || '') ? 'A migração do painel ainda não foi aplicada no banco (ver supabase/migrations).' : erroAmigavel(e);
  });
}
var refreshOrig = window.refresh;
window.refresh = function () { var r = refreshOrig.apply(this, arguments); if (isAdm() && N.cfg().tvPublicar) { clearTimeout(tPub); tPub = setTimeout(publicar, 3000); } return r; };
window.publicarPainelAgora = function () { N.cfg().tvPublicar = true; persistir(); publicar().then(function () { render(); toast(pubErro ? pubErro : 'Painel publicado', !!pubErro); }); };
window.pararPublicacao = function () { N.cfg().tvPublicar = false; refresh(); toast('Publicação automática desligada'); };

/* ---------- página no menu (escritório) ---------- */
N.registrarPagina('tv', 'Painel da oficina (TV)', 1, function () {
  var c = N.cfg();
  var h = head('Painel da oficina (TV)', 'Tela para a televisão da oficina, em 16:9, sem nenhum dado financeiro, pessoal ou de cliente.', '<button class="btn p" onclick="abrirTV()">Abrir pré-visualização</button>');
  h += '<div class="grid g2"><div class="card"><h2>Como colocar na TV</h2><ol class="sm" style="line-height:1.7;padding-left:18px">' +
    '<li>Em Usuários e acesso, crie um login com o papel <b>Painel (só leitura)</b>.</li><li>Na TV (ou no computador ligado a ela), abra o endereço do sistema e entre com esse login.</li>' +
    '<li>O painel abre sozinho em tela cheia (tecla F11 no computador), atualiza a cada 30 segundos e alterna as telas a cada 15 segundos.</li>' +
    '<li>Se a internet cair, ele continua mostrando os últimos dados e avisa “sem conexão” no rodapé.</li></ol></div>' +
    '<div class="card"><h2>Publicação</h2><p class="sm">O login do painel não lê as OS: ele lê só um resumo que o escritório publica (veículo, placa parcial, etapa, quem está em qual serviço, cabine e entregas).</p>' +
    '<p>' + (c.tvPublicar ? '<span class="b ok">Publicação automática ligada</span>' : '<span class="b mut">Publicação desligada</span>') + (pubUlt ? ' <span class="sm mu">última: ' + fdhc(pubUlt) + '</span>' : '') + '</p>' +
    (pubErro ? '<div class="al bad">' + esc(pubErro) + '</div>' : '') +
    '<div class="row" style="gap:6px">' + (c.tvPublicar ? '<button class="btn" onclick="publicarPainelAgora()">Publicar agora</button><button class="btn" onclick="pararPublicacao()">Desligar</button>' : '<button class="btn p" onclick="publicarPainelAgora()">Ligar publicação</button>') + '</div>' +
    '<p class="sm mu mt">Enquanto o escritório estiver com o sistema aberto, cada alteração atualiza o painel.</p></div></div>';
  var p = projecao();
  h += '<div class="card mt"><h2>O que vai aparecer</h2><p class="sm">' + plural(p.pessoas.length, 'pessoa', 'pessoas') + ', ' + plural(p.veiculos.length, 'veículo em produção', 'veículos em produção') + ', ' + plural(p.prontos.length, 'pronto', 'prontos') + ', ' + plural(p.entregasHoje.length, 'entrega hoje', 'entregas hoje') + '.</p>' +
    '<p class="sm mu">Campos enviados: OS, modelo, placa parcial (' + esc(N.placaParcial('ABC1D23')) + '), etapa, situação, prazo, primeiro nome de quem está no serviço. Nunca: cliente, telefone, sinistro, valores, salários, comissões ou RH.</p></div>';
  return h;
});
N.soAdmin(['publicarPainelAgora', 'pararPublicacao']);

/* ---------- tela da TV ---------- */
var dados = null, ultOk = null, tela = 0, tRot = null, tAtu = null, tRel = null, fonte = null, pagVeic = 0;
function el() { var t = $('tv'); if (!t) { t = document.createElement('div'); t.id = 'tv'; t.setAttribute('aria-live', 'polite'); document.body.appendChild(t); } return t; }
function tag(txt, cls) { return '<span class="tag ' + (cls || '') + '">' + esc(txt) + '</span>'; }
function idV(x) { return '<span class="os">OS ' + x.os + '</span><span>' + esc(x.modelo) + ' · ' + esc(x.placa) + '</span>'; }
function telaEquipe(D) {
  var c = D.cabine || {}, ca = c.agora;
  return '<div class="tv-corpo"><section class="tv-bloco"><h2>Equipe agora</h2>' + (D.pessoas.length ? D.pessoas.map(function (p) {
    return '<div class="tv-pessoa"><b>' + esc(p.nome) + '</b><span class="agora">' + (p.agora ? esc(p.agora.servico) + ' · OS ' + p.agora.os + ' ' + esc(p.agora.modelo) : '<span class="tv-vazio">Livre</span>') + '</span>' +
      (p.proxima ? '<span class="prox">Próximo: ' + esc(p.proxima.servico) + ' · OS ' + p.proxima.os + ' ' + esc(p.proxima.modelo) + '</span>' : '') + '</div>';
  }).join('') : '<p class="tv-vazio">Ninguém escalado.</p>') + '</section><div class="tv-col"><section class="tv-bloco"><h2>Cabine de pintura</h2><div class="tv-cab">' +
    (ca ? tag(ca.tipo === 'pintura' ? 'Em uso' : ca.tipo === 'cura' ? 'Secagem' : ca.tipo === 'manutencao' ? 'Manutenção' : 'Indisponível', 'warn') + ' ' + (ca.os ? 'OS ' + ca.os + ' ' + esc(ca.modelo) : '') + '<br><span class="tv-vazio">até ' + hm(new Date(ca.fim)) + '</span>' : tag('Livre', 'ok')) +
    (c.proxima ? '<p class="tv-vazio" style="margin:.6vh 0 0">Próxima: ' + hm(new Date(c.proxima.ini)) + (c.proxima.os ? ' · OS ' + c.proxima.os + ' ' + esc(c.proxima.modelo) : '') + '</p>' : '') + '</div></section>' +
    '<section class="tv-bloco"><h2>Entregas hoje</h2>' + lista(D.entregasHoje, 'Nenhuma entrega prevista.') + '<h2 style="margin-top:1vh">Prontos para entrega</h2>' + lista(D.prontos, 'Nenhum.') + '</section></div></div>';
}
function lista(l, vazio) { return l.length ? l.slice(0, 6).map(function (x) { return '<div class="tv-linha">' + idV(x) + '</div>'; }).join('') + (l.length > 6 ? '<p class="tv-vazio">+' + (l.length - 6) + '</p>' : '') : '<p class="tv-vazio">' + vazio + '</p>'; }
function telaVeiculos(D) {
  var POR = 9, tot = Math.max(1, Math.ceil(D.veiculos.length / POR)); pagVeic = pagVeic % tot;
  var l = D.veiculos.slice(pagVeic * POR, pagVeic * POR + POR), meio = Math.ceil(l.length / 2);
  function bloco(x) { return x.map(function (v) { return '<div class="tv-linha">' + idV(v) + '<span style="flex:1"></span>' + tag(v.etapa) + ' ' + (v.atrasado ? tag('Atrasado', 'bad') : v.sk === 'resolucao' ? tag(v.motivo || 'Aguardando', 'bad') : v.sk === 'execucao' ? tag('Em execução', 'ok') : '') + '</div>'; }).join(''); }
  return '<div class="tv-corpo" style="grid-template-columns:1fr 1fr"><section class="tv-bloco"><h2>Veículos em produção' + (tot > 1 ? ' · ' + (pagVeic + 1) + '/' + tot : '') + '</h2>' + (l.length ? bloco(l.slice(0, meio)) : '<p class="tv-vazio">Nenhum veículo em produção.</p>') + '</section><section class="tv-bloco"><h2>&nbsp;</h2>' + bloco(l.slice(meio)) + '</section></div>';
}
function telaAtencao(D) {
  var res = D.veiculos.filter(function (v) { return v.sk === 'resolucao'; }), atr = D.veiculos.filter(function (v) { return v.atrasado; });
  return '<div class="tv-corpo" style="grid-template-columns:1fr 1fr"><section class="tv-bloco"><h2>Aguardando resolução</h2>' + (res.length ? res.slice(0, 9).map(function (v) { return '<div class="tv-linha">' + idV(v) + '<span style="flex:1"></span>' + tag(v.motivo || 'Aguardando', 'bad') + '</div>'; }).join('') : '<p class="tv-vazio">Nada parado.</p>') + '</section>' +
    '<div class="tv-col"><section class="tv-bloco"><h2>Atrasados</h2>' + (atr.length ? atr.slice(0, 5).map(function (v) { return '<div class="tv-linha">' + idV(v) + '<span style="flex:1"></span>' + tag(v.etapa) + '</div>'; }).join('') : '<p class="tv-vazio">Nenhum atrasado.</p>') + '</section>' +
    '<section class="tv-bloco"><h2>Entregas no próximo dia útil</h2>' + lista(D.entregasAmanha, 'Nenhuma prevista.') + '</section></div></div>';
}
var TELAS = [telaEquipe, telaVeiculos, telaAtencao];
function desenhar() {
  var t = el(), agora = new Date(), D = dados;
  var off = falhou && (!ultOk || agora - ultOk > T.semConexao);
  var corpo = D ? TELAS[tela % TELAS.length](D) : '<div class="tv-bloco"><p class="tv-vazio">' + (fonte === 'servidor' ? 'Aguardando a primeira publicação do escritório…' : 'Carregando…') + '</p></div>';
  t.innerHTML = '<header class="tv-top"><div class="tv-logo">IC</div><div><h1>' + esc((D && D.empresa) || 'Impacto e Cia') + '</h1><div class="sub">Painel da oficina</div></div><span class="sp"></span>' +
    '<div><div class="tv-hora">' + hm(agora) + '</div><div class="tv-data">' + agora.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }) + '</div></div></header>' + corpo +
    '<footer class="tv-rod"><span>' + (D ? 'Atualizado às ' + hm(new Date(D.gerado)) : '') + (D && D.simulado ? ' · demonstração: publicação simulada do escritório' : '') + (off ? ' · <span class="off">Sem conexão' + (D ? ': mostrando os últimos dados recebidos' : '') + '</span>' : '') + '</span><span>Tela ' + (tela % TELAS.length + 1) + ' de ' + TELAS.length + '</span><span>Desenvolvido por Gustavo Ferreira</span></footer>' +
    '<button class="tv-sair" onclick="sairTV()">' + (fonte === 'local' ? 'Fechar pré-visualização' : 'Sair') + '</button>';
}
var falhou = false;
function buscar() {
  if (fonte === 'local') { dados = projecao(); ultOk = new Date(); falhou = false; return Promise.resolve(); }
  return rpc('ler_painel').then(function (r) {
    if (!r && window.DEMO && !dados) r = simularEscritorioDemo();
    if (r) dados = r; ultOk = new Date(); falhou = false;
  }, function () { falhou = true; /* mantém os últimos dados e avisa depois de alguns minutos */ });
}
// SÓ NA DEMONSTRAÇÃO: se o escritório fictício ainda não publicou, monta a mesma projeção que ele publicaria (dados fictícios
// do próprio navegador), publica e limpa a memória. No sistema real o login do painel não tem como ler esses dados.
function simularEscritorioDemo() {
  var E = window.demoEscritorioSimulado; if (!E) return null;
  try { aplicar(E.operacional(), {}); var p = projecao(); p.simulado = true; E.publicar(p); return p; }
  catch (e) { return null; } finally { aplicar({}, {}); }
}
window.tvAtualizarAgora = function () { return buscar().then(desenhar); };
window.addEventListener('online', function () { if (fonte) window.tvAtualizarAgora(); });
function ligar(f) {
  fonte = f; tela = 0; pagVeic = 0; document.body.classList.add('modo-tv');
  buscar().then(desenhar);
  clearInterval(tRot); clearInterval(tAtu); clearInterval(tRel);
  tRot = setInterval(function () { if (tela % TELAS.length === 1 && dados && dados.veiculos.length > 9 * (pagVeic + 1)) pagVeic++; else { tela++; pagVeic = 0; } desenhar(); }, T.rotacao);
  tAtu = setInterval(function () { buscar().then(desenhar); }, T.atualiza);
  tRel = setInterval(function () { var h = $('tv') && $('tv').querySelector('.tv-hora'); if (h) h.textContent = hm(new Date()); }, 20000);
}
window.abrirTV = function () { if (!isAdm()) return; ligar('local'); };
window.iniciarPainelTV = function () { ligar('servidor'); return Promise.resolve(); };
window.sairTV = function () {
  clearInterval(tRot); clearInterval(tAtu); clearInterval(tRel); document.body.classList.remove('modo-tv');
  var f = fonte; fonte = null; dados = null; ultOk = null; falhou = false; var t = $('tv'); if (t) t.innerHTML = '';
  if (f === 'servidor') return sair(); render();
};
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fonte === 'local' && document.body.classList.contains('modo-tv')) sairTV(); });
})();
