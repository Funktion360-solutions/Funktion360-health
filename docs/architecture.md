# Funktion360 Health — v0.3.0
Danish fictional healthcare simulation. No real patient records, CPR numbers, external medical registries, clinical recommendations or production clinical use.

## First implementation
Next.js App Router, TypeScript, classic Windows XP/7-inspired CSS. The prototype is a single deployable web application with module navigation. Patient search, selection, creation and journal notes work in browser memory only. Reload resets the demo.

## Planned boundaries
- Health Core: shared registry, journal, hospital, practice, laboratory, radiology and medication.
- Pharmacy: separate user application and access boundary.
- Homecare: separate user application and access boundary.
- Common simulation engine, integration events, audit trail and role-based permissions.

## PostgreSQL
Simply Enterprise, PostgreSQL 17 (version to verify). Keep credentials server-side. Confirm remote access, TLS verification, database privileges and connection limits before implementing a connection. Do not execute migrations until the target is confirmed. No Supabase dependency. The existing SQL foundation must be reviewed and imported separately; this commit does not include or install it.

## Local development
Run npm install, then npm run dev. Use npm run typecheck and npm run build to validate. Generate and commit a lockfile during verified installation.
