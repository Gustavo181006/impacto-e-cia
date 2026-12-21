#!/bin/bash
# Faz o backup real em ~/Impacto-Backups. Só leitura no banco. As senhas são digitadas por você e não aparecem.
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"; DEST="$HOME/Impacto-Backups"; umask 077
[ -d "$DEST" ] || { echo "Falta a pasta $DEST"; exit 1; }
if [ ! -f "$AQUI/supabase-ca.crt" ]; then # certificado baixado do painel do Supabase
  C="$(ls -t "$HOME"/Downloads/prod-ca-*.crt 2>/dev/null | head -1 || true)"
  [ -n "$C" ] || { echo "Não achei o certificado prod-ca-....crt em Downloads. Baixe no painel: Database Settings, SSL Configuration."; exit 1; }
  openssl x509 -in "$C" -noout -subject | grep -qi supabase || { echo "O arquivo $C não é o certificado da Supabase."; exit 1; }
  cp "$C" "$AQUI/supabase-ca.crt"
fi
A="$DEST/impacto-$(date +%Y-%m-%d-%Hh%M).icb"
echo "BACKUP DA IMPACTO E CIA (somente leitura)"; echo "Nada aparece enquanto você digita as senhas. É normal."; echo
node "$AQUI/backup.mjs" fazer "$A"
( cd "$DEST" && shasum -a 256 "$(basename "$A")" > "$(basename "${A%.icb}").sha256" )
echo; echo "ÚLTIMA PROVA: digite a frase secreta mais uma vez, como se fosse recuperar o backup."
node "$AQUI/backup.mjs" conferir "$A"
# leva o programa junto (sem senhas), para abrir o backup mesmo sem este projeto
rm -rf "$DEST/programa"; mkdir -p "$DEST/programa/backup" "$DEST/programa/site" "$DEST/programa/homologacao"
cp -R "$AQUI"/{backup.mjs,package.json,package-lock.json,versao-no-ar.txt,supabase-ca.crt,LEIA-ME.md,node_modules} "$DEST/programa/backup/"
cp "$AQUI/../site/config.js" "$DEST/programa/site/"; cp "$AQUI/../homologacao/estrutura.sql" "$DEST/programa/homologacao/"
echo; echo "BACKUP CONCLUÍDO: $A"
