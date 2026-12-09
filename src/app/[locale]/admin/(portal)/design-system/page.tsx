import { notFound } from "next/navigation";
import { ComponentGuide } from "@/components/admin/shell/component-guide";
import { getAdminDataSource } from "@/lib/admin/data-source";

/** Guía de componentes: solo en la demostración, nunca en el portal real. */
export default function DesignSystemPage() {
  if (getAdminDataSource() === "supabase") notFound();
  return <ComponentGuide />;
}
