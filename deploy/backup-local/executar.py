#!/usr/bin/env python3
"""Cópias privadas da VPS. Não acessa o R2."""
import argparse
from datetime import datetime, timezone
import fcntl
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

from arquivos import configuracao, fazer

ORIGEM = Path(__file__).resolve().parent
DESTINO = Path("/var/backups/arini-local")
AMBIENTE = Path("/opt/arini/app.env")
SCRIPTS = Path("/opt/arini/scripts")
IMAGEM = "arini-backup-local:pg17"
GERACAO = re.compile(r"^(\d{4}-\d\d-\d\d)T\d{6}Z-[a-z0-9_]{8}$")


def banco(env, pasta):
    if subprocess.run(["docker", "image", "inspect", IMAGEM], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        subprocess.run(["docker", "build", "--tag", IMAGEM, str(ORIGEM)], check=True)
    chaves = ("BACKUP_CHAVE", "BACKUP_PGHOST", "BACKUP_PGPORT", "BACKUP_PGUSER", "BACKUP_PGSSLROOTCERT",
              "PGSSLROOTCERT", "SUPABASE_PROJECT_REF", "SUPABASE_DB_PASSWORD")
    repasse = {k: env[k] for k in chaves if k in env}
    cli = ["docker", "run", "--rm", "--cpus=1.5", "--memory=3g", "--tmpfs", "/work:size=2400m,mode=0700",
           "--tmpfs", "/tmp:size=1800m,mode=1777", "-v", str(SCRIPTS) + ":/app/scripts:ro",
           "-v", str(pasta) + ":/destino"]
    for k in repasse:
        cli += ["--env", k]
    # Os dumps só passam ao volume privado depois de cifrados e conferidos.
    # /tmp e /work são RAM. O pg_restore da conferência roda somente em leitura.
    rotina = """set -eu
umask 077
node scripts/backup.mjs --local /work
set -- /work/*
test "$#" -eq 1
pasta="$1"
node scripts/backup-restaurar.mjs "$pasta/"*-public.dump.enc --conferir-par "$pasta/"*-auth-storage.dump.enc
cp "$pasta/"*.enc "$pasta/completo.json" /destino/
"""
    subprocess.run(cli + [IMAGEM, "sh", "-c", rotina], env={**os.environ, **repasse}, check=True)


def retencao(pai, hoje):
    geracoes = sorted((p for p in pai.iterdir() if GERACAO.fullmatch(p.name) and p.is_dir()
                       and not p.is_symlink() and (p / ".completo").is_file()), reverse=True)
    dias = sorted({p.name[:10] for p in geracoes}, reverse=True)
    for pasta in geracoes:
        dia = datetime.strptime(pasta.name[:10], "%Y-%m-%d").date()
        idade = (hoje - dia).days
        if pasta.name[:10] in dias[:7] or idade < 7 or (idade <= 31 and dia.weekday() == 6) or (idade <= 366 and dia.day == 1):
            continue
        if pasta.resolve().parent != pai.resolve():
            raise RuntimeError("Geração fora da pasta de backup")
        shutil.rmtree(pasta)


def executar(tipo, reter):
    os.umask(0o077)
    DESTINO.mkdir(mode=0o700, parents=True, exist_ok=True)
    pai = DESTINO / tipo
    pai.mkdir(mode=0o700, exist_ok=True)
    if any(p.is_symlink() or p.stat().st_uid != 0 or p.stat().st_mode & 0o077 for p in (DESTINO, pai)):
        raise PermissionError("Pasta de backup deve pertencer ao root com modo 0700")
    with (DESTINO / ".lock").open("a") as trava:
        fcntl.flock(trava, fcntl.LOCK_EX)
        if shutil.disk_usage(DESTINO).free < 6 * 1024**3:
            raise OSError("Menos de 6 GiB livres para backup")
        env = configuracao(AMBIENTE)
        inicio = datetime.now(timezone.utc)
        incompleta = Path(tempfile.mkdtemp(prefix=".parcial-", dir=pai))
        try:
            if tipo == "banco":
                banco(env, incompleta)
            else:
                fazer(env, incompleta / "arquivos.tar.gpg")
            (incompleta / ".completo").write_text(datetime.now(timezone.utc).isoformat() + "\n")
            final = pai / (inicio.strftime("%Y-%m-%dT%H%M%SZ-") + incompleta.name.rsplit("-", 1)[1])
            incompleta.rename(final)
        finally:
            if incompleta.exists():
                shutil.rmtree(incompleta)
        if reter:
            retencao(pai, inicio.date())
        print(f"Backup de {tipo} completo em {final.name}", flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("tipo", choices=("banco", "arquivos"))
    p.add_argument("--sem-retencao", action="store_true")
    args = p.parse_args()
    try:
        executar(args.tipo, not args.sem_retencao)
    except Exception as e:
        msg = f"Backup privado de {args.tipo} falhou ({type(e).__name__}, HTTP {getattr(e, 'code', '-')})"
        subprocess.run(["logger", "-p", "user.err", "-t", "arini-backup", msg])
        print(msg, file=sys.stderr)
        sys.exit(1)
