// Regras de senha forte (as mesmas do sistema original).
const COMUNS = ['123456', 'senha', 'password', 'qwerty', 'admin', 'impacto', 'oficina', 'escritorio', 'patio', '102030', 'abcdef', 'iloveyou'];

export function validarSenhaForte(senha: unknown, login = ''): string | null {
  if (typeof senha !== 'string' || senha.length < 12) return 'A senha precisa ter pelo menos 12 caracteres.';
  if (new TextEncoder().encode(senha).length > 72) return 'A senha pode ter no máximo 72 bytes.';
  const tipos = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(senha)).length;
  if (tipos < 3) return 'Use pelo menos três destes: letra minúscula, letra maiúscula, número e símbolo.';
  const baixa = senha.toLowerCase();
  if (login && baixa.includes(login.toLowerCase())) return 'A senha não pode conter o nome do usuário.';
  if (COMUNS.some((c) => baixa.includes(c))) return 'A senha contém uma sequência muito comum. Escolha outra.';
  if (/(.)\1{3,}/.test(senha)) return 'A senha não pode repetir o mesmo caractere 4 vezes seguidas.';
  return null;
}

// comparação em tempo constante (o código de instalação não vaza pelo tempo de resposta)
export function iguaisSeguro(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}
