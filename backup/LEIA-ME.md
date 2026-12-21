# Backup criptografado (banco + fotos)

Um único arquivo `.icb`, com todas as tabelas do sistema, os logins (as mesmas senhas continuam valendo depois de restaurar), as fotos
e um retrato da estrutura. Criptografia AES-256-GCM, com chave derivada da sua frase secreta (scrypt).
**Sem a frase, ninguém abre o arquivo, nem você.** Guarde a frase num gerenciador de senhas ou em papel, longe do arquivo.

Não entram: o código da função do servidor (está no repositório), o `CODIGO_INSTALACAO` e as configurações do painel do Supabase.

## Preparar (uma vez)
1. Computador com disco criptografado (Mac: FileVault ligado) e Node 22.13 ou mais novo.
2. Nesta pasta, `npm ci --ignore-scripts`. Baixa só o conector do PostgreSQL para dentro da pasta; não instala nada no computador.
3. Supabase → Project Settings → Database: baixar o certificado SSL e salvar aqui como `supabase-ca.crt`.
4. Supabase → Connect → **Session pooler**: anotar host e usuário (`postgres.` + código do projeto).
5. Senha do banco: se não souber, *Reset database password* no painel. O sistema não usa essa senha, então ninguém é desconectado.
6. Só se já houver fotos: criar uma chave secreta temporária em API Keys e apagá-la depois do backup.

## Fazer
```
node backup.mjs fazer impacto-AAAA-MM-DD.icb
```
Pede tudo na hora; senhas não aparecem, não são gravadas e não ficam no histórico do Terminal. A leitura é uma transação só de leitura.
No fim ele reabre o arquivo, confere cada tabela e foto e mostra a contagem.

## Guardar
- Duas cópias: uma no computador e outra num pendrive guardado fora da oficina (ou numa nuvem privada sua). Nunca no GitHub.
- Rodar `node backup.mjs conferir ARQUIVO` **na cópia**, não só no original.
- Manter as 4 últimas cópias semanais e a feita antes de cada atualização. O arquivo tem dados pessoais: apagar as mais antigas (LGPD).

## Restaurar
- **Só uma parte:** `node backup.mjs extrair ARQUIVO PASTA` abre em arquivos legíveis. Apague a pasta ao terminar.
- **Tudo:** num projeto vazio, aplicar `supabase/migrations/` (e as já aplicadas de `pendentes/`), publicar a função `admin` e rodar
  `node backup.mjs restaurar ARQUIVO`. Ele se recusa a gravar num banco que já tenha usuários. Se algo falhar no banco, nada fica gravado.
  Se a internet cair no envio das fotos, `node backup.mjs restaurar-fotos ARQUIVO` continua de onde parou.
  Depois, trocar endereço e chave pública em `site/config.js`.

Ensaiado em `homologacao/teste_backup.py` com dados fictícios: perda total, restauração idêntica linha a linha e byte a byte, frase
errada, arquivo danificado e cópia antiga restaurada em banco já atualizado.
