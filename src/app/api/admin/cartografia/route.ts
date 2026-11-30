import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { ator, temSetor } from "@/lib/authz";
import { conferirOrigem, respostaOrigemNegada } from "@/lib/seguranca/origem";
import { converterDxf, ErroDxf } from "@/lib/geo/dxf";
import { falha, falhaBanco } from "@/lib/erros";
import { caminhoPlantaPublica } from "@/lib/geo/plantaPublica";
import { centroDe } from "@/lib/geo/deslocar";
import { ErroRaster, lerRaster } from "@/lib/cartografia/rasterUpload";
import { CorpoMuitoGrande, limitarFluxo } from "@/lib/seguranca/corpo-limitado";
import { salvarTextosPlanta, resumoTextos } from "@/lib/cartografia/textosPlanta";
import { ancorarPlanta, pontoValido } from "@/lib/geo/ancorar";

// Conversão de planta de cidade leva segundos, não milissegundos.
export const maxDuration = 300;

const MB = 1024 * 1024;
const LIMITE_MB = 200;

/** distância aproximada em km entre dois pontos em graus. */
function km(a: [number, number], b: [number, number]) {
  const R = 6371;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLng = ((b[0] - a[0]) * Math.PI) / 180;
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  const x = dLng * Math.cos(lat);
  return Math.round(R * Math.hypot(x, dLat) * 10) / 10;
}

/**
 * Sobe camada de cartografia urbana:
 *  - .dxf  → convertido em fluxo para GeoJSON WGS84 e publicado na hora
 *  - imagem georreferenciada (.tif/.png/.jpg) → vira job de tiles para o worker
 *  - .dwg  → recusado com instrução (formato fechado; exportar DXF no CAD)
 *
 * Toda recusa responde com motivo medido e caminho de saída — ver src/lib/erros.ts.
 */
export async function POST(request: Request) {
  // fora do matcher do proxy (arquivos grandes): a conferência de origem (CSRF) é aqui
  const origem = conferirOrigem(request);
  if (!origem.ok) return respostaOrigemNegada(origem.motivo);
  const a = await ator();
  if (!a || a.somenteLeitura || !temSetor(a, "cartografia")) {
    return falha(403, "sem_permissao", "Restrito à equipe da Arini.", {
      solucao: "Entre com uma conta da Arini para publicar cartografia.",
    });
  }

  /**
   * O arquivo vem como CORPO BRUTO, não como multipart.
   *
   * `request.formData()` monta o arquivo inteiro na memória antes de devolver
   * qualquer coisa — com 103 MB isso é o dobro em RAM só para começar a ler. Em
   * corpo bruto, `request.body` é um fluxo que o leitor de DXF consome direto,
   * e os metadados (nome, município) viajam na query string.
   */
  const q = new URL(request.url).searchParams;
  const municipality_id = q.get("municipality_id") ?? "";
  const nome = (q.get("nome") ?? "").trim();
  // distrito do município (Carlos, 18/11: Carneirinho › Fátima). Vazio = sede.
  const distrito = (q.get("distrito") ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const nomeArquivo = q.get("arquivo") ?? "";
  const zona = q.get("zona") ? Number(q.get("zona")) : undefined;
  // ponto marcado no mapa (Carlos, 30/11): a planta é publicada ali
  const pLng = Number(q.get("lng")), pLat = Number(q.get("lat"));
  const ponto: [number, number] | undefined =
    q.get("lng") && q.get("lat") && pontoValido(pLng, pLat) ? [pLng, pLat] : undefined;
  const tamanho = Number(request.headers.get("content-length") ?? 0);

  if (!request.body || !municipality_id || !nome || !nomeArquivo) {
    return falha(400, "campos_faltando", "Informe nome, município e o arquivo.", {
      motivo: [
        !nome && "nome da camada em branco",
        !municipality_id && "município não escolhido",
        (!request.body || !nomeArquivo) && "nenhum arquivo anexado",
      ].filter(Boolean).join("; ") || undefined,
      solucao: "Preencha os três campos antes de publicar.",
    });
  }

  const arquivo = { name: nomeArquivo, size: tamanho };
  const ext = (nomeArquivo.split(".").pop() ?? "").toLowerCase();

  if (ext === "dwg") {
    return falha(400, "formato_dwg", "DWG é formato fechado e não pode ser lido no servidor.", {
      motivo: "A leitura de DWG depende de biblioteca que só existe na máquina do desenvolvedor.",
      solucao: "No AutoCAD: Salvar como → DXF (qualquer versão) e envie o .dxf. A conversão aqui é automática.",
    });
  }
  if (arquivo.size > LIMITE_MB * MB) {
    return falha(400, "arquivo_grande", `Arquivo de ${(arquivo.size / MB).toFixed(0)} MB — o limite é ${LIMITE_MB} MB.`, {
      motivo: "Acima disso a conversão consome mais memória do que o servidor tem.",
      solucao: "No CAD, apague as camadas que não vão ao mapa (textos, cotas, paisagismo) e exporte de novo.",
      detalhes: { bytes: arquivo.size, limite_bytes: LIMITE_MB * MB },
    });
  }

  const admin = supabaseAdmin();

  // ---------- planta vetorial (DXF) ----------
  if (ext === "dxf") {
    let convertido;
    try {
      convertido = await converterDxf(limitarFluxo(request.body, LIMITE_MB * MB), zona, ponto);
    } catch (e) {
      if (e instanceof CorpoMuitoGrande) return falha(413, "arquivo_grande", `A planta passa do limite de ${LIMITE_MB} MB.`);
      if (e instanceof ErroDxf) {
        return falha(400, "dxf_ilegivel", e.message, {
          motivo: e.motivo, solucao: e.solucao, detalhes: e.detalhes,
        });
      }
      const msg = e instanceof Error ? e.message : String(e);
      const semMemoria = /heap|memory|allocation/i.test(msg);
      return falha(semMemoria ? 507 : 500, semMemoria ? "sem_memoria" : "dxf_erro_interno",
        semMemoria ? "O servidor ficou sem memória ao converter a planta." : "Não foi possível ler o DXF.", {
          motivo: msg,
          solucao: semMemoria
            ? "Reduza o arquivo no CAD (apague camadas de texto, cotas e paisagismo) e envie de novo."
            : "Mande esta tela para o desenvolvedor — o motivo acima identifica onde parou.",
          detalhes: { bytes: arquivo.size, arquivo: arquivo.name },
        });
    }

    // ---- ponto marcado no mapa: a planta vai até ele se ainda não cai lá ----
    const ancorada = ponto ? ancorarPlanta(convertido, ponto) : null;

    // ---- a planta caiu dentro do município escolhido? ----
    // A pergunta é de sobreposição, não de distância até o centro: município
    // rural grande tem centroide longe da mancha urbana (ver migration 0017).
    const [bx0, by0, bx1, by1] = convertido.bbox;
    const { data: ref } = await admin.rpc("fn_confere_planta", {
      p_municipality_id: municipality_id,
      p_x0: bx0, p_y0: by0, p_x1: bx1, p_y1: by1,
    });
    const conferencia = ref as {
      nome: string; tem_geom: boolean; intersecta: boolean | null;
      contido: boolean | null; distancia_km: number | null;
    } | null;
    const distanciaKm = conferencia?.distancia_km ?? null;

    if (conferencia?.intersecta === false && (distanciaKm ?? 0) > 30) {
      return falha(400, "planta_fora_do_municipio",
        `A planta caiu a ${distanciaKm} km de ${conferencia.nome}.`, {
          motivo: `${ponto ? "O ponto marcado no mapa fica fora do município escolhido." : `O desenho foi lido como UTM zona ${convertido.zona}`} e o retângulo dele não encosta no território do município escolhido — o centro ficou em ${convertido.centro[1].toFixed(4)}, ${convertido.centro[0].toFixed(4)}.`,
          solucao: ponto
            ? "Confira se o município selecionado é o certo e marque o ponto dentro dele."
            : "Confira se o município selecionado é o certo. Se for, marque no mapa o ponto onde a planta fica: ela é publicada ali.",
          detalhes: {
            centro_planta: convertido.centro, zona_detectada: convertido.zona,
            distancia_km: distanciaKm, municipio: conferencia.nome,
          },
        });
    }

    const corpo = Buffer.from(JSON.stringify(convertido.geojson));
    const camada = { id:crypto.randomUUID() };
    const publico = caminhoPlantaPublica();
    const path = `cartografia/vetor/${municipality_id}-${crypto.randomUUID()}.geojson`;
    const { error: upErro } = await admin.storage.from("media").upload(
      path, corpo, { contentType: "application/geo+json", upsert: true }
    );
    if (upErro) {
      return falha(502, "storage_recusou", "A planta foi convertida, mas o armazenamento recusou o arquivo.", {
        motivo: upErro.message,
        solucao: "Tente publicar de novo. Se repetir, o bucket de mídia pode estar sem espaço ou sem permissão.",
        detalhes: { path, bytes: corpo.length },
      });
    }

    const media = admin.storage.from("media");
    const {error: erroCopia} = await media.upload(publico,corpo,{contentType:"application/geo+json",upsert:false});
    if (erroCopia) {
      await media.remove([path,publico]);
      return falha(502,"copia_publica_falhou","Não foi possível preparar a cópia pública. A planta anterior continua ativa.");
    }
    // números de quadra/lote e áreas escritas: a fila os aplica ao gerar os
    // lotes. Gravados ANTES de publicar: fn_publicar_dxf já põe a geração na
    // fila, e numa planta pequena o serviço terminava antes de o arquivo de
    // textos existir — os lotes saíam sem quadra e número (29/11/2026).
    const erroTextos = convertido.textos.length ? await salvarTextosPlanta(admin, camada.id, convertido.textos) : null;
    const [x0, y0, x1, y1] = convertido.bbox;
    const {error} = await admin.rpc("fn_publicar_dxf",{
      ...(distrito ? { p_distrito: distrito } : {}),
      p_layer_id:camada.id,p_municipio:municipality_id,p_nome:nome,p_original:path,p_publico:publico,
      p_bytes:corpo.length,p_centro:centroDe(convertido.geojson as GeoJSON.FeatureCollection),
      p_diagnostico: {
        ...convertido.diagnostico,
        zona: convertido.zona,
        bbox: convertido.bbox,
        centro: convertido.centro,
        distancia_municipio_km: distanciaKm,
        dentro_do_municipio: conferencia?.intersecta ?? null,
        ...(distrito ? { distrito } : {}),
        // a releitura dos números do DXF repete a mesma leitura e o mesmo deslocamento
        ...(ponto ? { ancora: ponto, deslocamento_graus: ancorada?.deslocamento ?? [0, 0] } : {}),
        arquivo: arquivo.name,
        bytes_dxf: arquivo.size,
        extensao_km: [
          km([x0, y0], [x1, y0]),
          km([x0, y0], [x0, y1]),
        ],
      },
    });
    if (error) {
      // sem a migration 0158 o banco não conhece p_distrito (PostgREST: função não encontrada)
      if (distrito && (error.code === "PGRST202" || error.code === "42883")) {
        await media.remove([path,publico]);
        return falha(503,"migration","Falta atualizar o banco (migration 0158) para publicar plantas de distrito.");
      }
      if (/^[0-9A-Z]{5}$/.test(error.code) && !error.code.startsWith("08")) {
        await media.remove([path,publico]);
        if (error.code === "55000") return falha(409,"planta_em_uso",
          distrito ? `O distrito ${distrito} já tem uma planta com lotes, ajustes ou conteúdo cadastrado.`
            : "A sede do município já tem uma planta com lotes, ajustes ou conteúdo cadastrado.", {
          solucao: distrito
            ? "Abra Calibrar na planta existente do distrito. Para trocar o arquivo preservando esses dados, é preciso conciliar as duas versões."
            : "Se esta planta é de um distrito (ex.: Fátima, em Carneirinho), escolha o distrito no envio: cada distrito tem a sua planta e a da sede fica intacta. Se é a sede mesmo, abra Calibrar na planta existente.",
        });
        return falhaBanco("camada_nao_gravou",error);
      }
      const {data: salva} = await admin.from("cartography_layers").select("id").eq("id",camada.id).eq("source_path",path).maybeSingle();
      if (!salva) return falha(503,"camada_nao_confirmada","Não foi possível confirmar a publicação da planta.", {
        solucao:"Atualize a lista de camadas antes de enviar novamente.",
      });
    }


    await logAudit({
      user_id: a.userId, acao: "cartografia_dxf_publicada",
      entidade: "cartography_layers", entidade_id: camada.id,
      dados_depois: { nome, distrito: distrito || null, linhas: convertido.linhas, zona: convertido.zona, bytes: corpo.length },
    });

    const d = convertido.diagnostico;
    const avisos: string[] = [];
    if (convertido.zona === "local") {
      avisos.push("O desenho estava em coordenada local do CAD (sem georreferência): o centro dele foi posto no ponto marcado. Confira e ajuste em Calibrar sobre o satélite (girar e escala, se precisar).");
    } else if (ancorada?.movida) {
      avisos.push(`A planta caía a ${ancorada.distanciaKm.toLocaleString("pt-BR")} km do ponto marcado e foi levada até ele. O ajuste fino é em Calibrar sobre o satélite.`);
    } else if (ancorada) {
      avisos.push("A planta já caía no ponto marcado: a georreferência do desenho foi mantida.");
    }
    if (conferencia?.intersecta === false) {
      avisos.push(`O desenho não encosta no território de ${conferencia.nome} (${distanciaKm} km de distância) — confira se o município é o certo.`);
    } else if (conferencia?.contido === false) {
      avisos.push(`Parte da planta passa dos limites de ${conferencia.nome}. Normal quando o desenho cobre o entorno; estranho se for muito.`);
    }
    if (corpo.length > 8 * MB) {
      avisos.push(`A planta tem ${(corpo.length / MB).toFixed(1)} MB e pode ficar lenta no celular. Esconda as camadas de CAD que não são cadastro na tela de calibração.`);
    }
    if (erroTextos) avisos.push(`Os números de quadra e lote do desenho não foram guardados (${erroTextos}). Use "Ler quadra, lote e área do DXF" na planta.`);
    if (d.blocosNaoResolvidos > 0) {
      avisos.push(`${d.blocosNaoResolvidos} blocos do CAD não tinham definição no arquivo e não foram desenhados.`);
    }

    return NextResponse.json({
      ok: true,
      id: camada.id,
      tipo: "vetorial",
      textos: resumoTextos(convertido.textos),
      linhas: convertido.linhas,
      layers_cad: convertido.layersCad,
      zona: convertido.zona,
      bbox: convertido.bbox,
      centro: convertido.centro,
      distancia_municipio_km: distanciaKm,
      dentro_do_municipio: conferencia?.intersecta ?? null,
      municipio: conferencia?.nome ?? null,
      ancorada: ancorada ? { movida: ancorada.movida, distancia_km: ancorada.distanciaKm } : null,
      bytes: corpo.length,
      diagnostico: d,
      avisos,
      // o relógio começa no primeiro byte que chega: com leitura em fluxo, o
      // envio e a conversão acontecem ao mesmo tempo
      mensagem: `Planta publicada: ${convertido.linhas.toLocaleString("pt-BR")} linhas em ${convertido.layersCad} camadas do CAD, recebidas e convertidas em ${d.segundos}s.`,
    });
  }

  // ---------- imagem georreferenciada (vira tiles no worker) ----------
  let raster;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(municipality_id))
    return falha(400, "municipio_invalido", "Escolha um município válido.");
  try {
    raster = await lerRaster(request.body, LIMITE_MB * MB);
  } catch (e) {
    if (e instanceof ErroRaster) return falha(e.status, "raster_invalido", e.message);
    return falha(400, "raster_interrompido", "A leitura da imagem foi interrompida. Envie o arquivo novamente.");
  }
  const id = crypto.randomUUID();
  const path = `raster/${municipality_id.toLowerCase()}/${id}.${raster.ext}`;
  const storage = admin.storage.from("docs");
  const { error: upError } = await storage
    .upload(path, raster.bytes, {
      contentType: raster.contentType,
    });
  if (upError) {
    return falha(502, "storage_recusou", "O armazenamento recusou a imagem.", {
      motivo: upError.message,
      solucao: "Tente de novo; se repetir, avise o desenvolvedor.",
      detalhes: { path },
    });
  }

  const { error } = await admin.rpc("fn_enfileirar_raster", {
    p_layer_id:id, p_municipio:municipality_id, p_nome:nome, p_ext:raster.ext, p_bytes:raster.bytes.length,
  });
  if (error) {
    if (/^[0-9A-Z]{5}$/.test(error.code) && !error.code.startsWith("08")) {
      // Erro SQL: a transação inteira voltou. O coletor recolhe o arquivo se a remoção falhar.
      await storage.remove([path]);
      return falhaBanco("raster_nao_enfileirado", error);
    }
    // Uma resposta perdida não implica rollback. Preserve a fonte até confirmar.
    const { data: salvo } = await admin.from("cartography_layers").select("id").eq("id",id).eq("source_path",path).maybeSingle();
    if (!salvo) return falha(503,"raster_nao_confirmado","Não foi possível confirmar o processamento da imagem.", {
      solucao:"Atualize a lista de camadas antes de enviar novamente.",
    });
  }
  await logAudit({
    user_id: a.userId, acao: "cartografia_enviada",
    entidade: "cartography_layers", entidade_id: id, dados_depois: { nome, path },
  });

  return NextResponse.json({
    ok: true, tipo: "raster", id,
    avisos: ["A geração de tiles depende do worker. Enquanto ele não estiver no ar, a camada fica pendente."],
    mensagem: "Imagem enviada — o worker vai gerar os tiles e a camada entra no mapa.",
  });
}
