export const PALETAS_ATENDIMENTO = {
  whatsapp: "WhatsApp",
  verde_arini: "Verde Arini",
  grafite: "Grafite",
  azul: "Azul",
  dourado: "Dourado",
} as const;

export type PaletaAtendimento = keyof typeof PALETAS_ATENDIMENTO;
export const paletaValida = (valor:unknown):valor is PaletaAtendimento =>
  typeof valor==="string" && Object.hasOwn(PALETAS_ATENDIMENTO,valor);

export function paletaEfetiva(pessoal:unknown, padrao:unknown):PaletaAtendimento {
  return paletaValida(pessoal)?pessoal:paletaValida(padrao)?padrao:"verde_arini";
}
