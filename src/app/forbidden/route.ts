import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const FORBIDDEN_HTML = `<!DOCTYPE html>
<html lang="id" class="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>403 — Akses Ditolak</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #121212; color: #ffffff; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; min-height: 100vh; }
    main { margin: 0 auto; display: flex; min-height: 100vh; max-width: 32rem; flex-direction: column; align-items: center; justify-content: center; padding: 3rem 1rem; text-align: center; }
    .card { width: 100%; border-radius: 1rem; border: 1px solid rgba(255, 69, 58, 0.3); background: #1e1e1e; padding: 2rem; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.4); }
    .icon { margin: 0 auto; display: flex; height: 3rem; width: 3rem; align-items: center; justify-content: center; border-radius: 0.75rem; background: #3a1c1c; color: #ff453a; font-weight: 700; font-size: 1.25rem; }
    .code { margin-top: 1rem; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.05em; color: #ff453a; }
    h1 { margin-top: 0.25rem; font-size: 1.25rem; font-weight: 600; color: #ffffff; }
    p.msg { margin-top: 0.5rem; font-size: 0.875rem; color: #98989d; }
    a.btn { margin-top: 1.5rem; display: inline-flex; min-height: 44px; align-items: center; justify-content: center; border-radius: 0.5rem; background: #00e5ff; padding: 0.625rem 1.25rem; font-size: 0.875rem; font-weight: 600; color: #121212; text-decoration: none; }
    a.btn:hover { background: #33ecff; }
  </style>
</head>
<body>
  <main data-testid="forbidden-page">
    <div class="card">
      <div class="icon" aria-hidden="true">!</div>
      <p class="code">HTTP 403</p>
      <h1>Akses Ditolak</h1>
      <p class="msg">Anda tidak memiliki hak akses untuk membuka halaman ini.</p>
      <a href="/" class="btn">Kembali ke Beranda</a>
    </div>
  </main>
</body>
</html>`;

export async function GET() {
  return new NextResponse(FORBIDDEN_HTML, {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
