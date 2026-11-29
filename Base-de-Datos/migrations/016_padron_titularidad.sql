BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';

ALTER TABLE public.suministros ALTER COLUMN id_usuario DROP NOT NULL;
ALTER TABLE public.registros_correo_pendientes ADD COLUMN IF NOT EXISTS padron_revision uuid;

CREATE TABLE IF NOT EXISTS public.padron_suministros (
    numero_suministro varchar(9) PRIMARY KEY CHECK (numero_suministro ~ '^[0-9]{9}$'),
    dni_hmac bytea NOT NULL CHECK (octet_length(dni_hmac)=32),
    titular varchar(150) NOT NULL,
    distrito varchar(100) NOT NULL,
    zona varchar(150) NOT NULL,
    contacto_autorizado varchar(120),
    habilitado boolean NOT NULL DEFAULT true,
    sintetico boolean NOT NULL DEFAULT false,
    revision uuid NOT NULL DEFAULT gen_random_uuid(),
    consumo_referencial_m3 numeric(10,2) CHECK (consumo_referencial_m3 >= 0),
    facturacion_referencial numeric(10,2) CHECK (facturacion_referencial >= 0)
);

CREATE TABLE IF NOT EXISTS public.padron_auditoria (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    numero_suministro varchar(9) NOT NULL REFERENCES public.padron_suministros(numero_suministro),
    actor_id bigint REFERENCES public.usuarios(id_usuario),
    accion text NOT NULL CHECK (accion IN ('alta','edicion','vinculacion','carga_demo')),
    cambios text[] NOT NULL DEFAULT '{}',
    fecha timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS padron_auditoria_fecha ON public.padron_auditoria(numero_suministro, fecha DESC);

-- Auth es el único servicio al que se exponen los datos de titularidad.
REVOKE ALL ON public.padron_suministros, public.padron_auditoria FROM PUBLIC;
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hidro_app_permisos_120') THEN
        GRANT SELECT, INSERT, UPDATE ON public.padron_suministros TO hidro_app_permisos_120;
        GRANT SELECT, INSERT ON public.padron_auditoria TO hidro_app_permisos_120;
        GRANT UPDATE (id_usuario) ON public.suministros TO hidro_app_permisos_120;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hm_auth') THEN
        GRANT SELECT, INSERT, UPDATE ON public.padron_suministros TO hm_auth;
        GRANT SELECT, INSERT ON public.padron_auditoria TO hm_auth;
    END IF;
END $$;

COMMIT;
