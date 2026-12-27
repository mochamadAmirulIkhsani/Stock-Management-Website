# Turnkey Monolith Stack for Single-Tenant Handover

Each **Client Instance** is packaged as a self-contained Docker Compose stack using Next.js App Router (TypeScript) as a full-stack monolith, PostgreSQL with Drizzle ORM/Kit for ACID stock transactions and lightweight container builds, and Caddy as the default reverse proxy for automatic Let's Encrypt HTTPS.

## Considered Options

- **Laravel + PHP-FPM/Nginx**: Mature ecosystem, but requires more container orchestration in the **Handover Package** than a single Node.js application image.
- **SQLite (embedded)**: Eliminates the separate database container, but limits concurrent write safety for stock mutations and complicates standard external DB backup/inspection tooling.
- **Prisma ORM**: Popular schema workflow, but adds a heavier query engine binary to Docker images and gives less direct SQL control for row-level locking (`FOR UPDATE`) compared to Drizzle.
- **Separate Backend API + SPA**: Cleaner service split, but doubles build pipelines, deployment configuration, and operational surface per buyer VPS.
