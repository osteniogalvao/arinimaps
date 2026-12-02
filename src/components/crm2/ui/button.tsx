import * as React from "react";
import { cn } from "@/lib/crm2/utils";

// Botão do CRM da Arini Negócios (mesmas variantes), sem dependências extras.
const BASE = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";
const VARIANTES = {
  default: "bg-acao text-acao-foreground hover:brightness-110",
  gold: "btn-gold",
  outline: "border border-acao text-acao hover:bg-acao hover:text-acao-foreground",
  secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
  ghost: "hover:bg-muted hover:text-arini",
  link: "text-acao underline-offset-4 hover:underline",
  destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
} as const;
const TAMANHOS = { default: "h-10 px-4 py-2", sm: "h-9 rounded-md px-3", lg: "h-11 rounded-md px-8", icon: "h-10 w-10" } as const;

export function buttonVariants({ variant = "default", size = "default", className }: { variant?: keyof typeof VARIANTES | null; size?: keyof typeof TAMANHOS | null; className?: string } = {}) {
  return cn(BASE, VARIANTES[variant ?? "default"], TAMANHOS[size ?? "default"], className);
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTES | null;
  size?: keyof typeof TAMANHOS | null;
  /** como no shadcn: aplica o estilo no único filho (ex.: <Link>) */
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, children, ...props }, ref) => {
    const classes = buttonVariants({ variant, size, className });
    if (asChild && React.isValidElement(children)) {
      const filho = children as React.ReactElement<{ className?: string }>;
      return React.cloneElement(filho, { className: cn(classes, filho.props.className) });
    }
    return <button ref={ref} className={classes} {...props}>{children}</button>;
  },
);
Button.displayName = "Button";
