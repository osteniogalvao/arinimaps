import "server-only";
import { ErroRegistro, registrarAcoes, type ContextoAcao } from "@/lib/registros-servidor";

async function alterarContrato({ id, ator, admin, motivo }: ContextoAcao, acao: string) {
  const { error } = await admin.rpc("fn_contrato_locacao_acao", {
    p_contrato: id, p_ator: ator.userId, p_acao: acao, p_motivo: motivo,
  });
  if (error) {
    if (error.code === "42501") throw new ErroRegistro("Sem permissão para alterar este contrato.", 403);
    if (error.code === "P0002") throw new ErroRegistro("Contrato não encontrado.", 404);
    if (error.code === "22023") throw new ErroRegistro("Confira a situação atual do contrato e o motivo da alteração.", 409);
    throw new ErroRegistro("Não foi possível salvar o contrato e as parcelas.", 503);
  }
  return null;
}

registrarAcoes("contratos-locacao", {
  suspender: ctx => alterarContrato(ctx, "suspender"),
  reativar: ctx => alterarContrato(ctx, "reativar"),
  encerrar: ctx => alterarContrato(ctx, "encerrar"),
});
