"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { Button } from "@/components/crm2/ui/button";
import { Select } from "@/components/crm2/ui/select";
import { Textarea } from "@/components/crm2/ui/textarea";
import { Badge } from "@/components/crm2/ui/badge";
import { chamar } from "@/lib/crm2/api";
import { formatDateTimeBR } from "@/lib/crm2/utils";
import { SETOR_LABEL } from "@/lib/crm2/tipos";

/**
 * Observações por setor (CRM antigo). No Arini Brasil cada nota é assinada
 * pelo setor de quem escreve (imovel_observacoes, as mesmas da versão 1).
 */
export function Observacoes({ propertyId, meusSetores, itens }: {
  propertyId: string; meusSetores: string[];
  itens: { id: string; setor: string; texto: string; autor: string; created_at: string }[];
}) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [setor, setSetor] = useState(meusSetores[0] ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  async function add() {
    if (!texto.trim()) return;
    setErro(null);
    const r = await chamar("/api/admin/imoveis/ficha", "POST", { id: propertyId, acao: "observacao", setor, texto: texto.trim() });
    if (!r.ok) { setErro(r.erro); return; }
    setTexto("");
    iniciar(() => router.refresh());
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Observações por setor</CardTitle>
        <p className="text-xs text-muted-foreground">Anotações dos setores sobre este imóvel (as mesmas da versão 1).</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {meusSetores.length > 0 && (
          <div className="space-y-2">
            <Textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva a observação…" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Assinar como setor:</span>
              <Select value={setor} onChange={(e) => setSetor(e.target.value)} className="w-auto min-w-[200px]">
                {meusSetores.map((s) => <option key={s} value={s}>{SETOR_LABEL[s] ?? s}</option>)}
              </Select>
              <Button type="button" size="sm" variant="gold" onClick={add} disabled={pendente || !texto.trim()}>
                <Send size={14} /> {pendente ? "Enviando…" : "Enviar"}
              </Button>
            </div>
            {erro && <p className="text-xs text-red-600">{erro}</p>}
          </div>
        )}
        <div className="space-y-2">
          {itens.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma observação ainda.</p>}
          {itens.map((o) => (
            <div key={o.id} className="rounded-md border p-3 text-sm bg-card">
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2 text-xs">
                  <Badge variant="gold">{SETOR_LABEL[o.setor] ?? o.setor}</Badge>
                  <span className="text-muted-foreground">{o.autor}</span>
                </div>
                <span className="text-[11px] text-muted-foreground">{formatDateTimeBR(o.created_at)}</span>
              </div>
              <div className="whitespace-pre-line">{o.texto}</div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
