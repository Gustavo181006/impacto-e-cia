// Função de servidor do Impacto e Cia (roda no Supabase, com a chave secreta que nunca vai ao navegador).
//   estado                → o sistema já foi configurado? (público)
//   instalar              → primeira execução: cria o primeiro Administrador geral, protegida pelo código
//                           de instalação (segredo CODIGO_INSTALACAO) e bloqueio após 5 códigos errados.
//   entrar                → login por usuário; 5 senhas erradas em 15 min bloqueiam aquele usuário por 15 min.
//   trocar_senha_inicial  → primeiro acesso: troca a senha provisória pela definitiva.
//   minha_senha           → qualquer usuário troca a própria senha (pede a atual).
//   criar_usuario, redefinir_senha, alterar_usuario → só o Administrador geral.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { gerarSenhaProvisoria, iguaisSeguro, validarSenhaForte } from './senha.ts';

const URL_SUPABASE = Deno.env.get('SUPABASE_URL')!;
const CHAVE_SECRETA = (() => {
  const novas = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (novas) { try { const j = JSON.parse(novas); if (j.default) return j.default as string; } catch { /* */ } }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
})();
const CHAVE_PUBLICA = (() => {
  const novas = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  if (novas) { try { const j = JSON.parse(novas); if (j.default) return j.default as string; } catch { /* */ } }
  return Deno.env.get('SUPABASE_ANON_KEY')!;
})();
const DOMINIO = 'impacto-e-cia.example.com'; // e-mail técnico dos logins (nunca recebe mensagens)
const emailDe = (usuario: string) => `${usuario}@${DOMINIO}`;
const RE_USUARIO = /^[a-z0-9._-]{3,30}$/;
const PAPEIS = ['admin', 'patio', 'painel']; // 'painel' só funciona depois da migração 20261221090000_painel_oficina
const VALIDADE_PROVISORIA_H = 72;
const MAX_FALHAS = 5;

const CORS = {
  'Access-Control-Allow-Origin': Deno.env.get('ORIGEM_PERMITIDA') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};
const resposta = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });

const admin = createClient(URL_SUPABASE, CHAVE_SECRETA, { auth: { persistSession: false, autoRefreshToken: false } });
const publico = () => createClient(URL_SUPABASE, CHAVE_PUBLICA, { auth: { persistSession: false, autoRefreshToken: false } });

type Usuario = { id: string; usuario: string; nome: string; papel: string; ativo: boolean; deve_trocar_senha: boolean; senha_provisoria_ate: string | null };

async function configurado(): Promise<boolean> {
  const { data, error } = await admin.rpc('sistema_configurado');
  if (error) throw error;
  return data === true;
}
async function auditar(usuario: string | null, papel: string | null, acao: string, alvo: string | null = null) {
  await admin.rpc('auditoria_servidor', { p_usuario: usuario, p_perfil: papel, p_acao: acao, p_alvo: alvo });
}
async function usuarioPorNome(usuario: string): Promise<Usuario | null> {
  const { data, error } = await admin.from('usuarios').select('*').eq('usuario', usuario).maybeSingle();
  if (error) throw error;
  return data as Usuario | null;
}
async function usuarioPorId(id: string): Promise<Usuario | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await admin.from('usuarios').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as Usuario | null;
}
// confere a senha entrando no Supabase; "banido" = login desativado pelo administrador
async function tentarEntrar(usuario: string, senha: string) {
  const { data, error } = await publico().auth.signInWithPassword({ email: emailDe(usuario), password: senha });
  if (!error) return { sessao: data.session, banido: false };
  return { sessao: null, banido: (error as { code?: string }).code === 'user_banned' || /banned/i.test(error.message) };
}
async function senhaConfere(usuario: string, senha: string) {
  return (await tentarEntrar(usuario, senha)).sessao;
}
async function quemChama(req: Request): Promise<Usuario | null> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return await usuarioPorId(data.user.id);
}
async function exigirAdmin(req: Request): Promise<Usuario | Response> {
  const u = await quemChama(req);
  if (!u) return resposta(401, { erro: 'Sessão inválida. Entre novamente.' });
  if (u.papel !== 'admin' || !u.ativo || u.deve_trocar_senha) return resposta(403, { erro: 'Somente o administrador geral pode fazer isso.' });
  return u;
}
const provisoriaAte = () => new Date(Date.now() + VALIDADE_PROVISORIA_H * 3600_000).toISOString();
function novaProvisoria(usuario: string): string {
  for (;;) { const s = gerarSenhaProvisoria(); if (!validarSenhaForte(s, usuario)) return s; }
}
async function funcoesValidas(lista: unknown): Promise<number[] | string> {
  if (!Array.isArray(lista)) return 'Lista de funções inválida.';
  const ids = [...new Set(lista.map(Number))];
  if (ids.some((n) => !Number.isInteger(n) || n <= 0)) return 'Lista de funções inválida.';
  if (!ids.length) return ids;
  const { data, error } = await admin.from('funcoes').select('id').in('id', ids).eq('ativo', true);
  if (error) throw error;
  if ((data ?? []).length !== ids.length) return 'Alguma função escolhida não existe ou está desativada.';
  return ids;
}
async function gravarFuncoes(id: string, ids: number[]) {
  const { error: e1 } = await admin.from('usuario_funcoes').delete().eq('usuario_id', id);
  if (e1) throw e1;
  if (ids.length) {
    const { error: e2 } = await admin.from('usuario_funcoes').insert(ids.map((f) => ({ usuario_id: id, funcao_id: f })));
    if (e2) throw e2;
  }
}
async function outrosAdminsAtivos(exceto: string): Promise<number> {
  const { count, error } = await admin.from('usuarios').select('id', { count: 'exact', head: true })
    .eq('papel', 'admin').eq('ativo', true).neq('id', exceto);
  if (error) throw error;
  return count ?? 0;
}

// ---------- primeira execução ----------
async function instalar(corpo: Record<string, unknown>) {
  const segredo = Deno.env.get('CODIGO_INSTALACAO') ?? '';
  if (segredo.length < 8) return resposta(503, { erro: 'Código de instalação ainda não definido no painel do Supabase (Edge Functions → Secrets → CODIGO_INSTALACAO).' });
  if (await configurado()) return resposta(409, { erro: 'O sistema já está configurado.' });
  const { data: falhas } = await admin.rpc('instalacao_falhas_recentes');
  if ((falhas ?? 0) >= MAX_FALHAS) return resposta(429, { erro: 'Muitas tentativas com código errado. Aguarde 15 minutos.' });
  if (!iguaisSeguro(String(corpo.codigo ?? '').trim(), segredo)) {
    await admin.rpc('instalacao_registrar_falha');
    await auditar(null, null, 'instalacao_codigo_errado');
    return resposta(403, { erro: 'Código de instalação incorreto.' });
  }
  const usuario = String(corpo.usuario ?? '').trim().toLowerCase(), nome = String(corpo.nome ?? '').trim();
  if (!RE_USUARIO.test(usuario)) return resposta(400, { erro: 'Usuário: use de 3 a 30 letras minúsculas, números, ponto, hífen ou sublinhado.' });
  if (nome.length < 2 || nome.length > 80) return resposta(400, { erro: 'Informe o nome (2 a 80 caracteres).' });
  const e = validarSenhaForte(corpo.senha, usuario); if (e) return resposta(400, { erro: e });
  if (await usuarioPorNome(usuario)) return resposta(409, { erro: 'Esse usuário já existe.' });
  const { data, error } = await admin.auth.admin.createUser({ email: emailDe(usuario), password: String(corpo.senha), email_confirm: true, app_metadata: { papel: 'admin' } });
  if (error) return resposta(500, { erro: 'Não foi possível criar o login: ' + error.message });
  const { error: e2 } = await admin.from('usuarios').insert({ id: data.user.id, usuario, nome, papel: 'admin' });
  if (e2) { await admin.auth.admin.deleteUser(data.user.id); return resposta(500, { erro: 'Não foi possível criar o login.' }); }
  await auditar(data.user.id, 'admin', 'instalacao_concluida', usuario);
  return resposta(200, { ok: true });
}

// ---------- login por usuário ----------
async function entrar(corpo: Record<string, unknown>) {
  const usuario = String(corpo.usuario ?? '').trim().toLowerCase(), senha = String(corpo.senha ?? '');
  const ERRADO = resposta(400, { erro: 'Usuário ou senha incorretos.' });
  if (!RE_USUARIO.test(usuario) || !senha || senha.length > 200) return ERRADO;
  const { data: falhas } = await admin.rpc('login_falhas_recentes', { p_usuario: usuario });
  if ((falhas ?? 0) >= MAX_FALHAS) return resposta(429, { erro: 'Muitas tentativas erradas. Este usuário fica bloqueado por 15 minutos.' });
  const u = await usuarioPorNome(usuario);
  const tentativa = u ? await tentarEntrar(usuario, senha) : { sessao: null, banido: false };
  const sessao = tentativa.sessao;
  if (u && !u.ativo && tentativa.banido) return resposta(403, { erro: 'Este login está desativado. Fale com o administrador.' });
  if (!u || !sessao) {
    await admin.rpc('login_registrar_falha', { p_usuario: usuario });
    if ((falhas ?? 0) + 1 >= MAX_FALHAS) {
      await auditar(u?.id ?? null, u?.papel ?? null, 'login_bloqueado', usuario);
      return resposta(429, { erro: 'Muitas tentativas erradas. Este usuário fica bloqueado por 15 minutos.' });
    }
    return ERRADO;
  }
  if (!u.ativo) {
    await admin.rpc('encerrar_sessoes', { p_id: u.id });
    return resposta(403, { erro: 'Este login está desativado. Fale com o administrador.' });
  }
  if (u.deve_trocar_senha && u.senha_provisoria_ate && new Date(u.senha_provisoria_ate) < new Date()) {
    await admin.rpc('encerrar_sessoes', { p_id: u.id });
    return resposta(403, { erro: 'A senha provisória venceu. Peça uma nova ao administrador.' });
  }
  await admin.rpc('login_sucesso', { p_id: u.id });
  await auditar(u.id, u.papel, 'login', usuario);
  return resposta(200, { access_token: sessao.access_token, refresh_token: sessao.refresh_token, deve_trocar_senha: u.deve_trocar_senha });
}

// ---------- senhas do próprio usuário ----------
async function trocarSenhaInicial(req: Request, corpo: Record<string, unknown>) {
  const u = await quemChama(req);
  if (!u || !u.ativo) return resposta(401, { erro: 'Sessão inválida. Entre novamente.' });
  if (!u.deve_trocar_senha) return resposta(409, { erro: 'Sua senha já foi definida.' });
  if (u.senha_provisoria_ate && new Date(u.senha_provisoria_ate) < new Date()) return resposta(403, { erro: 'A senha provisória venceu. Peça uma nova ao administrador.' });
  const e = validarSenhaForte(corpo.nova_senha, u.usuario); if (e) return resposta(400, { erro: e });
  if (await senhaConfere(u.usuario, String(corpo.nova_senha))) return resposta(400, { erro: 'A nova senha precisa ser diferente da provisória.' });
  const { error } = await admin.auth.admin.updateUserById(u.id, { password: String(corpo.nova_senha) });
  if (error) return resposta(500, { erro: 'Não foi possível salvar a senha.' });
  const { error: e2 } = await admin.from('usuarios').update({ deve_trocar_senha: false, senha_provisoria_ate: null }).eq('id', u.id);
  if (e2) throw e2;
  await auditar(u.id, u.papel, 'senha_definida', u.usuario);
  return resposta(200, { ok: true });
}
async function minhaSenha(req: Request, corpo: Record<string, unknown>) {
  const u = await quemChama(req);
  if (!u || !u.ativo || u.deve_trocar_senha) return resposta(401, { erro: 'Sessão inválida. Entre novamente.' });
  const e = validarSenhaForte(corpo.nova_senha, u.usuario); if (e) return resposta(400, { erro: e });
  if (!(await senhaConfere(u.usuario, String(corpo.senha_atual ?? '')))) {
    await auditar(u.id, u.papel, 'senha_troca_recusada', u.usuario);
    return resposta(403, { erro: 'A senha atual está incorreta.' });
  }
  if (String(corpo.nova_senha) === String(corpo.senha_atual)) return resposta(400, { erro: 'A nova senha precisa ser diferente da atual.' });
  const { error } = await admin.auth.admin.updateUserById(u.id, { password: String(corpo.nova_senha) });
  if (error) return resposta(500, { erro: 'Não foi possível salvar a senha.' });
  await auditar(u.id, u.papel, 'senha_alterada', u.usuario);
  return resposta(200, { ok: true });
}

// ---------- gestão de usuários (administrador) ----------
async function criarUsuario(req: Request, corpo: Record<string, unknown>) {
  const a = await exigirAdmin(req); if (a instanceof Response) return a;
  const usuario = String(corpo.usuario ?? '').trim().toLowerCase(), nome = String(corpo.nome ?? '').trim(), papel = String(corpo.papel ?? '');
  if (!RE_USUARIO.test(usuario)) return resposta(400, { erro: 'Usuário: use de 3 a 30 letras minúsculas, números, ponto, hífen ou sublinhado.' });
  if (nome.length < 2 || nome.length > 80) return resposta(400, { erro: 'Informe o nome completo (2 a 80 caracteres).' });
  if (!PAPEIS.includes(papel)) return resposta(400, { erro: 'Papel inválido.' });
  const funcoes = papel === 'patio' ? await funcoesValidas(corpo.funcoes ?? []) : [];
  if (typeof funcoes === 'string') return resposta(400, { erro: funcoes });
  if (papel === 'patio' && !funcoes.length) return resposta(400, { erro: 'Escolha pelo menos uma função para o funcionário do pátio.' });
  if (await usuarioPorNome(usuario)) return resposta(409, { erro: 'Esse usuário já existe. Escolha outro.' });
  const senha = novaProvisoria(usuario);
  const { data, error } = await admin.auth.admin.createUser({ email: emailDe(usuario), password: senha, email_confirm: true, app_metadata: { papel } });
  if (error) return resposta(409, { erro: 'Não foi possível criar o login: ' + error.message });
  const id = data.user.id;
  try {
    const { error: e1 } = await admin.from('usuarios').insert({ id, usuario, nome, papel, deve_trocar_senha: true, senha_provisoria_ate: provisoriaAte() });
    if (e1) throw e1;
    await gravarFuncoes(id, funcoes);
  } catch (e) {
    await admin.auth.admin.deleteUser(id);
    throw e;
  }
  await auditar(a.id, 'admin', 'usuario_criado', `${usuario} (${papel})`);
  return resposta(200, { ok: true, id, senha_provisoria: senha, validade_horas: VALIDADE_PROVISORIA_H });
}

async function redefinirSenha(req: Request, corpo: Record<string, unknown>) {
  const a = await exigirAdmin(req); if (a instanceof Response) return a;
  const alvo = await usuarioPorId(String(corpo.id ?? ''));
  if (!alvo) return resposta(404, { erro: 'Usuário não encontrado.' });
  if (alvo.id === a.id) return resposta(400, { erro: 'Para trocar a sua própria senha, use “Minha senha”.' });
  const senha = novaProvisoria(alvo.usuario);
  const { error } = await admin.auth.admin.updateUserById(alvo.id, { password: senha });
  if (error) return resposta(500, { erro: 'Não foi possível gerar a senha.' });
  const { error: e2 } = await admin.from('usuarios').update({ deve_trocar_senha: true, senha_provisoria_ate: provisoriaAte() }).eq('id', alvo.id);
  if (e2) throw e2;
  await admin.rpc('encerrar_sessoes', { p_id: alvo.id });
  await auditar(a.id, 'admin', 'senha_provisoria_gerada', alvo.usuario);
  return resposta(200, { ok: true, senha_provisoria: senha, validade_horas: VALIDADE_PROVISORIA_H });
}

async function alterarUsuario(req: Request, corpo: Record<string, unknown>) {
  const a = await exigirAdmin(req); if (a instanceof Response) return a;
  const alvo = await usuarioPorId(String(corpo.id ?? ''));
  if (!alvo) return resposta(404, { erro: 'Usuário não encontrado.' });
  const mud: Record<string, unknown> = {};
  if (corpo.nome !== undefined) {
    const nome = String(corpo.nome).trim();
    if (nome.length < 2 || nome.length > 80) return resposta(400, { erro: 'Informe o nome completo (2 a 80 caracteres).' });
    if (nome !== alvo.nome) mud.nome = nome;
  }
  const papel = corpo.papel === undefined ? alvo.papel : String(corpo.papel);
  if (!PAPEIS.includes(papel)) return resposta(400, { erro: 'Papel inválido.' });
  if (papel !== alvo.papel) mud.papel = papel;
  const ativo = corpo.ativo === undefined ? alvo.ativo : corpo.ativo === true;
  if (ativo !== alvo.ativo) mud.ativo = ativo;
  if (alvo.id === a.id && (mud.papel !== undefined || mud.ativo !== undefined))
    return resposta(400, { erro: 'Você não pode desativar nem mudar o papel do seu próprio login.' });
  if (alvo.papel === 'admin' && alvo.ativo && (papel !== 'admin' || !ativo) && (await outrosAdminsAtivos(alvo.id)) === 0)
    return resposta(400, { erro: 'É preciso ter sempre pelo menos um administrador geral ativo.' });
  let funcoes: number[] | null = null;
  if (corpo.funcoes !== undefined || mud.papel !== undefined) {
    const f = papel === 'patio' ? await funcoesValidas(corpo.funcoes ?? []) : [];
    if (typeof f === 'string') return resposta(400, { erro: f });
    if (papel === 'patio' && !f.length) return resposta(400, { erro: 'Escolha pelo menos uma função para o funcionário do pátio.' });
    funcoes = f;
  }
  if (Object.keys(mud).length) {
    const { error } = await admin.from('usuarios').update(mud).eq('id', alvo.id);
    if (error) throw error;
  }
  if (funcoes) await gravarFuncoes(alvo.id, funcoes);
  if (mud.papel !== undefined) await admin.auth.admin.updateUserById(alvo.id, { app_metadata: { papel } });
  if (mud.ativo === false) await admin.auth.admin.updateUserById(alvo.id, { ban_duration: '876000h' });
  if (mud.ativo === true) await admin.auth.admin.updateUserById(alvo.id, { ban_duration: 'none' });
  if (mud.ativo === false || mud.papel !== undefined) await admin.rpc('encerrar_sessoes', { p_id: alvo.id });
  const partes = [mud.nome !== undefined ? 'nome' : '', mud.papel !== undefined ? `papel → ${papel}` : '', funcoes ? 'funções' : '',
    mud.ativo === false ? 'desativado' : mud.ativo === true ? 'reativado' : ''].filter(Boolean);
  if (partes.length) await auditar(a.id, 'admin', mud.ativo === false ? 'usuario_desativado' : mud.ativo === true ? 'usuario_reativado' : 'usuario_alterado', `${alvo.usuario}: ${partes.join(', ')}`);
  return resposta(200, { ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' });
  let corpo: Record<string, unknown> = {};
  try { corpo = await req.json(); } catch { return resposta(400, { erro: 'Corpo inválido.' }); }
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return resposta(400, { erro: 'Corpo inválido.' });
  try {
    switch (corpo.acao) {
      case 'estado': return resposta(200, { configurado: await configurado() });
      case 'instalar': return await instalar(corpo);
      case 'entrar': return await entrar(corpo);
      case 'trocar_senha_inicial': return await trocarSenhaInicial(req, corpo);
      case 'minha_senha': return await minhaSenha(req, corpo);
      case 'criar_usuario': return await criarUsuario(req, corpo);
      case 'redefinir_senha': return await redefinirSenha(req, corpo);
      case 'alterar_usuario': return await alterarUsuario(req, corpo);
      default: return resposta(400, { erro: 'Ação desconhecida.' });
    }
  } catch (e) {
    console.error(e);
    return resposta(500, { erro: 'Erro interno. Tente novamente.' });
  }
});
