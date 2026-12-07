// Função de servidor do Impacto e Cia (roda no Supabase, com a chave secreta que nunca vai ao navegador).
//   estado        → o sistema já foi configurado? (público)
//   instalar      → primeira execução: cria os logins escritorio e patio com as senhas escolhidas,
//                   protegida pelo código de instalação (segredo CODIGO_INSTALACAO, definido no painel do Supabase)
//                   e bloqueio de 15 minutos após 5 códigos errados.
//   trocar_senha  → só o escritório: troca a própria senha (pedindo a atual) ou a do pátio.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { iguaisSeguro, validarSenhaForte } from './senha.ts';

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
const PERFIS = ['escritorio', 'patio'] as const;
type Perfil = typeof PERFIS[number];
const emailDe = (p: Perfil) => `${p}@${DOMINIO}`;

const CORS = {
  'Access-Control-Allow-Origin': Deno.env.get('ORIGEM_PERMITIDA') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};
const resposta = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });

const admin = createClient(URL_SUPABASE, CHAVE_SECRETA, { auth: { persistSession: false, autoRefreshToken: false } });

async function configurado(): Promise<boolean> {
  const { data, error } = await admin.rpc('sistema_configurado');
  if (error) throw error;
  return data === true;
}
async function auditar(usuario: string | null, perfil: string | null, acao: string, alvo: string | null = null) {
  await admin.rpc('auditoria_servidor', { p_usuario: usuario, p_perfil: perfil, p_acao: acao, p_alvo: alvo });
}

async function instalar(corpo: Record<string, unknown>) {
  const segredo = Deno.env.get('CODIGO_INSTALACAO') ?? '';
  if (segredo.length < 8) return resposta(503, { erro: 'Código de instalação ainda não definido no painel do Supabase (Edge Functions → Secrets → CODIGO_INSTALACAO).' });
  if (await configurado()) return resposta(409, { erro: 'O sistema já está configurado.' });
  const { data: falhas } = await admin.rpc('instalacao_falhas_recentes');
  if ((falhas ?? 0) >= 5) return resposta(429, { erro: 'Muitas tentativas com código errado. Aguarde 15 minutos.' });
  if (!iguaisSeguro(String(corpo.codigo ?? '').trim(), segredo)) {
    await admin.rpc('instalacao_registrar_falha');
    await auditar(null, null, 'instalacao_codigo_errado');
    return resposta(403, { erro: 'Código de instalação incorreto.' });
  }
  const sE = corpo.senha_escritorio, sP = corpo.senha_patio;
  const e1 = validarSenhaForte(sE, 'escritorio'); if (e1) return resposta(400, { erro: `Senha do escritório: ${e1}` });
  const e2 = validarSenhaForte(sP, 'patio'); if (e2) return resposta(400, { erro: `Senha do pátio: ${e2}` });
  if (sE === sP) return resposta(400, { erro: 'As senhas do escritório e do pátio precisam ser diferentes.' });
  const criados: string[] = [];
  for (const [perfil, senha] of [['escritorio', sE], ['patio', sP]] as [Perfil, string][]) {
    const { data, error } = await admin.auth.admin.createUser({ email: emailDe(perfil), password: senha, email_confirm: true, app_metadata: { perfil } });
    if (error) {
      for (const id of criados) await admin.auth.admin.deleteUser(id); // desfaz tudo: ou cria os dois, ou nenhum
      return resposta(500, { erro: 'Não foi possível criar os logins: ' + error.message });
    }
    criados.push(data.user.id);
  }
  await auditar(null, null, 'instalacao_concluida');
  return resposta(200, { ok: true });
}

async function usuarioDoToken(req: Request) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

async function trocarSenha(req: Request, corpo: Record<string, unknown>) {
  const u = await usuarioDoToken(req);
  if (!u) return resposta(401, { erro: 'Sessão inválida. Entre novamente.' });
  const perfil = u.app_metadata?.perfil;
  if (perfil !== 'escritorio') return resposta(403, { erro: 'Somente o escritório pode trocar senhas.' });
  const alvo = corpo.alvo as Perfil;
  if (!PERFIS.includes(alvo)) return resposta(400, { erro: 'Usuário inválido.' });
  const nova = corpo.nova_senha;
  const e = validarSenhaForte(nova, alvo); if (e) return resposta(400, { erro: e });
  if (alvo === 'escritorio') { // confirma a senha atual antes de trocar a do próprio escritório
    const publico = createClient(URL_SUPABASE, CHAVE_PUBLICA, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await publico.auth.signInWithPassword({ email: emailDe('escritorio'), password: String(corpo.senha_atual ?? '') });
    if (error) { await auditar(u.id, 'escritorio', 'senha_troca_recusada', alvo); return resposta(403, { erro: 'A senha atual está incorreta.' }); }
  }
  const outro = createClient(URL_SUPABASE, CHAVE_PUBLICA, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: igual } = await outro.auth.signInWithPassword({ email: emailDe(alvo === 'escritorio' ? 'patio' : 'escritorio'), password: String(nova) });
  if (!igual) return resposta(400, { erro: 'As senhas do escritório e do pátio precisam ser diferentes.' });
  const { data: lista, error: eLista } = await admin.auth.admin.listUsers({ page: 1, perPage: 50 });
  if (eLista) return resposta(500, { erro: eLista.message });
  const alvoUser = lista.users.find((x) => x.app_metadata?.perfil === alvo);
  if (!alvoUser) return resposta(404, { erro: 'Login não encontrado.' });
  const { error } = await admin.auth.admin.updateUserById(alvoUser.id, { password: String(nova) });
  if (error) return resposta(500, { erro: error.message });
  await auditar(u.id, 'escritorio', alvo === 'escritorio' ? 'senha_alterada' : 'senha_patio_redefinida', alvo);
  return resposta(200, { ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resposta(405, { erro: 'Use POST.' });
  let corpo: Record<string, unknown> = {};
  try { corpo = await req.json(); } catch { return resposta(400, { erro: 'Corpo inválido.' }); }
  try {
    switch (corpo.acao) {
      case 'estado': return resposta(200, { configurado: await configurado() });
      case 'instalar': return await instalar(corpo);
      case 'trocar_senha': return await trocarSenha(req, corpo);
      default: return resposta(400, { erro: 'Ação desconhecida.' });
    }
  } catch (e) {
    console.error(e);
    return resposta(500, { erro: 'Erro interno. Tente novamente.' });
  }
});
