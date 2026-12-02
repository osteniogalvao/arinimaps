"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/crm2/ui/button";
import { Input } from "@/components/crm2/ui/input";
import { chamar } from "@/lib/crm2/api";

/** Adicionar link de material (Drive, Canva, pasta de fotos) ao imóvel. */
export function NovoMaterial({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const [titulo, setTitulo] = useState("");
  const [url, setUrl] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    const r = await chamar("/api/admin/imoveis/fluxo", "POST", { property_id: propertyId, acao: "material", titulo, url });
    if (!r.ok) { setErro(r.erro); return; }
    setTitulo(""); setUrl("");
    iniciar(() => router.refresh());
  }
  return (
    <form onSubmit={salvar} className="mt-3 grid gap-2 md:grid-cols-[1fr_2fr_auto]">
      <Input placeholder="Título (ex.: Fotos editadas)" value={titulo} onChange={(e) => setTitulo(e.target.value)} />
      <Input placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} required />
      <Button type="submit" disabled={pendente}>Adicionar</Button>
      {erro && <p role="alert" className="text-xs text-red-600 md:col-span-3">{erro}</p>}
    </form>
  );
}
