import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { isSetupComplete } from "@/lib/setup";
import { AccountSettingsClient } from "./account-settings-client";

export const dynamic = "force-dynamic";

export default async function AkunPengaturanPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  return (
    <AccountSettingsClient
      username={session.username}
      namaLengkap={session.namaLengkap}
    />
  );
}
