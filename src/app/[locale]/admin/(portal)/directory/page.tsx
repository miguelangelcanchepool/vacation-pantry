import { pendingInSupabase } from "@/lib/admin/connection";
import { DirectoryView } from "@/components/admin/modules/people";

export default function Page() {
  return pendingInSupabase("directory") ?? <DirectoryView />;
}
