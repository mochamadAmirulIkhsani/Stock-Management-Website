import { renderLogAktivitasStreamPage } from "../_lib/render-stream-page";

export const dynamic = "force-dynamic";

export default async function LogAktivitasDokumenPage() {
  return renderLogAktivitasStreamPage("dokumen");
}
