import * as React from "react";
import { cn } from "@/lib/crm2/utils";

const VARIANTES = {
  default: "border-transparent bg-arini text-white",
  gold: "border-transparent bg-gold-gradient text-arini",
  outline: "text-arini border-arini/30",
  muted: "border-transparent bg-muted text-muted-foreground",
  success: "border-transparent bg-emerald-100 text-emerald-900",
  warning: "border-transparent bg-amber-100 text-amber-900",
  danger: "border-transparent bg-red-100 text-red-900",
} as const;

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: keyof typeof VARIANTES | null;
}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors", VARIANTES[variant ?? "default"], className)} {...props} />;
}
