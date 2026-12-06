"use client";
import { useEffect, useRef } from "react";

type Aviso = { id:string; link:string|null; lida_em:string|null; created_at:string };
export default function AvisosPessoais({som,desktop}:{som:boolean;desktop:boolean}) {
  const audio = useRef<AudioContext|null>(null);
  useEffect(()=>{
    if(!som && !desktop) return;
    let vistos:Set<string>|null = null;
    function iniciar() {
      if(!som || !("AudioContext" in window)) return;
      try { audio.current ??= new AudioContext(); void audio.current.resume().catch(()=>undefined); } catch { /* navegador sem áudio */ }
    }
    function conferir(event:Event) {
      const itens = (event as CustomEvent<Aviso[]>).detail;
      if(!Array.isArray(itens))return;
      const caixa = itens.filter(i=>i.link?.startsWith("/admin/atendimento?conversa="));
      const novas = vistos!==null && caixa.some(i=>!i.lida_em && !vistos?.has(i.id));
      vistos = new Set(caixa.map(i=>i.id));
      if(!novas)return;
      if(som && audio.current?.state==="running") {
        const a=audio.current, nota=a.createOscillator(), volume=a.createGain();
        const agora=a.currentTime;
        nota.frequency.value=640; volume.gain.setValueAtTime(0.06,agora);
        volume.gain.exponentialRampToValueAtTime(0.001,agora+0.16);
        nota.connect(volume); volume.connect(a.destination); nota.start(agora); nota.stop(agora+0.17);
      }
      if(desktop && document.hidden && "Notification" in window && Notification.permission==="granted") {
        try { new Notification("Atendimento", {body:"Você recebeu um aviso na sua caixa.", tag:"arini-atendimento"}); } catch { /* navegador sem notificações de aba */ }
      }
    }
    window.addEventListener("arini-avisos-atualizados",conferir);
    window.addEventListener("pointerdown",iniciar);
    window.addEventListener("keydown",iniciar);
    return ()=>{window.removeEventListener("arini-avisos-atualizados",conferir);window.removeEventListener("pointerdown",iniciar);window.removeEventListener("keydown",iniciar);if(audio.current)void audio.current.close().catch(()=>undefined);audio.current=null;};
  },[som,desktop]);
  return null;
}
