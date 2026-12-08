/* Leitura do orçamento do Cilia (PDF gerado pelo Cilia Oficinas) — roda no navegador, sem enviar o arquivo a ninguém.
   Usa o texto do PDF com a posição de cada pedaço na página: cabeçalho por rótulo/valor e a tabela de
   "Peças e Mão de Obra" pelas colunas do cabeçalho (Operações, Qtd, Descrição/Código, Fornecimento, Preço…).
   Entrada: documento do pdf.js. Saída: objeto com veículo, cliente, itens e totais (nada é inventado:
   campo não encontrado fica vazio, e a soma das peças é conferida com o "Total Peças" do próprio PDF). */
(function (raiz) {
  'use strict';
  function valorBR(t) {
    var m = String(t || '').replace(/\s/g, '').match(/-?R?\$?-?([\d.]+,\d{2})/);
    return m ? Math.round(parseFloat(m[1].replace(/\./g, '').replace(',', '.')) * 100) / 100 : null;
  }
  function numBR(t) { var m = String(t || '').match(/^\d+[.,]\d+$/); return m ? parseFloat(String(t).replace(',', '.')) : null; }
  function limpa(t) { t = String(t || '').trim(); return t === '-' ? '' : t; }

  async function itensDaPagina(pagina) {
    var tc = await pagina.getTextContent();
    return tc.items.filter(function (i) { return i.str && i.str.trim(); }).map(function (i) {
      return { x: i.transform[4], y: i.transform[5], w: i.width || 0, s: i.str.trim() };
    });
  }
  // valor logo abaixo de um rótulo (mesma coluna)
  function abaixoDe(itens, rotulo, linhas) {
    var r = itens.find(function (i) { return i.s === rotulo; });
    if (!r) return '';
    var v = itens.filter(function (i) { return Math.abs(i.x - r.x) < 4 && i.y < r.y - 2 && i.y > r.y - 12 * (linhas || 1) - 2; })
      .sort(function (a, b) { return b.y - a.y; });
    return v.map(function (i) { return i.s; }).join(' ').trim();
  }
  // valor à direita de um rótulo (mesma linha)
  function aDireitaDe(itens, rotulo) {
    var r = itens.find(function (i) { return i.s === rotulo; });
    if (!r) return '';
    var v = itens.filter(function (i) { return i.x > r.x + 5 && Math.abs(i.y - r.y) <= 2.5; }).sort(function (a, b) { return b.x - a.x; });
    return v.length ? v[0].s : '';
  }

  async function lerOrcamentoCilia(doc) {
    var res = { titulo: '', placa: '', cor: '', chassi: '', km: '', cliente: '', cpf: '', email: '', telefone: '', orcamento: '', numero: '', data: '',
      seguradora: '', sinistro: '', itens: [], totalPecas: null, totalMO: null, totalGeral: null, horasMO: null, maoDeObra: [], avisos: [] };
    var colunas = null, todos = [];
    for (var n = 1; n <= doc.numPages; n++) {
      var itens = await itensDaPagina(await doc.getPage(n));
      todos.push(itens);
      if (n === 1) {
        var rPlaca = itens.find(function (i) { return i.s === 'Placa'; });
        if (rPlaca) res.titulo = itens.filter(function (i) { return i.y > rPlaca.y + 8; }).sort(function (a, b) { return b.y - a.y || a.x - b.x; }).map(function (i) { return i.s; }).join(' ').trim();
        res.placa = limpa(abaixoDe(itens, 'Placa')).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        res.cor = limpa(abaixoDe(itens, 'Cor'));
        res.chassi = limpa(abaixoDe(itens, 'Chassi'));
        res.km = limpa(abaixoDe(itens, 'Quilometragem'));
        res.cliente = limpa(abaixoDe(itens, 'Cliente', 2));
        res.cpf = limpa(abaixoDe(itens, 'CPF/CNPJ do Cliente'));
        res.email = limpa(abaixoDe(itens, 'E-mail'));
        res.telefone = limpa(abaixoDe(itens, 'Telefone'));
        res.seguradora = limpa(abaixoDe(itens, 'Seguradora'));
        res.sinistro = limpa(abaixoDe(itens, 'Sinistro') || abaixoDe(itens, 'Nº do Sinistro'));
        res.orcamento = limpa(abaixoDe(itens, 'Orçamento'));
        var mo = res.orcamento.match(/#?\s*(\d+)\s*-\s*(\d{2}\/\d{2}\/\d{4})/);
        if (mo) { res.numero = mo[1]; res.data = mo[2]; }
      }
      // cabeçalho da tabela (repete em cada página; se não repetir, usa o da página anterior)
      var hF = itens.find(function (i) { return i.s === 'Fornecimento'; });
      var acharH = function (t) { return itens.find(function (i) { return i.s === t && hF && Math.abs(i.y - hF.y) < 3; }); };
      if (hF && acharH('Qtd')) {
        colunas = { y: hF.y, qtd: acharH('Qtd').x, desc: (acharH('Descrição/Código') || {}).x, forn: hF.x, preco: (acharH('Preço') || {}).x };
      }
      if (!colunas) continue;
      var topo = hF ? colunas.y - 3 : Infinity;
      var fim = itens.find(function (i) { return i.s === 'Total Peças:'; });
      var base = fim ? fim.y + 2 : -Infinity;
      var naTabela = itens.filter(function (i) { return i.y < topo && i.y > base; });
      var ancoras = naTabela.filter(function (i) { return i.x >= colunas.qtd - 6 && i.x < colunas.desc - 3 && numBR(i.s) !== null; })
        .sort(function (a, b) { return b.y - a.y; });
      ancoras.forEach(function (a, k) {
        var acima = k > 0 ? (ancoras[k - 1].y + a.y) / 2 : a.y + 9, abaixo = k < ancoras.length - 1 ? (ancoras[k + 1].y + a.y) / 2 : a.y - 9;
        var linha = naTabela.filter(function (i) { return i.y <= acima && i.y > abaixo; });
        var ops = linha.filter(function (i) { return i.x < colunas.qtd - 6; }).sort(function (p, q) { return p.x - q.x; }).map(function (i) { return i.s; });
        var desc = linha.filter(function (i) { return i.x >= colunas.desc - 3 && i.x < colunas.forn - 5; }).sort(function (p, q) { return q.y - p.y || p.x - q.x; });
        var cod = desc.find(function (i) { return /^Cód:/.test(i.s); });
        var nome = desc.filter(function (i) { return i !== cod; }).map(function (i) { return i.s; }).join(' ').replace(/^[^\wÀ-ú]+/, '').trim();
        var forn = linha.filter(function (i) { return i.x >= colunas.forn - 5 && i.x < colunas.forn + 60; }).map(function (i) { return i.s; }).join(' ').trim();
        var dinheiro = linha.filter(function (i) { return i.x > colunas.forn + 60 && /R\$/.test(i.s); }).sort(function (p, q) { return p.x - q.x; });
        var op = { troca: false, ri: null, reparo: null, pintura: null };
        for (var j = 0; j < ops.length; j++) {
          var t = ops[j], h = numBR(ops[j + 1]);
          if (t === 'T') op.troca = true;
          else if (t === 'R&I') { op.ri = h; if (h !== null) j++; }
          else if (t === 'R') { op.reparo = h; if (h !== null) j++; }
          else if (t === 'P') { op.pintura = h; if (h !== null) j++; }
        }
        res.itens.push({
          qtd: numBR(a.s), nome: nome, codigo: cod ? cod.s.replace(/^Cód:\s*/, '').trim() : '', fornecimento: limpa(forn),
          preco: dinheiro.length ? valorBR(dinheiro[0].s) : null, precoLiquido: dinheiro.length ? valorBR(dinheiro[dinheiro.length - 1].s) : null,
          troca: op.troca, horasRI: op.ri, horasReparo: op.reparo, horasPintura: op.pintura
        });
      });
      if (fim) colunas = null;
    }
    var tudo = [].concat.apply([], todos);
    res.totalPecas = valorBR(aDireitaDe(tudo, 'Total Peças:'));
    res.totalMO = valorBR(aDireitaDe(tudo, 'Total M.O.'));
    res.totalGeral = valorBR(aDireitaDe(tudo, 'Total Geral'));
    var tmo = tudo.find(function (i) { return i.s === 'Total Mão de Obra'; });
    if (tmo) { var hh = tudo.find(function (i) { return Math.abs(i.y - tmo.y) <= 2.5 && /^h\s/.test(i.s); }); if (hh) res.horasMO = numBR(hh.s.replace(/^h\s*/, '')); }
    ['Funilaria', 'Vidraçaria', 'Tapeçaria', 'Elétrica', 'Mecânica', 'Pintura', 'Reparação', 'Serviços'].forEach(function (cat) {
      var r = tudo.find(function (i) { return i.s.indexOf(cat + ' (') === 0; });
      if (!r) return;
      var mesma = tudo.filter(function (i) { return Math.abs(i.y - r.y) <= 2.5 && i.x > r.x && i.x < r.x + 200; });
      var v = mesma.find(function (i) { return /R\$/.test(i.s); }), h = mesma.find(function (i) { return /^h\s/.test(i.s); });
      if (v || h) res.maoDeObra.push({ categoria: cat, valor: v ? valorBR(v.s) : 0, horas: h ? numBR(h.s.replace(/^h\s*/, '')) : 0 });
    });
    // conferências: nada é dado como certo sem bater com o próprio PDF
    if (!res.itens.length) res.avisos.push('Nenhum item encontrado. Confirme se é um orçamento do Cilia em PDF (não uma foto).');
    var soma = Math.round(res.itens.reduce(function (s, i) { return s + (i.precoLiquido || 0); }, 0) * 100) / 100;
    res.somaPecas = soma;
    res.confereTotal = res.totalPecas !== null && Math.abs(soma - res.totalPecas) < 0.01;
    if (res.totalPecas !== null && !res.confereTotal) res.avisos.push('A soma das peças lidas (' + soma.toFixed(2) + ') não bate com o Total Peças do PDF (' + res.totalPecas.toFixed(2) + '). Confira a tabela.');
    var m = (doc.numPages && tudo.find(function (i) { return /Peças e Mão de Obra \((\d+) itens?\)/.test(i.s); }));
    if (m) { var esperado = +m.s.match(/\((\d+) itens?\)/)[1]; res.itensEsperados = esperado; if (esperado !== res.itens.length) res.avisos.push('O PDF diz ' + esperado + ' itens, mas foram lidos ' + res.itens.length + '. Confira a tabela.'); }
    if (!res.placa) res.avisos.push('Placa não encontrada no PDF.');
    return res;
  }
  raiz.lerOrcamentoCilia = lerOrcamentoCilia;
  raiz.valorBR = valorBR;
  if (typeof module !== 'undefined') module.exports = { lerOrcamentoCilia: lerOrcamentoCilia, valorBR: valorBR };
})(typeof window !== 'undefined' ? window : globalThis);
