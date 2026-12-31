// Backup completo e criptografado do Impacto e Cia (banco + fotos). Desenvolvido por Gustavo Ferreira.
//   node backup.mjs fazer ARQUIVO        lê tudo (transação só de leitura) e grava um único arquivo criptografado
//   node backup.mjs conferir ARQUIVO     decifra em memória e confere cada tabela e foto; não precisa de internet
//   node backup.mjs restaurar ARQUIVO    só em banco com a estrutura criada e SEM usuários; nunca sobrescreve
//   node backup.mjs restaurar-fotos ARQUIVO   continua só o envio das fotos, se ele tiver sido interrompido
//   node backup.mjs extrair ARQUIVO PASTA  abre em arquivos legíveis (SEM criptografia: apague depois)
// Senhas são digitadas na hora e nunca gravadas nem mostradas. Criptografia: scrypt + AES-256-GCM (do próprio Node).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const MAGICO = Buffer.from('ICBKP1\n'), BALDE = 'fotos-os', ANEXOS = '@financeiro/', CAB = MAGICO.length + 28;
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 2 ** 20 };
const AQUI = path.dirname(fileURLToPath(import.meta.url));
// do login, só o necessário para recriar as contas com as mesmas senhas (sessões abertas não são copiadas)
const LOGIN = ['auth.users', 'auth.identities'];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const morrer = (m) => { console.error('\nPARADO: ' + m); process.exit(1); };
const id = (s) => '"' + String(s).replaceAll('"', '""') + '"';
const nomeSql = (t) => t.split('.').map(id).join('.');

async function perguntar(texto, variavel, { oculto = true } = {}) {
  if (process.env[variavel]) return process.env[variavel]; // só para o teste automático
  if (!process.stdin.isTTY) morrer(`rode num terminal (falta: ${texto}).`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (oculto) { let ligado = false; const w = rl._writeToOutput.bind(rl); rl._writeToOutput = (s) => { if (!ligado) w(s); }; setImmediate(() => { ligado = true; }); }
  const r = await new Promise((ok) => rl.question(texto + ': ', ok)); rl.close(); if (oculto) process.stdout.write('\n'); return r.trim();
}
async function fraseNova() {
  const f = await perguntar('Crie a frase secreta do backup (16 caracteres ou mais)', 'BKP_FRASE');
  if (f.length < 16) morrer('frase curta demais.');
  if (await perguntar('Repita a frase', 'BKP_FRASE') !== f) morrer('as frases não conferem.');
  return f;
}
const projetoReal = () => fs.readFileSync(path.join(AQUI, '..', 'site', 'config.js'), 'utf8').match(/https:\/\/([a-z0-9]+)\.supabase\.co/)[1];
async function conectar(somenteLeitura) {
  const { default: pg } = await import('pg');
  let tentativas; // copiar: endereço da produção já preenchido (direto e, se a internet não tiver IPv6, pelo intermediário); restaurar: sempre pergunta
  if (process.env.BKP_HOST) tentativas = [[process.env.BKP_HOST, process.env.BKP_USUARIO || 'postgres']];
  else if (somenteLeitura) { const r = projetoReal(); tentativas = [[`db.${r}.supabase.co`, 'postgres'], ...['aws-1', 'aws-0'].map((x) => [`${x}-sa-east-1.pooler.supabase.com`, 'postgres.' + r])]; }
  else tentativas = [[await perguntar('Endereço do banco de DESTINO (db.<projeto>.supabase.co)', '', { oculto: false }), 'postgres']];
  const local = ['127.0.0.1', 'localhost'].includes(tentativas[0][0]); let ssl = false;
  if (!local) {
    const ca = path.join(AQUI, 'supabase-ca.crt');
    if (!fs.existsSync(ca)) morrer('falta o certificado backup/supabase-ca.crt (ver LEIA-ME.md).');
    ssl = { ca: fs.readFileSync(ca, 'utf8'), rejectUnauthorized: true };
  }
  let password = await perguntar('Senha do banco', 'BKP_SENHA_BANCO');
    for (let i = 0; !password && i < 3; i++) { console.log('Chegou vazio. Cole a senha (Cmd+V) e só depois aperte Enter.'); password = await perguntar('Senha do banco', 'BKP_SENHA_BANCO'); }
    if (!password) morrer('a senha do banco não foi digitada. Nada foi feito.');
  let repeticoes = 0;
  for (let i = 0; i < tentativas.length; i++) {
    const [host, user] = tentativas[i], intermediario = host.endsWith('.pooler.supabase.com');
    const c = new pg.Client({ host, user, port: Number(process.env.BKP_PORTA || 5432), database: 'postgres', password, ssl, statement_timeout: 300000, connectionTimeoutMillis: 15000, application_name: 'impacto-backup' });
    try { await c.connect(); } catch (e) {
      if (e.code === '28P01' && intermediario && repeticoes < 2) { // logo após trocar a senha, o intermediário pode ainda conferir pela antiga
        repeticoes++; i--; console.log(`O intermediário do Supabase recusou a senha. Pode ser a senha antiga guardada nele; tento de novo em 20 segundos (${repeticoes} de 2)...`);
        await new Promise((ok) => setTimeout(ok, 20000)); continue;
      }
      if (e.code === '28P01') morrer(intermediario ? 'o intermediário do Supabase recusou a senha 3 vezes. Ou ela não é a atual, ou ele ainda guarda a antiga. Nada foi feito.' : 'o banco recusou a senha (conexão direta, sem intermediário). Nada foi feito.');
      if (host !== tentativas.at(-1)[0] && (/timeout|not found/i.test(e.message) || ['ENETUNREACH', 'EHOSTUNREACH', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNREFUSED'].includes(e.code))) continue;
      throw e;
    }
    await c.query(somenteLeitura ? 'begin isolation level repeatable read read only' : 'begin');
    if (somenteLeitura && (await c.query('show transaction_read_only')).rows[0].transaction_read_only !== 'on') morrer('o banco não confirmou o modo somente leitura.');
    return { c, local, projeto: local ? 'local' : user.split('.')[1] || host.split('.')[1] };
  }
}
// o que está no ar (migrações, função do servidor e site), para reconstruir sem depender do GitHub
function programa() {
  const v = fs.readFileSync(path.join(AQUI, 'versao-no-ar.txt'), 'utf8').trim(), git = (...a) => execFileSync('git', ['-C', path.join(AQUI, '..'), ...a], { maxBuffer: 1e8 });
  return { v, arquivos: git('ls-tree', '-r', '--name-only', '-z', v, 'supabase', 'site').toString().split('\0').filter((f) => f && !f.startsWith('site/demo/')).map((f) => [f, git('show', `${v}:${f}`)]) };
}
async function acessoFotos(projeto, local) {
  const url = process.env.BKP_URL || (local ? morrer('defina BKP_URL.') : `https://${projeto}.supabase.co`);
  const chave = await perguntar('Chave secreta do projeto (API Keys → sb_secret_…), para as fotos', 'BKP_CHAVE_SECRETA');
  const cab = { apikey: chave }; if (chave.startsWith('eyJ')) cab.Authorization = 'Bearer ' + chave;
  // anexos do financeiro entram no mesmo arquivo com o prefixo @financeiro/
  return (metodo, nome, corpo, tipo) => fetch(`${url}/storage/v1/object/${nome.startsWith(ANEXOS) ? '' : BALDE + '/'}${nome.replace(ANEXOS, 'financeiro/').split('/').map(encodeURIComponent).join('/')}`,
    { method: metodo, headers: tipo ? { ...cab, 'Content-Type': tipo } : cab, body: corpo });
}

// ---------- arquivo: MÁGICO | sal(16) | iv(12) | cifra(gzip(entradas)) | selo(16) ----------
const chaveDe = (frase, sal) => crypto.scryptSync(frase.normalize('NFC'), sal, 32, SCRYPT);
function entrada(nome, dados) {
  const n = Buffer.from(nome), t = Buffer.alloc(12); t.writeUInt32BE(n.length, 0); t.writeBigUInt64BE(BigInt(dados.length), 4);
  return Buffer.concat([t, n, dados]);
}
async function gravar(arquivo, frase, gerador) {
  if (fs.existsSync(arquivo)) morrer('o arquivo já existe; escolha outro nome.');
  const sal = crypto.randomBytes(16), iv = crypto.randomBytes(12), cifra = crypto.createCipheriv('aes-256-gcm', chaveDe(frase, sal), iv);
  cifra.setAAD(Buffer.concat([MAGICO, sal, iv]));
  const parcial = arquivo + '.parcial', saida = fs.createWriteStream(parcial, { mode: 0o600 });
  try {
    saida.write(Buffer.concat([MAGICO, sal, iv]));
    await pipeline(Readable.from(gerador, { objectMode: false }), zlib.createGzip({ level: 9 }), cifra, async function* (f) { for await (const b of f) yield b; yield cifra.getAuthTag(); }, saida);
    fs.renameSync(parcial, arquivo);
  } catch (e) { fs.rmSync(parcial, { force: true }); throw e; }
}
function decifrador(arquivo, frase) {
  const tam = fs.statSync(arquivo).size; if (tam < CAB + 16) morrer('arquivo incompleto.');
  const fd = fs.openSync(arquivo, 'r'), cab = Buffer.alloc(CAB), selo = Buffer.alloc(16);
  fs.readSync(fd, cab, 0, CAB, 0); fs.readSync(fd, selo, 0, 16, tam - 16); fs.closeSync(fd);
  if (!cab.subarray(0, MAGICO.length).equals(MAGICO)) morrer('este não é um arquivo de backup do Impacto e Cia.');
  const chave = decifrador.chave ??= chaveDe(frase, cab.subarray(MAGICO.length, MAGICO.length + 16));
  const d = crypto.createDecipheriv('aes-256-gcm', chave, cab.subarray(MAGICO.length + 16));
  d.setAAD(cab); d.setAuthTag(selo);
  return [fs.createReadStream(arquivo, { start: CAB, end: tam - 17 }), d];
}
async function* entradas(arquivo, frase) {
  const [f, d] = decifrador(arquivo, frase), gz = f.pipe(d).pipe(zlib.createGunzip()); let erro; for (const s of [f, d]) s.on('error', (e) => { erro = e; gz.destroy(e); });
  let b = Buffer.alloc(0); const partes = gz[Symbol.asyncIterator]();
  const ler = async (n) => { const l = [b]; let t = b.length; while (t < n) { const { value, done } = await partes.next(); if (done) break; l.push(value); t += value.length; }
    const j = Buffer.concat(l); if (j.length < n) { if (!j.length) return null; throw erro || new Error('arquivo cortado'); } b = j.subarray(n); return j.subarray(0, n); };
  for (;;) { const t = await ler(12); if (!t) return; const nome = (await ler(t.readUInt32BE(0))).toString(); yield { nome, dados: await ler(Number(t.readBigUInt64BE(4))) }; }
}
// 1ª passada: prova a integridade do arquivo inteiro ANTES de usar qualquer dado
async function verificar(arquivo, frase) {
  try { const [f, d] = decifrador(arquivo, frase); await pipeline(f, d, async (s) => { for await (const _ of s); }); } catch { morrer('frase errada ou arquivo danificado.'); }
  const visto = {}; let man;
  for await (const e of entradas(arquivo, frase)) { if (e.nome === 'manifesto.json') man = JSON.parse(e.dados); else visto[e.nome] = sha(e.dados); }
  if (!man) morrer('backup sem manifesto.');
  const esp = Object.fromEntries([...man.tabelas.map((t) => [`tabela/${t.nome}`, t.sha256]), ...man.fotos.map((x) => [`foto/${x.nome}`, x.sha256]), ...man.programa.map((x) => [`programa/${x.nome}`, x.sha256]), ['estrutura.json', man.estrutura]]);
  for (const k of new Set([...Object.keys(esp), ...Object.keys(visto)])) if (esp[k] !== visto[k]) morrer('conteúdo não confere: ' + k);
  return man;
}
const resumo = (m) => { console.log(`Backup de ${m.criado} · projeto ${m.projeto} · Postgres ${m.postgres}`); for (const t of m.tabelas) console.log(`  ${t.nome.padEnd(34)} ${String(t.linhas).padStart(6)} linhas`); console.log(`  fotos: ${m.fotos.length} (${(m.fotos.reduce((s, x) => s + x.tamanho, 0) / 1048576).toFixed(1)} MB)`); console.log(`  programa no ar: ${m.programa.length} arquivos (versão ${m.versao.slice(0, 7)})`); };

async function fazer(arquivo) {
  const frase = await fraseNova(), { c, local, projeto } = await conectar(true);
  const lista = (await c.query(`select n.nspname || '.' || k.relname t from pg_class k join pg_namespace n on n.oid = k.relnamespace where k.relkind = 'r' and n.nspname in ('public', 'privado') order by 1`)).rows.map((r) => r.t);
  const fotos = (await c.query('select case when bucket_id = $1 then name else $2 || name end as name, metadata->>\'mimetype\' tipo, (metadata->>\'size\')::bigint tam from storage.objects where bucket_id in ($1, \'financeiro\') order by 1', [BALDE, ANEXOS])).rows;
  const prog = programa(), man = { formato: 1, versao: prog.v, programa: [], criado: new Date().toISOString(), projeto, postgres: (await c.query('show server_version')).rows[0].server_version, tabelas: [], fotos: [] };
  async function* tudo() {
    for (const t of [...LOGIN, ...lista]) { // cada linha vira um JSON gerado pelo próprio banco: nenhum número ou data passa pelo JavaScript
      const l = (await c.query({ text: `select to_jsonb(x)::text from ${nomeSql(t)} x order by 1`, rowMode: 'array' })).rows.map((r) => r[0]);
      const n = Number((await c.query(`select count(*) n from ${nomeSql(t)}`)).rows[0].n); if (n !== l.length) throw new Error(`${t}: contagem diferente (${n} × ${l.length})`);
      const d = Buffer.from(l.join('\n')); man.tabelas.push({ nome: t, linhas: l.length, sha256: sha(d) }); yield entrada('tabela/' + t, d);
    }
    const est = Buffer.from((await c.query({ text: fs.readFileSync(path.join(AQUI, '..', 'homologacao', 'estrutura.sql'), 'utf8'), rowMode: 'array' })).rows.map((r) => JSON.stringify(r[0]))[0]);
    man.estrutura = sha(est); yield entrada('estrutura.json', est);
    for (const [f, d] of prog.arquivos) { man.programa.push({ nome: f, sha256: sha(d) }); yield entrada('programa/' + f, d); }
    if (fotos.length) {
      const pedir = await acessoFotos(projeto, local);
      for (const f of fotos) {
        const r = await pedir('GET', f.name); if (!r.ok) throw new Error(`foto ${f.name}: HTTP ${r.status}`);
        const d = Buffer.from(await r.arrayBuffer()); if (f.tam && Number(f.tam) !== d.length) throw new Error(`foto ${f.name}: tamanho diferente`);
        man.fotos.push({ nome: f.name, tipo: f.tipo || 'image/jpeg', tamanho: d.length, sha256: sha(d) }); yield entrada('foto/' + f.name, d);
      }
    }
    yield entrada('manifesto.json', Buffer.from(JSON.stringify(man)));
  }
  await gravar(arquivo, frase, tudo()); await c.query('rollback'); await c.end();
  decifrador.chave = undefined; resumo(await verificar(arquivo, frase));
  console.log('\nContagem no banco e no backup: iguais em todas as tabelas (mesma leitura, somente leitura).');
  console.log(`Pronto e conferido: ${arquivo} (${(fs.statSync(arquivo).size / 1024).toFixed(0)} KB)\nSHA-256: ${sha(fs.readFileSync(arquivo))}`);
}
async function restaurar(arquivo) {
  const frase = await perguntar('Frase secreta do backup', 'BKP_FRASE'), man = await verificar(arquivo, frase); resumo(man);
  const { c, local, projeto } = await conectar(false);
  if ((await c.query('select (select count(*) from auth.users) + (select count(*) from public.usuarios) n')).rows[0].n !== '0') morrer('o banco de destino já tem usuários. A restauração nunca sobrescreve.');
  await c.query("set local session_replication_role = 'replica'");
  const fotos = [];
  try {
    for await (const e of entradas(arquivo, frase)) {
      if (e.nome.startsWith('foto/')) fotos.push(e.nome.slice(5));
      if (!e.nome.startsWith('tabela/')) continue;
      const t = e.nome.slice(7), l = e.dados.length ? e.dados.toString().split('\n') : [];
      if (!LOGIN.includes(t)) await c.query(`delete from ${nomeSql(t)}`); // só o que a instalação vazia já traz (ex.: funções padrão)
      if (!l.length) continue;
      const cols = (await c.query("select attname, attgenerated <> '' g from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped", [nomeSql(t)])).rows;
      const chaves = Object.keys(JSON.parse(l[0])), falta = chaves.filter((k) => !cols.some((x) => x.attname === k)); if (falta.length) throw new Error(`${t}: o destino não tem ${falta.join(', ')}`);
      const usar = cols.filter((x) => !x.g && chaves.includes(x.attname)).map((x) => id(x.attname)).join(', '); // coluna nova no destino fica com o valor padrão
      for (let i = 0; i < l.length; i += 500) await c.query(`insert into ${nomeSql(t)} (${usar}) overriding system value select ${usar} from unnest($1::text[]) j, lateral jsonb_populate_record(null::${nomeSql(t)}, j::jsonb)`, [l.slice(i, i + 500)]);
    }
    for (const s of (await c.query("select n.nspname || '.' || k.relname t, a.attname col, pg_get_serial_sequence(format('%I.%I', n.nspname, k.relname), a.attname) seq from pg_attribute a join pg_class k on k.oid = a.attrelid join pg_namespace n on n.oid = k.relnamespace where a.attidentity <> '' and k.relkind = 'r' and n.nspname in ('public', 'privado')")).rows)
      await c.query(`select setval($1, coalesce((select max(${id(s.col)}) from ${nomeSql(s.t)}), 0) + 1, false)`, [s.seq]);
    for (const t of man.tabelas) { const n = Number((await c.query(`select count(*) n from ${nomeSql(t.nome)}`)).rows[0].n); if (n !== t.linhas) throw new Error(`${t.nome}: ${n} linhas, esperado ${t.linhas}`); }
    await c.query('commit');
  } catch (e) { await c.query('rollback'); await c.end(); morrer('nada foi gravado. ' + e.message); }
  await c.end(); console.log(`\nBanco restaurado: ${man.tabelas.length} tabelas.`);
  if (fotos.length) await enviarFotos(arquivo, frase, man, projeto, local);
}
// separado para poder ser retomado: foto que já está lá e é idêntica é pulada; diferente, para (nunca sobrescreve)
async function enviarFotos(arquivo, frase, man, projeto, local) {
  const pedir = await acessoFotos(projeto, local), info = Object.fromEntries(man.fotos.map((f) => [f.nome, f])); let novas = 0, iguais = 0;
  for await (const e of entradas(arquivo, frase)) {
    if (!e.nome.startsWith('foto/')) continue;
    const n = e.nome.slice(5), r = await pedir('POST', n, e.dados, info[n].tipo); if (r.ok) { novas++; continue; }
    const j = await pedir('GET', n); if (j.ok && sha(Buffer.from(await j.arrayBuffer())) === info[n].sha256) { iguais++; continue; }
    morrer(`o banco está restaurado, mas a foto ${n} não foi enviada (HTTP ${r.status}). Rode "restaurar-fotos" para continuar.`);
  }
  console.log(`Fotos: ${novas} enviadas, ${iguais} já estavam lá.`);
}
async function restaurarFotos(arquivo) {
  const frase = await perguntar('Frase secreta do backup', 'BKP_FRASE'), man = await verificar(arquivo, frase); resumo(man);
  const projeto = process.env.BKP_URL ? 'local' : await perguntar('Código do projeto de destino', 'BKP_PROJETO', { oculto: false });
  await enviarFotos(arquivo, frase, man, projeto, false);
}
async function extrair(arquivo, pasta) {
  if (!pasta || fs.existsSync(pasta)) morrer('informe uma pasta que ainda não existe.');
  const frase = await perguntar('Frase secreta do backup', 'BKP_FRASE'); resumo(await verificar(arquivo, frase)); const raiz = path.resolve(pasta);
  for await (const e of entradas(arquivo, frase)) { const d = path.resolve(raiz, e.nome.startsWith('tabela/') ? e.nome + '.jsonl' : e.nome); if (!d.startsWith(raiz + path.sep)) morrer('nome inválido no backup.'); fs.mkdirSync(path.dirname(d), { recursive: true, mode: 0o700 }); fs.writeFileSync(d, e.dados, { mode: 0o600 }); }
  console.log(`\nAtenção: ${raiz} contém dados SEM criptografia. Apague a pasta ao terminar.`);
}
const [acao, arquivo, pasta] = process.argv.slice(2);
if (!arquivo || !['fazer', 'conferir', 'restaurar', 'restaurar-fotos', 'extrair'].includes(acao)) morrer('use: node backup.mjs fazer|conferir|restaurar|restaurar-fotos|extrair ARQUIVO [PASTA]');
try {
  if (acao === 'fazer') await fazer(arquivo);
  if (acao === 'conferir') { resumo(await verificar(arquivo, await perguntar('Frase secreta do backup', 'BKP_FRASE'))); console.log('\nArquivo íntegro.'); }
  if (acao === 'restaurar') await restaurar(arquivo);
  if (acao === 'restaurar-fotos') await restaurarFotos(arquivo);
  if (acao === 'extrair') await extrair(arquivo, pasta);
  process.exit(0);
} catch (e) { morrer(e.message); }
