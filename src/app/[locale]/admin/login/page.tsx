import { RealLoginPanel } from "@/components/admin/auth/real-login-panel";
import { LoginPanel } from "@/components/admin/shell/login-panel";
import { getAdminDataSource } from "@/lib/admin/data-source";

/** Acceso al portal: Supabase Auth en modo real; selección de rol en modo demo. */
export default function AdminLoginPage() {
  return getAdminDataSource() === "supabase" ? <RealLoginPanel /> : <LoginPanel />;
}
