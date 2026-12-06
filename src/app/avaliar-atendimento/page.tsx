import Avaliacao from "./Avaliacao";
export const metadata={title:"Avaliar atendimento",robots:{index:false,follow:false},referrer:"no-referrer" as const};
export default function Pagina(){return <main className="mx-auto max-w-lg px-5 py-16"><h1 className="lp-display mb-6 text-3xl">Avaliar atendimento</h1><Avaliacao/></main>;}
