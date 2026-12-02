"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileUp, ExternalLink, Circle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { Button } from "@/components/crm2/ui/button";
import { Select } from "@/components/crm2/ui/select";
import { Badge } from "@/components/crm2/ui/badge";
import { chamar } from "@/lib/crm2/api";
import { formatDateBR } from "@/lib/crm2/utils";

/**
 * Documentos do imóvel (PropertyDocuments do CRM antigo) sobre a rota de
 * documentos do Arini Brasil: anexar (vira versão nova se o tipo já existe)
 * e conferir (Operações e Jurídico). Aprovar e publicar dependem da matrícula
 * conferida.
 */
const TIPOS: Record<string, string> = {
  matricula: "Matrícula / escritura", autorizacao: "Autorização / termo de exclusividade", contrato: "Contrato de compra e venda",
  car: "CAR", itr: "ITR", ccir: "CCIR", iptu: "IPTU", planta: "Planta / projeto", edital: "Edital (leilão)", outro: "Outro documento",
};

type Doc = { id: string; tipo: string; nome_arquivo: string | null; verificado: boolean; created_at: string; versao: number; url: string; conferir_exclusividade?: boolean };

export function DocumentosImovel({ propertyId, podeConferir, podeEnviar }: { propertyId: string; podeConferir: boolean; podeEnviar: boolean }) {
  const router = useRouter();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [tipo, setTipo] = useState("matricula");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    const r = await fetch(`/api/imoveis/${propertyId}/documentos`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    setDocs((r?.documentos ?? []) as Doc[]);
  }, [propertyId]);
  useEffect(() => { void carregar(); }, [carregar]);

  async function enviar(arq: File | undefined) {
    if (!arq) return;
    setErro(null); setEnviando(true);
    const form = new FormData();
    form.append("arquivo", arq); form.append("tipo", tipo);
    const r = await chamar(`/api/imoveis/${propertyId}/documentos`, "POST", form);
    setEnviando(false);
    if (!r.ok) { setErro(r.erro); return; }
    await carregar(); router.refresh();
  }
  async function conferir(d: Doc, verificado: boolean) {
    setErro(null);
    const corpo: Record<string, unknown> = { documento_id: d.id, verificado };
    if (verificado && d.conferir_exclusividade) {
      const data = window.prompt("Data em que o termo foi assinado (AAAA-MM-DD):", new Date().toISOString().slice(0, 10));
      if (!data) return;
      const prazo = window.prompt("Prazo da exclusividade em meses (6 ou 12):", "6");
      corpo.assinada_em = data; corpo.prazo_meses = Number(prazo);
    }
    const r = await chamar(`/api/imoveis/${propertyId}/documentos`, "PATCH", corpo);
    if (!r.ok) { setErro(r.erro); return; }
    await carregar(); router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Documentos do imóvel</CardTitle>
        <p className="text-xs text-muted-foreground">Matrícula, autorização, contratos e demais documentos anexados ao longo do processo.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {podeEnviar && (
          <div className="flex flex-wrap items-center gap-2">
            <Select value={tipo} onChange={(e) => setTipo(e.target.value)} className="w-auto min-w-[240px]">
              {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <label className="btn-gold inline-flex h-10 cursor-pointer items-center gap-2 rounded-md px-4 text-sm">
              <FileUp size={14} /> {enviando ? "Enviando…" : "Anexar documento"}
              <input type="file" className="hidden" disabled={enviando} onChange={(e) => enviar(e.target.files?.[0])} />
            </label>
          </div>
        )}
        {docs === null ? <p className="text-sm text-muted-foreground">Carregando…</p> : docs.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum documento anexado.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-arini">{TIPOS[d.tipo] ?? d.tipo} {d.versao > 1 && <span className="text-xs text-muted-foreground">· versão {d.versao}</span>}</div>
                  <div className="text-xs text-muted-foreground truncate">{d.nome_arquivo ?? "arquivo"} · {formatDateBR(d.created_at)}</div>
                </div>
                <div className="flex items-center gap-2">
                  {d.verificado ? <Badge variant="success"><CheckCircle2 size={12} className="mr-1" /> Conferido</Badge> : <Badge variant="warning"><Circle size={12} className="mr-1" /> A conferir</Badge>}
                  <a href={d.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-arini hover:text-gold-dark"><ExternalLink size={12} /> Abrir</a>
                  {podeConferir && (
                    <Button size="sm" variant="ghost" onClick={() => conferir(d, !d.verificado)}>{d.verificado ? "Desmarcar" : "Marcar como conferido"}</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      </CardContent>
    </Card>
  );
}
