#!/usr/bin/env python3
"""Arquiva os objetos do Supabase em um tar cifrado, sem gravar bytes em claro no disco."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class SemRedirecionamento(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def configuracao(arquivo):
    valores = {}
    for linha in Path(arquivo).read_text().splitlines():
        if linha and not linha.startswith("#") and "=" in linha:
            chave, valor = linha.split("=", 1)
            valores[chave] = valor
    return valores


class Storage:
    def __init__(self, env):
        url = env.get("NEXT_PUBLIC_SUPABASE_URL") or env["SUPABASE_URL"]
        if urlsplit(url).scheme != "https":
            raise ValueError("Storage exige HTTPS")
        self.url = url.rstrip("/") + "/storage/v1"
        self.chave = env["SUPABASE_SERVICE_ROLE_KEY"]
        self.http = build_opener(SemRedirecionamento())

    def abrir(self, caminho, body=None):
        headers = {"apikey": self.chave, "Authorization": "Bearer " + self.chave}
        if body is not None:
            headers["Content-Type"] = "application/json"
        req = Request(self.url + caminho, data=json.dumps(body).encode() if body is not None else None, headers=headers)
        return self.http.open(req, timeout=120)

    def inventario(self):
        objetos = {}
        buckets = []
        for offset in range(0, sys.maxsize, 100):
            params = urlencode({"limit": 100, "offset": offset, "sortColumn": "name", "sortOrder": "asc"})
            with self.abrir("/bucket?" + params) as r:
                pagina = json.load(r)
            if not isinstance(pagina, list):
                raise ValueError("Resposta de buckets inválida")
            for b in pagina:
                bucket = b["id"]
                if bucket in buckets:
                    raise ValueError("Página de buckets repetida")
                buckets.append(bucket)
                self.listar_pasta(bucket, "", objetos)
            if len(pagina) < 100:
                return sorted(buckets), objetos

    def listar_pasta(self, bucket, prefixo, objetos):
        for offset in range(0, sys.maxsize, 100):
            body = {"prefix": prefixo, "offset": offset, "limit": 100, "sortBy": {"column": "name", "order": "asc"}}
            with self.abrir("/object/list/" + quote(bucket, safe=""), body) as r:
                pagina = json.load(r)
            if not isinstance(pagina, list):
                raise ValueError("Resposta de objetos inválida")
            for item in pagina:
                nome = item["name"]
                if any(v in ("", ".", "..") or "/" in v or "\\" in v for v in (bucket, nome)):
                    raise ValueError("Caminho inválido no Storage")
                caminho = prefixo + "/" + nome if prefixo else nome
                if item["id"] is None:
                    self.listar_pasta(bucket, caminho, objetos)
                    continue
                chave = bucket + "/" + caminho
                if chave in objetos:
                    raise ValueError("Página de objetos repetida")
                meta = item["metadata"]
                objetos[chave] = [item["id"], int(meta["size"]), meta.get("eTag") or meta.get("etag"), item.get("updated_at")]
            if len(pagina) < 100:
                return


@contextlib.contextmanager
def gpg(senha, argumentos, **opcoes):
    leitura, escrita = os.pipe()
    try:
        os.write(escrita, senha.encode() + b"\n")
    finally:
        os.close(escrita)
    try:
        cmd = ["gpg", "--no-options", "--batch", "--no-symkey-cache", "--pinentry-mode", "loopback",
               "--passphrase-fd", str(leitura), *argumentos]
        with tempfile.TemporaryDirectory(prefix="arini-gpg-") as home, subprocess.Popen(
                cmd, pass_fds=(leitura,), env={**os.environ, "GNUPGHOME": home}, **opcoes) as processo:
            try:
                yield processo
            except BaseException:
                processo.kill()
                raise
            if processo.wait() != 0:
                raise RuntimeError("GPG falhou na gravação ou conferência")
    finally:
        os.close(leitura)


def fazer(env, destino):
    storage = Storage(env)
    senha = env["BACKUP_CHAVE"]
    if len(senha) < 16:
        raise ValueError("Chave de backup ausente ou curta")
    buckets, objetos = storage.inventario()
    with gpg(senha, ["--cipher-algo", "AES256", "--compress-algo", "none", "--symmetric", "--output", str(destino)],
             stdin=subprocess.PIPE) as cifrador:
        with cifrador.stdin as saida, tarfile.open(fileobj=saida, mode="w|") as tar:
            for chave, (_, tamanho, _, _) in sorted(objetos.items()):
                item = tarfile.TarInfo("objetos/" + chave)
                item.size, item.mode = tamanho, 0o600
                with storage.abrir("/object/" + quote(chave, safe="/")) as dados:
                    if dados.headers.get("Content-Length") and int(dados.headers["Content-Length"]) != tamanho:
                        raise ValueError("Tamanho do objeto mudou durante a cópia")
                    tar.addfile(item, dados)
                    if dados.read(1):
                        raise ValueError("Objeto excedeu o tamanho anunciado")
            inventario = json.dumps({"buckets": buckets, "objetos": objetos}, ensure_ascii=False).encode()
            meta = tarfile.TarInfo("inventario.json")
            meta.size, meta.mode = len(inventario), 0o600
            tar.addfile(meta, io.BytesIO(inventario))
    if (buckets, objetos) != storage.inventario():
        raise ValueError("O inventário mudou durante a cópia; repetir o backup")
    with gpg(senha, ["--decrypt", str(destino)], stdout=subprocess.DEVNULL):
        pass
    print(f"{len(buckets)} buckets, {len(objetos)} arquivos, {sum(i[1] for i in objetos.values())} bytes conferidos")


if __name__ == "__main__":
    try:
        fazer(configuracao(sys.argv[1]), Path(sys.argv[2]))
    except Exception as erro:
        # URLs, caminhos de objetos, documentos e chaves não entram no log.
        print(f"Falha no backup de arquivos ({type(erro).__name__}, HTTP {getattr(erro, 'code', '-')})", file=sys.stderr)
        sys.exit(1)
