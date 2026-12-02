"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImageUp, Star, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { chamar } from "@/lib/crm2/api";
import { comprimirFoto } from "@/lib/midia/comprimirFoto";

/** Bloco de mídias da ficha do imóvel (CRM antigo): ver, enviar, escolher capa e remover. */
export function FotosImovel({ propertyId, fotos, podeEditar }: {
  propertyId: string; fotos: { id: string; url: string; capa: boolean; tipo: string }[]; podeEditar: boolean;
}) {
  const router = useRouter();
  const [enviando, setEnviando] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [, iniciar] = useTransition();

  async function enviar(lista: FileList | null) {
    if (!lista?.length) return;
    setErro(null);
    const falhas: string[] = [];
    let i = 0;
    for (const f of Array.from(lista)) {
      setEnviando(`Enviando ${++i} de ${lista.length}…`);
      const form = new FormData();
      form.append("fotos", await comprimirFoto(f));
      const r = await chamar<{ falhas?: string[] }>(`/api/crm2/imoveis/${propertyId}/fotos`, "POST", form);
      if (!r.ok) falhas.push(r.erro); else falhas.push(...(r.dados.falhas ?? []));
    }
    setEnviando("");
    if (falhas.length) setErro(falhas.join(" "));
    iniciar(() => router.refresh());
  }
  async function acao(metodo: "PATCH" | "DELETE", mediaId: string) {
    if (metodo === "DELETE" && !window.confirm("Remover esta foto do imóvel?")) return;
    const r = await chamar(`/api/crm2/imoveis/${propertyId}/fotos`, metodo, { media_id: mediaId, acao: "capa" });
    if (!r.ok) setErro(r.erro);
    iniciar(() => router.refresh());
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle>Mídias do imóvel ({fotos.length})</CardTitle>
        {podeEditar && (
          <label className="btn-gold inline-flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-sm">
            <ImageUp size={14} /> {enviando || "Enviar fotos"}
            <input type="file" accept="image/*" multiple className="hidden" disabled={!!enviando} onChange={(e) => enviar(e.target.files)} />
          </label>
        )}
      </CardHeader>
      <CardContent>
        {fotos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma mídia enviada ainda.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            {fotos.map((m) => (
              <div key={m.id} className="relative aspect-square rounded-md overflow-hidden bg-muted group">
                {m.tipo === "video"
                  ? <video src={m.url} preload="none" controls className="h-full w-full object-cover" />
                  : <a href={m.url} target="_blank" rel="noopener noreferrer"><img src={m.url} alt="" loading="lazy" className="h-full w-full object-cover group-hover:opacity-90" /></a>}
                {m.capa && <span className="absolute top-1 left-1 bg-gold-gradient text-arini text-[9px] font-bold px-1.5 py-0.5 rounded">CAPA</span>}
                {podeEditar && m.tipo !== "video" && (
                  <div className="absolute bottom-1 right-1 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    {!m.capa && <button type="button" onClick={() => acao("PATCH", m.id)} title="Usar como capa" className="rounded bg-white/90 p-1 text-arini"><Star size={12} /></button>}
                    <button type="button" onClick={() => acao("DELETE", m.id)} title="Remover" className="rounded bg-white/90 p-1 text-red-600"><Trash2 size={12} /></button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {erro && <p role="alert" className="mt-2 text-sm text-red-600">{erro}</p>}
        <p className="text-xs text-muted-foreground mt-2">Clique em uma mídia para abrir em tamanho original.</p>
      </CardContent>
    </Card>
  );
}
