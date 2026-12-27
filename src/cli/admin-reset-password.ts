import { closeCliDb, resetAdminPassword } from "@/lib/admin-recovery";

function parseArgs(argv: string[]): { identifier: string; password: string } {
  let identifier = "";
  let password = "";
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--identifier" || arg === "--username" || arg === "--email" || arg === "-u") {
      identifier = argv[i + 1] ?? "";
      i += 1;
    } else if (arg === "--password" || arg === "-p") {
      password = argv[i + 1] ?? "";
      i += 1;
    } else if (arg && !arg.startsWith("-")) {
      positionals.push(arg);
    }
  }

  if (!identifier && positionals[0]) {
    identifier = positionals[0];
  }
  if (!password && positionals[1]) {
    password = positionals[1];
  }

  return { identifier, password };
}

async function main() {
  const { identifier, password } = parseArgs(process.argv.slice(2));

  if (!identifier || !password) {
    console.error(
      "Penggunaan: npm run admin:reset-password -- --identifier <username|email> --password <kata_sandi_baru>"
    );
    process.exitCode = 1;
    return;
  }

  try {
    const result = await resetAdminPassword(identifier, password);
    console.log(
      `Kata sandi Admin '${result.username}' (${result.email}) berhasil diperbarui dan dicatat di audit_log.`
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal mereset kata sandi Admin.";
    console.error(`Error: ${message}`);
    process.exitCode = 1;
  } finally {
    await closeCliDb();
  }
}

void main();
