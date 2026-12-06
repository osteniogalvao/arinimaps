"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/crm2/ui/input";
import { Label } from "@/components/crm2/ui/label";
import { Select } from "@/components/crm2/ui/select";
import { Textarea } from "@/components/crm2/ui/textarea";
import { Button } from "@/components/crm2/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { ImageUp, X } from "lucide-react";
import { chamar } from "@/lib/crm2/api";
import { comprimirFoto } from "@/lib/midia/comprimirFoto";
import { CATEGORY_LABELS, PROPERTY_TYPE_LABELS } from "@/lib/crm2/tipos";

/**
 * Formulário de captação do CRM da Arini Negócios (NovaCaptacaoForm /
 * EditPropertyForm), com os mesmos blocos e campos ajustados ao tipo. Grava
 * pela rota /api/crm2/imoveis no banco do Arini Brasil.
 */
type CaracConfig = { areaUnit: "m²" | "ha"; areaConstruida: boolean; dormitorios: boolean; suites: boolean; banheiros: boolean; vagas: boolean; anoConstrucao: boolean };

function categoriasFor(t: string): string[] {
  switch (t) {
    case "fazenda": case "sitio": case "chacara": case "rancho": case "rural": return ["venda", "arrendamento", "rural", "locacao"];
    case "terreno": return ["venda", "arrendamento", "locacao"];
    case "lote": case "loteamento": return ["venda", "venda_locacao"];
    case "casa": case "apartamento": case "comercial": case "galpao": return ["venda", "locacao", "venda_locacao"];
    default: return ["venda", "locacao", "venda_locacao", "arrendamento", "rural"];
  }
}
function caracConfig(t: string): CaracConfig {
  switch (t) {
    case "terreno": case "rural": return { areaUnit: "ha", areaConstruida: false, dormitorios: false, suites: false, banheiros: false, vagas: false, anoConstrucao: false };
    case "lote": case "loteamento": return { areaUnit: "m²", areaConstruida: false, dormitorios: false, suites: false, banheiros: false, vagas: false, anoConstrucao: false };
    case "fazenda": case "sitio": case "chacara": case "rancho": return { areaUnit: "ha", areaConstruida: true, dormitorios: true, suites: false, banheiros: true, vagas: true, anoConstrucao: false };
    case "comercial": case "galpao": return { areaUnit: "m²", areaConstruida: true, dormitorios: false, suites: false, banheiros: true, vagas: true, anoConstrucao: true };
    default: return { areaUnit: "m²", areaConstruida: true, dormitorios: true, suites: true, banheiros: true, vagas: true, anoConstrucao: true };
  }
}

const TIPOS = ["casa", "apartamento", "lote", "terreno", "loteamento", "fazenda", "sitio", "chacara", "rancho", "comercial", "galpao", "rural", "outros"];

export type ValoresCaptacao = {
  tipo_negocios: string; categoria: string; titulo: string; descricao: string; valor: number | null; area_total: number | null;
  area_construida: number | null; dormitorios: number | null; suites: number | null; banheiros: number | null; vagas: number | null;
  ano_construcao: number | null; endereco: string; cep: string; bairro: string; municipality_id: string | null; maps_url: string;
  proprietario_nome: string; proprietario_telefone: string;
};

export function FormCaptacao({ municipios, id, inicial, aprovado }: {
  municipios: { id: string; nome: string; uf: string }[];
  /** com id = edição */
  id?: string;
  inicial?: ValoresCaptacao;
  /** imóvel já aprovado: título, descrição, valor e área vão para Operações aprovar */
  aprovado?: boolean;
}) {
  const router = useRouter();
  const [salvando, setSalvando] = useState(false);
  const [etapa, setEtapa] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [selType, setSelType] = useState(inicial?.tipo_negocios ?? "casa");
  const [selCategory, setSelCategory] = useState(inicial?.categoria ?? "venda");
  const [files, setFiles] = useState<File[]>([]);
  const carac = caracConfig(selType);
  const categorias = categoriasFor(selType);

  useEffect(() => {
    if (!categoriasFor(selType).includes(selCategory)) setSelCategory(categoriasFor(selType)[0]);
  }, [selType, selCategory]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const enviar = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "enviar";
    setError(null); setAviso(null); setSalvando(true);
    const fd = new FormData(e.currentTarget);
    const g = (k: string) => String(fd.get(k) ?? "").trim();
    const corpo: Record<string, unknown> = {
      tipo_negocios: selType, categoria: selCategory, titulo: g("titulo"), descricao: g("descricao"),
      valor: g("valor"), area_total: g("area_total"), area_construida: g("area_construida"), dormitorios: g("dormitorios"),
      suites: g("suites"), banheiros: g("banheiros"), vagas: g("vagas"), ano_construcao: g("ano_construcao"),
      endereco: g("endereco"), cep: g("cep"), bairro: g("bairro"), municipality_id: g("municipality_id") || null,
      maps_url: g("maps_url"), lat: g("lat"), lng: g("lng"),
      proprietario_nome: g("proprietario_nome"), proprietario_telefone: g("proprietario_telefone"),
    };
    if (!id) {
      corpo.captacao = {
        equipamentos: ["camera", "drone", "gimbal", "celular"].filter((k) => fd.get(`eq_${k}`) === "on"),
        materiais: ["foto", "video", "reels", "tour", "drone"].filter((k) => fd.get(`mat_${k}`) === "on"),
        placa: fd.get("placa") === "on", link_midias: g("link_midias"), relatorio: g("relatorio"),
      };
      corpo.enviar = enviar;
    }
    try {
      setEtapa(id ? "Salvando dados do imóvel" : "Gerando código e salvando o imóvel");
      const r = id
        ? await chamar<{ aplicado?: boolean; mensagem?: string }>("/api/crm2/imoveis", "PATCH", { ...corpo, id, acao: "salvar" })
        : await chamar<{ id: string; codigo: string }>("/api/crm2/imoveis", "POST", corpo);
      if (!r.ok) { setError(r.erro); return; }
      const alvo = id ?? (r.dados as { id: string }).id;
      if (files.length) {
        setEtapa(`Enviando ${files.length} foto(s)`);
        const falhas: string[] = [];
        for (const f of files) {
          const form = new FormData();
          form.append("fotos", await comprimirFoto(f));
          const up = await chamar<{ falhas?: string[] }>(`/api/crm2/imoveis/${alvo}/fotos`, "POST", form);
          if (!up.ok) falhas.push(up.erro); else falhas.push(...(up.dados.falhas ?? []));
        }
        if (falhas.length) { setError(`Imóvel salvo, mas ${falhas.length} foto(s) falharam: ${falhas.join(" ")} Reenvie na ficha do imóvel.`); router.refresh(); return; }
      }
      const relatorio = g("relatorio");
      if (!id && relatorio && g("obs_setor")) {
        setEtapa("Registrando a observação para o setor");
        await chamar("/api/admin/imoveis/ficha", "POST", { id: alvo, acao: "observacao", setor: g("obs_setor"), texto: relatorio });
      }
      if (id && (r.dados as { aplicado?: boolean }).aplicado === false) setAviso((r.dados as { mensagem?: string }).mensagem ?? "Alteração enviada para aprovação.");
      router.push(`/admin/captacao/${alvo}`);
      router.refresh();
    } finally {
      setSalvando(false); setEtapa("");
    }
  }

  const v = inicial;
  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {salvando && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40">
          <div className="rounded-lg bg-white p-6 shadow-xl text-center space-y-2 w-80">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-gold border-t-transparent" />
            <div className="font-semibold text-arini">Salvando captação</div>
            <div className="text-sm text-muted-foreground">{etapa}…</div>
          </div>
        </div>
      )}
      {aprovado && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Este imóvel já foi aprovado. Título, descrição, valor e área vão para Operações aprovar antes de mudar o anúncio; o resto vale na hora.
        </div>
      )}
      <Card>
        <CardHeader><CardTitle>Dados básicos</CardTitle></CardHeader>
        <CardContent className="grid md:grid-cols-2 gap-4">
          <div>
            <Label>Tipo*</Label>
            <Select name="type" required value={selType} onChange={(e) => setSelType(e.target.value)} className="mt-1.5">
              {TIPOS.map((k) => <option key={k} value={k}>{PROPERTY_TYPE_LABELS[k]}</option>)}
            </Select>
          </div>
          <div>
            <Label>Categoria*</Label>
            <Select name="category" required value={selCategory} onChange={(e) => setSelCategory(e.target.value)} className="mt-1.5">
              {categorias.map((k) => <option key={k} value={k}>{CATEGORY_LABELS[k]}</option>)}
            </Select>
          </div>
          {!id && (
            <div className="md:col-span-2 rounded-md bg-gold/10 border border-gold/30 px-3 py-2 text-sm">
              Código do imóvel: gerado em sequência ao salvar (padrão do Arini Brasil, <span className="font-mono font-semibold text-arini">AIB-…</span>).
            </div>
          )}
          <div className="md:col-span-2"><Label>Título (opcional)</Label><Input name="titulo" defaultValue={v?.titulo} className="mt-1.5" placeholder="Ex.: Casa térrea no Jardim das Acácias" /></div>
          <div className="md:col-span-2"><Label>Descrição</Label><Textarea name="descricao" defaultValue={v?.descricao} rows={4} className="mt-1.5" placeholder="Descreva o imóvel…" /></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Características e valor</CardTitle>
          <p className="text-xs text-muted-foreground">Campos ajustados ao tipo: {PROPERTY_TYPE_LABELS[selType]}.</p>
        </CardHeader>
        <CardContent className="grid md:grid-cols-3 gap-4">
          <div><Label>Valor (R$)*</Label><Input name="valor" type="number" step="0.01" required defaultValue={v?.valor ?? ""} className="mt-1.5" /></div>
          <div><Label>Área total ({carac.areaUnit})</Label><Input name="area_total" type="number" step="0.01" defaultValue={v?.area_total ?? ""} className="mt-1.5" placeholder={carac.areaUnit === "ha" ? "em hectares" : "em m²"} /></div>
          {carac.areaConstruida && <div><Label>Área construída (m²)</Label><Input name="area_construida" type="number" step="0.01" defaultValue={v?.area_construida ?? ""} className="mt-1.5" /></div>}
          {carac.dormitorios && <div><Label>Dormitórios</Label><Input name="dormitorios" type="number" min="0" defaultValue={v?.dormitorios ?? ""} className="mt-1.5" /></div>}
          {carac.suites && <div><Label>Suítes</Label><Input name="suites" type="number" min="0" defaultValue={v?.suites ?? ""} className="mt-1.5" /></div>}
          {carac.banheiros && <div><Label>Banheiros</Label><Input name="banheiros" type="number" min="0" defaultValue={v?.banheiros ?? ""} className="mt-1.5" /></div>}
          {carac.vagas && <div><Label>Vagas</Label><Input name="vagas" type="number" min="0" defaultValue={v?.vagas ?? ""} className="mt-1.5" /></div>}
          {carac.anoConstrucao && <div><Label>Ano de construção</Label><Input name="ano_construcao" type="number" min="1900" max="2100" defaultValue={v?.ano_construcao ?? ""} className="mt-1.5" /></div>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Localização</CardTitle></CardHeader>
        <CardContent className="grid md:grid-cols-3 gap-4">
          <div className="md:col-span-2"><Label>Endereço</Label><Input name="endereco" defaultValue={v?.endereco} className="mt-1.5" /></div>
          <div><Label>CEP</Label><Input name="cep" defaultValue={v?.cep} className="mt-1.5" /></div>
          <div><Label>Bairro</Label><Input name="bairro" defaultValue={v?.bairro} className="mt-1.5" /></div>
          <div className="md:col-span-2">
            <Label>Cidade / UF</Label>
            <Select name="municipality_id" defaultValue={v?.municipality_id ?? ""} className="mt-1.5">
              <option value="">Escolha o município</option>
              {municipios.map((m) => <option key={m.id} value={m.id}>{m.nome}/{m.uf}</option>)}
            </Select>
          </div>
          <div className="md:col-span-3">
            <Label>Link do Google Maps</Label>
            <Input name="maps_url" type="url" defaultValue={v?.maps_url} className="mt-1.5" placeholder="Cole aqui o link compartilhado do Google Maps (https://maps.app.goo.gl/…)" />
            <p className="text-xs text-muted-foreground mt-1">Opcional. Usado no botão “Ver no Google Maps” da ficha.</p>
          </div>
          <div><Label>Latitude</Label><Input name="lat" type="number" step="any" className="mt-1.5" /></div>
          <div><Label>Longitude</Label><Input name="lng" type="number" step="any" className="mt-1.5" /></div>
          <p className="md:col-span-3 text-xs text-muted-foreground">Com latitude e longitude o imóvel já entra com o ponto no mapa; a divisa exata é desenhada por Operações na ficha completa.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Proprietário</CardTitle></CardHeader>
        <CardContent className="grid md:grid-cols-2 gap-4">
          <div><Label>Nome do proprietário</Label><Input name="proprietario_nome" defaultValue={v?.proprietario_nome} className="mt-1.5" /></div>
          <div><Label>Telefone / WhatsApp</Label><Input name="proprietario_telefone" defaultValue={v?.proprietario_telefone} className="mt-1.5" /></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Mídias do imóvel</CardTitle>
          <p className="text-xs text-muted-foreground">Fotos (JPG, PNG, WEBP ou HEIC). A primeira vira a capa; dá para trocar depois na ficha.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-sm text-muted-foreground hover:bg-muted/40">
            <ImageUp className="text-gold-dark" />
            Clique para escolher as fotos
            <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => setFiles((f) => [...f, ...Array.from(e.target.files ?? [])].slice(0, 40))} />
          </label>
          {files.length > 0 && (
            <ul className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              {files.map((f, i) => (
                <li key={i} className="flex items-center justify-between gap-2 rounded border px-2 py-1">
                  <span className="truncate">{f.name}</span>
                  <button type="button" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} aria-label="Tirar"><X size={12} /></button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {!id && (
        <Card>
          <CardHeader><CardTitle>Informações da captação</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <Label>Ou link de um drive com as mídias (opcional)</Label>
              <Input name="link_midias" type="url" className="mt-1.5" placeholder="https://drive.google.com/…" />
            </div>
            <div>
              <div className="font-medium text-arini mb-2">Equipamentos utilizados</div>
              <div className="flex flex-wrap gap-4">
                {[["camera", "Câmera"], ["drone", "Drone"], ["gimbal", "Gimbal"], ["celular", "Celular"]].map(([k, l]) => (
                  <label key={k} className="flex items-center gap-2"><input type="checkbox" name={`eq_${k}`} /> {l}</label>
                ))}
              </div>
            </div>
            <div>
              <div className="font-medium text-arini mb-2">Material produzido</div>
              <div className="flex flex-wrap gap-4">
                {[["foto", "Fotos"], ["video", "Vídeo"], ["reels", "Reels"], ["tour", "Tour 360"], ["drone", "Drone"]].map(([k, l]) => (
                  <label key={k} className="flex items-center gap-2"><input type="checkbox" name={`mat_${k}`} /> {l}</label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2"><input type="checkbox" name="placa" /> Placa colocada no imóvel</label>
            <div>
              <Label>Relatório / observações</Label>
              <Textarea name="relatorio" rows={3} className="mt-1.5" placeholder="Como foi a captação, combinados com o proprietário…" />
            </div>
            <div className="max-w-xs">
              <Label>Enviar o relatório como observação para o setor</Label>
              <Select name="obs_setor" defaultValue="marketing" className="mt-1.5">
                <option value="">Não enviar</option>
                <option value="marketing">Marketing</option>
                <option value="operacoes">Operações (Administrativo)</option>
                <option value="juridico">Jurídico</option>
                <option value="financeiro">Financeiro</option>
                <option value="comercial">Comercial (Recepção)</option>
                <option value="diretoria">Diretoria</option>
              </Select>
            </div>
          </CardContent>
        </Card>
      )}

      {error && <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {aviso && <div role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{aviso}</div>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.back()}>Cancelar</Button>
        {id ? (
          <Button type="submit" variant="gold" disabled={salvando}>Salvar alterações</Button>
        ) : (
          <>
            <Button type="submit" value="rascunho" variant="outline" disabled={salvando}>Salvar como rascunho</Button>
            <Button type="submit" value="enviar" variant="gold" disabled={salvando}>Salvar e enviar para aprovação</Button>
          </>
        )}
      </div>
    </form>
  );
}
