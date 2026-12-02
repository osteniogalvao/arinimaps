import CascaAtendimento from "@/components/atendimento/CascaAtendimento";

export default function LayoutAtendimento({ children }: LayoutProps<"/admin/atendimento">) {
  return <CascaAtendimento>{children}</CascaAtendimento>;
}
