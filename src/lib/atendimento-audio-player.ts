/** Gravações WebM em fluxo podem chegar sem a duração no cabeçalho. */
export function prepararDuracaoDoAudio(audio: HTMLAudioElement) {
  let escolhido = false;
  let tentou = false;
  let cancelarBusca = () => {};

  function verificar() {
    if (!escolhido || tentou || audio.paused || audio.duration !== Infinity) return;
    tentou = true;
    const posicao = audio.currentTime;
    const eventos = new AbortController();
    let retomada = true;
    const espera = window.setTimeout(restaurar, 8000);

    cancelarBusca = () => {
      eventos.abort();
      window.clearTimeout(espera);
    };
    function restaurar() {
      cancelarBusca();
      if (audio.error || !audio.isConnected) return;
      audio.currentTime = posicao;
      if (retomada && audio.paused) void audio.play().catch(() => {});
    }
    function mediu() {
      if (!audio.seeking && Number.isFinite(audio.duration) && audio.duration > 0) restaurar();
    }
    audio.addEventListener("seeked", mediu, { signal: eventos.signal });
    audio.addEventListener("durationchange", mediu, { signal: eventos.signal });
    audio.addEventListener("ended", mediu, { signal: eventos.signal });
    audio.addEventListener("pause", () => { if (!audio.ended) retomada = false; }, { signal: eventos.signal });
    // O navegador localiza o último pacote com a própria sessão e a rota de byte ranges.
    try { audio.currentTime = 1e10; } catch { cancelarBusca(); }
  }
  function aoReproduzir() { escolhido = true; verificar(); }
  audio.addEventListener("play", aoReproduzir);
  audio.addEventListener("loadedmetadata", verificar);
  audio.addEventListener("durationchange", verificar);
  return () => {
    cancelarBusca();
    audio.removeEventListener("play", aoReproduzir);
    audio.removeEventListener("loadedmetadata", verificar);
    audio.removeEventListener("durationchange", verificar);
  };
}
