#!/usr/bin/env python3
"""Prepara una carga privada para una base de demostración nueva."""
import argparse
import base64
import hashlib
import hmac
import os
from pathlib import Path
import re
import secrets

OWNERS = (
    "Juan Pérez", "María López", "Carlos Ruiz", "Ana Torres", "Luis García",
    "Rosa Díaz", "Pedro Castro", "Elena Ramos", "Miguel Vega", "Lucía Rojas",
)
DISTRICTS = (
    "Ate", "Comas", "Rímac", "Independencia", "Los Olivos", "San Luis",
    "El Agustino", "Chorrillos", "Breña", "Pueblo Libre",
)
ADMIN = "989999999"


def quote(value):
    return "'" + str(value).replace("'", "''") + "'"


def muestra_segura(inicio, fin, cantidad):
    """Valores distintos en [inicio, fin) generados con secrets (CSPRNG del sistema)."""
    valores = []
    while len(valores) < cantidad:
        valor = inicio + secrets.randbelow(fin - inicio)
        if valor not in valores:
            valores.append(valor)
    return valores


def load_pairs(source):
    if not source:
        supplies = muestra_segura(100_000_000, 980_000_000, 10)
        dnis = muestra_segura(10_000_000, 100_000_000, 10)
        return [(str(supply), str(dni)) for supply, dni in zip(supplies, dnis)]
    if source.stat().st_mode & 0o077:
        raise ValueError("Protege el archivo de pares con permisos 0600.")
    header, *rows = source.read_text().splitlines()
    if header != "suministro\tdni" or len(rows) != 10 or not all(
        re.fullmatch(r"[0-9]{9}\t[0-9]{8}", row) for row in rows
    ):
        raise ValueError("La tabla de pares debe contener diez registros válidos.")
    pairs = [tuple(row.split("\t")) for row in rows]
    if len({supply for supply, _ in pairs}) != 10 or any(supply == ADMIN for supply, _ in pairs):
        raise ValueError("La tabla contiene un suministro duplicado o reservado.")
    return pairs


def prepare(envfile, output, private_pairs):
    line = next(line for line in envfile.read_text().splitlines() if line.startswith("LAB_SUPPLY_OWNERSHIP_KEY="))
    key = base64.b64decode(line.split("=", 1)[1], validate=True)
    if len(key) != 32:
        raise ValueError("La clave del padrón debe tener 32 bytes.")
    pairs = load_pairs(private_pairs)
    password = "Agua-" + secrets.token_urlsafe(15)
    salt = secrets.token_hex(16)
    hashes = hashlib.scrypt(password.encode(), salt=salt.encode(), n=2**14, r=8, p=1, dklen=64)
    password_hash = "scrypt$" + salt + "$" + hashes.hex()
    entries = []
    for i, ((supply, dni), name, district) in enumerate(zip(pairs, OWNERS, DISTRICTS), 1):
        digest = hmac.digest(key, f"hidro-padron-v1:{supply}:{dni}".encode(), "sha256").hex()
        entries.append("(" + ",".join(map(quote, [supply, name, district, f"Sector {i}"])) +
                       f", decode('{digest}','hex'), {8+i}, {32+2*i})")
    rows = ",\n".join(entries)
    sql = f"""
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.usuarios,public.suministros,public.padron_suministros IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF current_database() <> 'hm_micro_lab' OR current_user <> 'hm_fixture'
 OR EXISTS(SELECT 1 FROM public.usuarios) OR EXISTS(SELECT 1 FROM public.suministros)
 OR EXISTS(SELECT 1 FROM public.padron_suministros)
 THEN RAISE EXCEPTION 'Se requiere una base de demostración nueva y vacía'; END IF;
END $$;
INSERT INTO public.padron_suministros(numero_suministro,titular,distrito,zona,dni_hmac,consumo_referencial_m3,facturacion_referencial,sintetico)
SELECT *,true FROM (VALUES {rows}) AS datos(suministro,titular,distrito,zona,dni,consumo,monto);
INSERT INTO public.padron_auditoria(numero_suministro,accion)
SELECT numero_suministro,'carga_demo' FROM public.padron_suministros;
INSERT INTO public.suministros(numero_suministro,distrito,zona)
SELECT numero_suministro,distrito,zona FROM public.padron_suministros;
WITH cuenta AS (
 INSERT INTO public.usuarios(correo,clave_hash,rol) VALUES('admin@example.invalid',{quote(password_hash)},'admin')
 RETURNING id_usuario
) INSERT INTO public.suministros(numero_suministro,id_usuario) SELECT {quote(ADMIN)},id_usuario FROM cuenta;
INSERT INTO public.recibos(id_suministro,periodo,fecha_emision,fecha_vencimiento,monto,consumo_m3,estado)
SELECT id_suministro,to_char(f.fecha,'YYYY-MM'),f.fecha,f.fecha+26,
       p.facturacion_referencial-(m.mes*2),p.consumo_referencial_m3-m.mes,'Emitido'
FROM public.suministros s JOIN public.padron_suministros p USING(numero_suministro)
CROSS JOIN generate_series(0,2) m(mes)
CROSS JOIN LATERAL (SELECT (date_trunc('month',current_date)-m.mes*interval '1 month')::date AS fecha) f;
INSERT INTO public.incidencias(id_suministro,tipo,descripcion,estado)
SELECT s.id_suministro,'Fuga de agua','Simulación del curso de Software I','Registrada'
FROM public.suministros s JOIN public.padron_suministros p USING(numero_suministro);
COMMIT;
"""
    os.umask(0o077)
    output.mkdir(mode=0o700)
    for name, content in {
        "semilla.sql": sql,
        "pares.tsv": "suministro\tdni\n" + "".join(f"{s}\t{d}\n" for s, d in pairs),
        "admin.txt": f"Suministro {ADMIN}\nContraseña {password}\n",
    }.items():
        with (output / name).open("x", encoding="utf-8") as handle:
            handle.write(content)
    print("Archivos privados de demostración preparados.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("configuracion", type=Path)
    parser.add_argument("salida", type=Path)
    parser.add_argument("--pares", type=Path)
    args = parser.parse_args()
    try:
        prepare(args.configuracion, args.salida, args.pares)
    except (OSError, ValueError, StopIteration) as error:
        parser.exit(1, f"No se pudo preparar la carga ({type(error).__name__}).\n")
