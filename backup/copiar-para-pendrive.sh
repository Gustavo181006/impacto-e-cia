#!/bin/bash
# Copia ~/Impacto-Backups para um pendrive e confere a cópia. Não apaga nada. Uso: backup/copiar-para-pendrive.sh NOME-DO-PENDRIVE
set -euo pipefail
ORIG="$HOME/Impacto-Backups"; V="/Volumes/${1:-}"
if [ -z "${1:-}" ] || [ ! -d "$V" ]; then echo "Informe o nome do pendrive, como aparece no Finder. Conectados agora:"; ls /Volumes; exit 1; fi
[ "$(stat -f %d "$V")" != "$(stat -f %d "$HOME")" ] && [ "$(stat -f %d "$V")" != "$(stat -f %d /)" ] || { echo "Isso não é um dispositivo externo."; exit 1; }
D="$V/Impacto-Backups"; mkdir -p "$D"
rsync -a --ignore-existing "$ORIG"/*.icb "$ORIG"/*.sha256 "$D/"
cp "$ORIG/COMO-RECUPERAR.txt" "$D/"; rsync -a "$ORIG/programa" "$D/"
sync; cd "$D"; for s in *.sha256; do shasum -a 256 -c "$s"; done
echo "CÓPIA CONFERIDA em $D. Ejete o pendrive pelo Finder antes de retirar e guarde fora da oficina."
