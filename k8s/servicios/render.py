#!/usr/bin/env python3
"""Renderiza el perfil de demostración de Compose para un namespace Kubernetes."""
import base64
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
DOMAINS = {
    "auth": 3100, "billing": 3101, "operations": 3102, "realtime": 3103,
    "notifications": 3104, "gateway": 3000, "web": 80, "admin": 80, "db": 5432,
}
WORKERS = ("email-worker", "recovery-worker", "push-worker")
MIGRATIONS = (
    "003_verificacion_correo", "006_correo_outbox", "007_usuario_2fa",
    "011_recuperacion_clave", "012_notificaciones_push", "013_seguimiento_incidencias",
    "015_contratos_microservicios", "016_padron_titularidad", "017_acceso_administrativo", "018_correo_autogestionado",
)
SENSITIVE = re.compile(r"(PASSWORD|SECRET|_KEY$|DATABASE_URL)")


def manifest(kind, name, version="v1", **contents):
    return {"apiVersion": version, "kind": kind, "metadata": {"name": name}, **contents}


def env_resources(name, values):
    public, secret = {}, {}
    for key, raw in values.items():
        if raw is None:
            continue
        value = str(raw)
        if SENSITIVE.search(key):
            secret[key] = base64.b64encode(value.encode()).decode()
        else:
            public[key] = value
    resources, refs = [], []
    if public:
        resources.append(manifest("ConfigMap", name, data=public))
        refs.append({"configMapRef": {"name": name}})
    if secret:
        resources.append(manifest("Secret", name, type="Opaque", data=secret))
        refs.append({"secretRef": {"name": name}})
    return resources, refs


def db_files():
    sql_dir = ROOT / "Base-de-Datos"
    paths = ["lab/microservices-roles.sql", *(f"migrations/{name}.sql" for name in MIGRATIONS)]
    return {key: (sql_dir / key).read_text() for key in paths}


def pod_spec(container):
    return {
        "automountServiceAccountToken": False,
        "enableServiceLinks": False,
        "containers": [container],
    }


def deployment(name, pod, recreate=False):
    labels = {"app": name}
    spec = {
        "replicas": 1, "selector": {"matchLabels": labels},
        "template": {"metadata": {"labels": labels}, "spec": pod},
    }
    if recreate:
        spec["strategy"] = {"type": "Recreate"}
    return manifest("Deployment", name, "apps/v1", spec=spec)


def deploy_items(config):
    services = config["services"]
    if set(services) != {*DOMAINS, *WORKERS, "db-init"}:
        raise ValueError("Se requiere el perfil completo de compose.services.yaml.")
    if services["notifications"]["environment"].get("NOTIFICATIONS_DELIVERY_MODE") != "stub":
        raise ValueError("Este perfil solo admite correo simulado.")
    if services["auth"]["environment"].get("SUPPLY_OWNERSHIP_DEMO") != "1":
        raise ValueError("Este perfil solo admite el padrón sintético.")
    files = db_files()
    migration_id = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:12]
    migration_config = "sql-" + migration_id
    initial = (ROOT / "Base-de-Datos/init.sql").read_text()
    yield manifest("ConfigMap", "db-init", data={"01-init.sql": initial})
    yield manifest("ConfigMap", migration_config,
                   data={Path(key).name: value for key, value in files.items()})
    yield manifest("PersistentVolumeClaim", "datos", spec={
        "accessModes": ["ReadWriteOnce"], "resources": {"requests": {"storage": "2Gi"}}
    })
    for name in [*DOMAINS, *WORKERS, "db-init"]:
        definition = services[name]
        resources, refs = env_resources(name + "-env", definition.get("environment", {}))
        yield from resources
        container = {
            "name": name, "image": definition["image"],
            "imagePullPolicy": "IfNotPresent" if name in ("db", "db-init") else "Never",
        }
        if refs:
            container["envFrom"] = refs
        if definition.get("command"):
            container["args"] = definition["command"]
        pod = pod_spec(container)
        if name in (*WORKERS, "gateway", "auth", "billing", "operations", "realtime", "notifications"):
            container["securityContext"] = {
                "runAsUser": 1000, "runAsNonRoot": True, "allowPrivilegeEscalation": False,
                "readOnlyRootFilesystem": True, "capabilities": {"drop": ["ALL"]},
                "seccompProfile": {"type": "RuntimeDefault"},
            }
            container["volumeMounts"] = [{"name": "tmp", "mountPath": "/tmp"}]
            pod["volumes"] = [{"name": "tmp", "emptyDir": {}}]
        if name == "db-init":
            container["volumeMounts"] = [{"name": "sql", "mountPath": "/sql", "readOnly": True}]
            pod["volumes"] = [{"name": "sql", "configMap": {"name": migration_config, "items": [
                {"key": Path(key).name, "path": key} for key in files
            ]}}]
            pod["initContainers"] = [{
                "name": "esperar-db", "image": definition["image"],
                "command": ["sh", "-ec", "until pg_isready -h db -U hm_fixture -d hm_micro_lab; do sleep 2; done"],
            }]
            job = manifest("Job", "db-init-" + migration_id, "batch/v1", spec={
                "backoffLimit": 2, "activeDeadlineSeconds": 180,
                "template": {"spec": {**pod, "restartPolicy": "Never"}},
            })
            job["metadata"]["labels"] = {"app": "db-init"}
            yield job
            continue
        if name == "db":
            pod["volumes"] = [
                {"name": "datos", "persistentVolumeClaim": {"claimName": "datos"}},
                {"name": "db-init", "configMap": {"name": "db-init"}},
            ]
            pod["terminationGracePeriodSeconds"] = 60
            container["volumeMounts"] = [
                {"name": "datos", "mountPath": "/var/lib/postgresql"},
                {"name": "db-init", "mountPath": "/docker-entrypoint-initdb.d", "readOnly": True},
            ]
        if name in DOMAINS:
            port = DOMAINS[name]
            container["ports"] = [{"name": "app", "containerPort": port}]
            probe = {"tcpSocket": {"port": "app"}} if name == "db" else {
                "httpGet": {"path": "/" if name in ("web", "admin") else "/ready", "port": "app"}
            }
            container["readinessProbe"] = {**probe, "periodSeconds": 4, "timeoutSeconds": 3}
            yield manifest("Service", "backend" if name == "gateway" else name, spec={
                "selector": {"app": name},
                "ports": [{"port": port, "targetPort": "app"}],
            })
        yield deployment(name, pod, recreate=name == "db")


if __name__ == "__main__":
    try:
        items = list(deploy_items(json.load(sys.stdin)))
    except (ValueError, KeyError, OSError) as error:
        sys.exit(f"Configuración de Kubernetes incompleta ({type(error).__name__}).")
    json.dump({"apiVersion": "v1", "kind": "List", "items": items}, sys.stdout)
