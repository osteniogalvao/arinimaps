import { atorAtendimento } from "@/lib/atendimento";
import { redirect } from "next/navigation";
import { CabecalhoPagina } from "@/components/ui/Pagina";
import ChatInterno from "@/components/chat/ChatInterno";

export const metadata = { title: "Chat da equipe" };

/** O chat da equipe dentro do painel do Atendimento (mesmo chat de /admin/chat). */
export default async function ChatAtendimento({ searchParams }: PageProps<"/admin/atendimento/chat">) {
  const a = await atorAtendimento();
  if (!a) redirect("/entrar");
  if (!a.ehArini) redirect("/");
  const q = await searchParams;
  const inicial = typeof q.c === "string" && /^[0-9a-f-]{36}$/i.test(q.c) ? q.c : null;
  return (
    <div className="space-y-5">
      <CabecalhoPagina titulo="Chat da equipe" eyebrow="Atendimento" subtitulo="Conversa direta com qualquer pessoa da equipe e um canal para cada setor em que você atua." />
      <ChatInterno inicial={inicial} />
    </div>
  );
}
