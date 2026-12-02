"use client";

import * as React from "react";
import { cn } from "@/lib/crm2/utils";

// Abas do CRM antigo (eram do Radix); mesma API: Tabs/TabsList/TabsTrigger/TabsContent.
const Ctx = React.createContext<{ valor: string; mudar: (v: string) => void }>({ valor: "", mudar: () => {} });

export function Tabs({ defaultValue, value, onValueChange, className, children }: { defaultValue?: string; value?: string; onValueChange?: (v: string) => void; className?: string; children: React.ReactNode }) {
  const [interno, setInterno] = React.useState(defaultValue ?? "");
  const valor = value ?? interno;
  const mudar = (v: string) => { setInterno(v); onValueChange?.(v); };
  return <Ctx.Provider value={{ valor, mudar }}><div className={className}>{children}</div></Ctx.Provider>;
}

export function TabsList({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div role="tablist" className={cn("inline-flex h-10 items-center justify-start gap-1 rounded-lg border bg-muted/40 p-1 text-muted-foreground", className)}>{children}</div>;
}

export function TabsTrigger({ value, className, children }: { value: string; className?: string; children: React.ReactNode }) {
  const { valor, mudar } = React.useContext(Ctx);
  const ativo = valor === value;
  return (
    <button type="button" role="tab" aria-selected={ativo} onClick={() => mudar(value)}
      className={cn("inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-all", ativo ? "bg-white text-arini shadow-sm" : "hover:text-arini", className)}>
      {children}
    </button>
  );
}

export function TabsContent({ value, className, children }: { value: string; className?: string; children: React.ReactNode }) {
  const { valor } = React.useContext(Ctx);
  if (valor !== value) return null;
  return <div role="tabpanel" className={cn("mt-4", className)}>{children}</div>;
}
