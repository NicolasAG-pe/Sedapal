#!/usr/bin/env bash
# Configuración local del despliegue sintético. Conserva cualquier archivo existente.
set -euo pipefail
umask 077
set -o noclobber

archivo=${1:-.env.services}
{
  while IFS== read -r variable contenido; do
    case "$variable" in
      LAB_*_KEY) valor=$(openssl rand -base64 32) ;;
      LAB_*_SECRET|LAB_DB_*_PASSWORD) valor=$(openssl rand -hex 32) ;;
      *) continue ;;
    esac
    printf '%s=%s\n' "$variable" "$valor"
  done < "$(dirname "$0")/../.env.services.example"
} > "$archivo"
printf 'Configuración privada creada en %s\n' "$archivo"
