# HealthCore generation 2 – foundation
Status: staged implementation, not deployed as a service. Legacy production and schema untouched.
## Product boundary
HealthCore owns world/identity/organization/entitlement contracts; Medica EPJ is the first clinical product. Product repositories and deployments are independent; clinical domain APIs follow later. Existing Fonction360 ID README documents a server-side OIDC client with PKCE/state/nonce/signed token validation, a local pilot and unverified hosted deployment. Do not duplicate identity provider or accept unsigned claims. Human sessions, role authorization and patient relationships are not implemented here. Service credentials are for server-to-server reads only and do not authorize a clinical action.
## Isolation
New database, dedicated non-owner hc_api role, no legacy owner credentials. SQL migration is a proposal, not applied. Scope derived from hashed opaque service credential, never a request world ID; no hierarchy inheritance. Organization parent FK prevents cross-world parent and self-parent; deeper cycle prevention and hierarchy management are future work. RLS scopes world context; app checks explicit organization grants and product. RLS is defense-in-depth, not a complete per-human policy. Only bootstrap authentication function can read credential hashes. Service token provisioning/revocation CLI and integration tests against a real test PostgreSQL are required before runtime deployment. No real person data. No production service token created.
## Deployment
Runtime Node 22+, pg; backend binds localhost behind HTTPS reverse proxy. SDK is private server-only ESM with TypeScript declarations. No registry publish. Vercel preview of legacy app may run unit tests, not expose new API. Separate repo creation unavailable via connected GitHub actions: this branch stages two independent package roots for later transfer.
## Next increments
1. Create private healthcore and healthcore-sdk repositories; move staged roots without merging prototype.
2. New database and restricted roles; schema integration tests incl. cross-world constraints and RLS.
3. Secure credential management, developer console, SSO integration verification, human role and patient authorization.
4. Population/hierarchy/licensing admin and 10,000 synthetic citizens.
5. healthcore-ui with Windows 7/Office 2010 Ribbon, responsive PWA and product themes, then Medica EPJ.
No medical recommendations, real CPR, real payment or clinical data.
