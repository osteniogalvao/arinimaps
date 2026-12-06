import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { exigirCrm2 } from "@/lib/crm2/sessao";
import { listarImoveis } from "@/lib/crm2/imoveis";
import { carteira } from "@/lib/crm-clientes";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/crm2/ui/card";
import { Badge } from "@/components/crm2/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/crm2/ui/tabs";
import { formatDateBR } from "@/lib/crm2/utils";
import { PROPERTY_TYPE_LABELS } from "@/lib/crm2/tipos";

type Situacao = "nao_iniciado" | "em_analise" | "pendente" | "aprovado";
const SITUACAO: Record<Situacao, { label: string; variant: "muted" | "warning" | "success" }> = {
  nao_iniciado: { label: "Não iniciado", variant: "muted" }, em_analise: { label: "Em análise", variant: "warning" },
  pendente: { label: "Pendente", variant: "warning" }, aprovado: { label: "Aprovado", variant: "success" },
};

/** Jurídico do CRM antigo: análise documental dos imóveis, documentos de clientes e contratos. */
export default async function JuridicoCrm2({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await exigirCrm2(["juridico", "operacoes", "administrativo"]);
  const tab = (await searchParams).tab ?? "imoveis";
  const admin = supabaseAdmin();
  const [imoveis, { data: docs }, { clientes }, { data: docsClientes }, { data: contratos }] = await Promise.all([
    listarImoveis({ limite: 300 }),
    admin.from("property_documents").select("property_id, tipo, verificado").is("substituido_por", null),
    carteira(500),
    admin.from("crm_documentos_clientes").select("id").limit(2000),
    admin.from("contratos_gerais").select("id, codigo, tipo, partes, validade, status").order("created_at", { ascending: false }).limit(50),
  ]);
  const porImovel = new Map<string, { total: number; conferidos: number; matricula: boolean }>();
  for (const d of docs ?? []) {
    const x = porImovel.get(d.property_id as string) ?? { total: 0, conferidos: 0, matricula: false };
    x.total++; if (d.verificado) x.conferidos++;
    if (d.tipo === "matricula" && d.verificado) x.matricula = true;
    porImovel.set(d.property_id as string, x);
  }
  const situacao = (id: string): Situacao => {
    const x = porImovel.get(id);
    if (!x) return "nao_iniciado";
    if (x.matricula && x.conferidos === x.total) return "aprovado";
    return x.conferidos ? "pendente" : "em_analise";
  };
  const linhas = imoveis.map((p) => ({ p, sit: situacao(p.id), docs: porImovel.get(p.id)?.total ?? 0 }));
  const conta = (s: Situacao[]) => linhas.filter((l) => s.includes(l.sit)).length;
  const totalDocs = (docs ?? []).length;

  return (
    <div className="crm2 space-y-6">
      <div>
        <h1 className="font-display text-3xl text-arini">Jurídico</h1>
        <p className="text-muted-foreground mt-1">Análise documental de imóveis e documentos de clientes.</p>
      </div>
      {/* Setor 02 Jurídico (documentos do Carlos, 02/12/2026): as mesmas telas da versão 1 */}
      <nav className="flex flex-wrap gap-2">
        {[["/admin/juridico/entrada", "A conferir"], ["/admin/juridico/contratos", "Contratos (quadro por etapa)"], ["/admin/juridico/pastas", "Documentos (pastas)"],
          ["/admin/juridico/editor", "Editor de documentos"], ["/admin/juridico/assinaturas", "Assinaturas"], ["/admin/juridico/modelos", "Modelos e cláusulas"],
          ["/admin/juridico/prazos", "Prazos e vencimentos"], ["/admin/juridico/lgpd", "LGPD"]].map(([href, rotulo]) => (
          <Link key={href} href={href} className="rounded-full border border-arini/30 px-4 py-1.5 text-sm text-arini hover:bg-arini/10">{rotulo}</Link>
        ))}
      </nav>
      <div className="grid md:grid-cols-5 gap-4">
        <Kpi label="Imóveis aprovados" valor={conta(["aprovado"])} cor="text-emerald-700" />
        <Kpi label="Em análise/pendente" valor={conta(["em_analise", "pendente"])} cor="text-amber-600" />
        <Kpi label="Docs. de imóveis" valor={totalDocs} />
        <Kpi label="Docs. de clientes" valor={(docsClientes ?? []).length} />
        <Kpi label="Contratos" valor={(contratos ?? []).length} />
      </div>
      <Tabs defaultValue={["imoveis", "clientes", "contratos"].includes(tab) ? tab : "imoveis"}>
        <TabsList>
          <TabsTrigger value="imoveis">Imóveis anexados</TabsTrigger>
          <TabsTrigger value="clientes">Clientes</TabsTrigger>
          <TabsTrigger value="contratos">Contratos</TabsTrigger>
        </TabsList>
        <TabsContent value="imoveis">
          <div className="grid lg:grid-cols-2 gap-4">
            {linhas.map(({ p, sit, docs: n }) => (
              <Card key={p.id}>
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2">
                    <span className="text-base">{p.codigo} — {p.titulo || PROPERTY_TYPE_LABELS[p.tipoNegocios]}</span>
                    <Badge variant={SITUACAO[sit].variant}>{SITUACAO[sit].label}</Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">{[p.cidade, p.uf].filter(Boolean).join("/")} · {n} documento(s)</p>
                  <Link href={`/admin/juridico/imoveis/${p.id}`} className="text-sm text-arini hover:text-gold-dark mt-2 inline-block">Abrir análise →</Link>
                </CardContent>
              </Card>
            ))}
            {linhas.length === 0 && <Card><CardContent className="py-10 text-center text-muted-foreground">Sem imóveis cadastrados.</CardContent></Card>}
          </div>
        </TabsContent>
        <TabsContent value="clientes">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Documentos por cliente</CardTitle>
              <Link href="/admin/registros/documentos-clientes" className="text-sm text-arini hover:text-gold-dark">Documentos de clientes →</Link></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-2">Cliente</th><th>Negócios</th><th>Contato</th></tr></thead>
                <tbody>
                  {clientes.map((c) => (
                    <tr key={c.chave} className="border-t hover:bg-muted/30">
                      <td className="py-2"><Link href={`/admin/clientes/${encodeURIComponent(c.chave)}`} className="text-arini hover:text-gold-dark font-medium">{c.nome}</Link></td>
                      <td>{c.oportunidades.length}</td>
                      <td>{c.telefone ?? c.email ?? "—"}</td>
                    </tr>
                  ))}
                  {clientes.length === 0 && <tr><td colSpan={3} className="py-6 text-center text-muted-foreground">Nenhum cliente.</td></tr>}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="contratos">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Contratos</CardTitle>
              <span className="flex gap-4"><Link href="/admin/juridico/contratos" className="text-sm text-arini hover:text-gold-dark">Quadro por etapa →</Link><Link href="/admin/registros/contratos" className="text-sm text-arini hover:text-gold-dark">Cadastrar →</Link></span></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-2">Código</th><th>Tipo</th><th>Partes</th><th>Validade</th><th>Status</th></tr></thead>
                <tbody>
                  {(contratos ?? []).map((c) => (
                    <tr key={c.id as string} className="border-t">
                      <td className="py-2 font-mono">{c.codigo as string}</td><td>{c.tipo as string}</td><td>{(c.partes as string) ?? "—"}</td>
                      <td>{formatDateBR(c.validade as string | null)}</td><td><Badge variant="outline">{c.status as string}</Badge></td>
                    </tr>
                  ))}
                  {(contratos ?? []).length === 0 && <tr><td colSpan={5} className="py-6 text-center text-muted-foreground">Nenhum contrato.</td></tr>}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Kpi({ label, valor, cor = "text-arini" }: { label: string; valor: number; cor?: string }) {
  return <Card><CardContent className="pt-6"><div className="text-xs uppercase text-muted-foreground">{label}</div><div className={`text-2xl font-semibold ${cor}`}>{valor}</div></CardContent></Card>;
}
