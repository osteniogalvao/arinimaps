import "server-only";
import { registrarAcoes } from "@/lib/registros-servidor";

/** Cadastros que vieram do CRM da Arini Negócios (migration 0184, auditoria 01/12/2026). */

const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const comMotivo = (obs: unknown, rotulo: string, motivo: string) =>
  [obs, `${rotulo} em ${hoje()}: ${motivo}`].filter(Boolean).join("\n");

registrarAcoes("documentos-clientes", {
  async entregue() { return { status: "entregue" }; },
  async assinado() { return { status: "assinado" }; },
  async cancelar({ linha, motivo }) { return { status: "cancelado", observacoes: comMotivo(linha.observacoes, "Cancelado", motivo) }; },
});

registrarAcoes("comissoes-avulsas", {
  async pagar() { return { status: "paga", pago_em: hoje() }; },
  async cancelar({ linha, motivo }) { return { status: "cancelada", observacoes: comMotivo(linha.observacoes, "Cancelada", motivo) }; },
});

registrarAcoes("contratos", {
  async enviar() { return { status: "enviado" }; },
  async assinar() { return { status: "assinado", assinado_em: hoje() }; },
  async cancelar({ linha, motivo }) { return { status: "cancelado", observacoes: comMotivo(linha.observacoes, "Cancelado", motivo) }; },
});
