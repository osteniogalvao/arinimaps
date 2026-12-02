"use client";

/** Select de filtro que já aplica ao escolher (sem precisar clicar em "Filtrar"). Carlos, 02/12/2026. */
export default function SelectFiltro(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} onChange={(e) => { props.onChange?.(e); e.currentTarget.form?.requestSubmit(); }} />;
}
