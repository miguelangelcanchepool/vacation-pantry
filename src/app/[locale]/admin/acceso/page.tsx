import { notFound } from "next/navigation";
import { AccessLinkPanel } from "@/components/admin/auth/access-link-panel";
import { getAdminDataSource } from "@/lib/admin/data-source";

/**
 * Enlace de acceso de un empleado (invitación o restablecimiento). Pública:
 * el token va en el fragmento (#) y lo valida el servidor. Solo modo Supabase.
 */
export default function AdminAccessLinkPage() {
  if (getAdminDataSource() !== "supabase") notFound();
  return <AccessLinkPanel />;
}
