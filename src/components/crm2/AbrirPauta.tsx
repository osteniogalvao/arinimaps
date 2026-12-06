"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { chamar } from "@/lib/crm2/api";

export function AbrirPauta({ imovel }: { imovel: string }) {
  const router = useRouter();
  const [aviso, setAviso] = useState("");
  async function abrir() {
    const r = await chamar<{ id: string }>(`/api/admin/marketing/producao/${imovel}`, "POST", {
      acao: "iniciar",
    });
    if (r.ok) router.push(`/admin/marketing/producao/${r.dados.id}`);
    else setAviso(r.erro);
  }
  return (
    <div>
      <button onClick={abrir} className="lp-btn lp-btn-verde">
        Abrir pauta de produção
      </button>
      {aviso && <p role="alert">{aviso}</p>}
    </div>
  );
}
