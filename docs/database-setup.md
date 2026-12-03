# Simply PostgreSQL setup
Configure DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD as server-side environment variables in the Vercel production project. Never put passwords in Git, chat or NEXT_PUBLIC variables. Optional DB_CA_CERT contains the trusted CA PEM only if Simply supplies it. Do not disable certificate verification.

npm run db:check runs a read-only SELECT 1 and reports the server version with verified TLS. No credentials or raw exception messages are logged. The build runs this check first; incomplete configuration skips the test and leaves the existing local demo usable. A configured connection that fails prevents the new build from completing.

Build connectivity is not evidence of runtime connectivity. No public database endpoint, data migration, login or persistent patient storage is implemented in this version. All patient data must remain synthetic. Review schema privileges, tenant isolation, connection limits and runtime networking before enabling application queries. Use a separate least-privilege application account if the host supports it.
