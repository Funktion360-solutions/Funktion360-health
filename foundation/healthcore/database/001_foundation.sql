-- HealthCore v2 foundation. Apply only to a NEW dedicated database after review.
-- No legacy data migration. Roles are provisioned separately by the DBA.
BEGIN;
CREATE SCHEMA hc;
REVOKE ALL ON SCHEMA hc FROM PUBLIC;
CREATE TABLE hc.worlds (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE CHECK(code ~ '^SIM-[A-Z0-9-]+$'),
 name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hc.organizations (
 world_id uuid NOT NULL REFERENCES hc.worlds(id), id uuid NOT NULL DEFAULT gen_random_uuid(), parent_id uuid,
 code text NOT NULL CHECK(code ~ '^SIM-[A-Z0-9-]+$'), name text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('region','municipality','hospital','practice','pharmacy','laboratory','radiology','supplier','insurer','site','center','department','ward','team')),
 city text, synthetic_address text, active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(world_id,id), UNIQUE(world_id,code),
 FOREIGN KEY(world_id,parent_id) REFERENCES hc.organizations(world_id,id),
 CHECK(parent_id IS DISTINCT FROM id)
);
CREATE TABLE hc.cost_centers (
 world_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), organization_id uuid NOT NULL,
 code text NOT NULL, name text NOT NULL, active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(world_id,id), UNIQUE(world_id,code),
 FOREIGN KEY(world_id,organization_id) REFERENCES hc.organizations(world_id,id)
);
CREATE TABLE hc.products (code text PRIMARY KEY CHECK(code ~ '^[a-z][a-z0-9-]{1,39}$'), name text NOT NULL, active boolean NOT NULL DEFAULT true);
CREATE TABLE hc.modules (
 product_code text NOT NULL REFERENCES hc.products(code), code text NOT NULL CHECK(code ~ '^[a-z][a-z0-9-]{1,39}$'), name text NOT NULL, active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(product_code,code)
);
CREATE TABLE hc.product_licenses (
 world_id uuid NOT NULL, organization_id uuid NOT NULL, product_code text NOT NULL REFERENCES hc.products(code),
 starts_at timestamptz NOT NULL, ends_at timestamptz, revoked_at timestamptz,
 PRIMARY KEY(world_id,organization_id,product_code),
 FOREIGN KEY(world_id,organization_id) REFERENCES hc.organizations(world_id,id),
 CHECK(ends_at IS NULL OR ends_at>starts_at)
);
CREATE TABLE hc.module_licenses (
 world_id uuid NOT NULL, organization_id uuid NOT NULL, product_code text NOT NULL,module_code text NOT NULL,
 starts_at timestamptz NOT NULL, ends_at timestamptz, revoked_at timestamptz,
 PRIMARY KEY(world_id,organization_id,product_code,module_code),
 FOREIGN KEY(world_id,organization_id,product_code) REFERENCES hc.product_licenses(world_id,organization_id,product_code),
 FOREIGN KEY(product_code,module_code) REFERENCES hc.modules(product_code,code),
 CHECK(ends_at IS NULL OR ends_at>starts_at)
);
CREATE TABLE hc.identities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), issuer text NOT NULL, subject text NOT NULL,
 active boolean NOT NULL DEFAULT true, UNIQUE(issuer,subject)
);
CREATE TABLE hc.memberships (
 world_id uuid NOT NULL, organization_id uuid NOT NULL, identity_id uuid NOT NULL REFERENCES hc.identities(id),
 active boolean NOT NULL DEFAULT true, PRIMARY KEY(world_id,organization_id,identity_id),
 FOREIGN KEY(world_id,organization_id) REFERENCES hc.organizations(world_id,id)
);
CREATE TABLE hc.role_grants (
 world_id uuid NOT NULL, organization_id uuid NOT NULL, identity_id uuid NOT NULL,role_code text NOT NULL,
 PRIMARY KEY(world_id,organization_id,identity_id,role_code),
 FOREIGN KEY(world_id,organization_id,identity_id) REFERENCES hc.memberships(world_id,organization_id,identity_id)
);
CREATE TABLE hc.role_permissions (
 role_code text NOT NULL,permission text NOT NULL,PRIMARY KEY(role_code,permission)
);
-- Non-human clients are separate from SSO users. One product per client.
CREATE TABLE hc.service_clients (
 world_id uuid NOT NULL REFERENCES hc.worlds(id), id uuid NOT NULL DEFAULT gen_random_uuid(),
 product_code text NOT NULL REFERENCES hc.products(code), name text NOT NULL, active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(world_id,id)
);
CREATE TABLE hc.service_credentials (
 world_id uuid NOT NULL, client_id uuid NOT NULL, token_hash text PRIMARY KEY CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(world_id,client_id) REFERENCES hc.service_clients(world_id,id),CHECK(expires_at>created_at)
);
CREATE TABLE hc.service_grants (
 world_id uuid NOT NULL,client_id uuid NOT NULL,organization_id uuid NOT NULL,
 permission text NOT NULL CHECK(permission IN ('organization.read','entitlement.read')),
 PRIMARY KEY(world_id,client_id,organization_id,permission),
 FOREIGN KEY(world_id,client_id) REFERENCES hc.service_clients(world_id,id),
 FOREIGN KEY(world_id,organization_id) REFERENCES hc.organizations(world_id,id)
);
CREATE TABLE hc.audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,world_id uuid NOT NULL REFERENCES hc.worlds(id),
 client_id uuid NOT NULL,organization_id uuid,action text NOT NULL,decision text NOT NULL CHECK(decision IN ('allow','deny')),
 request_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(world_id,client_id) REFERENCES hc.service_clients(world_id,id),
 FOREIGN KEY(world_id,organization_id) REFERENCES hc.organizations(world_id,id)
);
CREATE INDEX hc_audit_world_time ON hc.audit_events(world_id,created_at DESC);
-- All access is denied to PUBLIC. RLS with explicit transaction context applies to the API's
-- narrowly privileged non-owner database role; migration owner never used by runtime.
ALTER TABLE hc.worlds ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.cost_centers ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.product_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.module_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.role_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.service_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.service_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.service_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc.audit_events ENABLE ROW LEVEL SECURITY;
-- The runtime API connects using a dedicated role, not the migration owner.
-- This bootstrap lookup is the only SECURITY DEFINER function; bounded to one valid hashed token.
CREATE FUNCTION hc.authenticate_service(p_hash text)
 RETURNS TABLE(world_id uuid,client_id uuid,product_code text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT c.world_id,c.id,c.product_code FROM hc.service_credentials k
 JOIN hc.service_clients c ON c.world_id=k.world_id AND c.id=k.client_id
 JOIN hc.products p ON p.code=c.product_code
 WHERE k.token_hash=p_hash AND k.revoked_at IS NULL AND k.expires_at>now() AND c.active AND p.active
 $$;
REVOKE ALL ON FUNCTION hc.authenticate_service(text) FROM PUBLIC;
-- Explicit RLS contexts are set by the authenticated server transaction, not clients.
CREATE POLICY world_scope ON hc.organizations USING (world_id::text=current_setting('hc.world',true)) WITH CHECK (world_id::text=current_setting('hc.world',true));
CREATE POLICY world_scope ON hc.product_licenses USING (world_id::text=current_setting('hc.world',true)) WITH CHECK (world_id::text=current_setting('hc.world',true));
CREATE POLICY world_scope ON hc.module_licenses USING (world_id::text=current_setting('hc.world',true)) WITH CHECK (world_id::text=current_setting('hc.world',true));
CREATE POLICY world_scope ON hc.service_grants USING (world_id::text=current_setting('hc.world',true)) WITH CHECK (world_id::text=current_setting('hc.world',true));
CREATE POLICY world_scope ON hc.audit_events USING (world_id::text=current_setting('hc.world',true)) WITH CHECK (world_id::text=current_setting('hc.world',true));
CREATE POLICY product_catalog ON hc.products FOR SELECT USING (true);
CREATE POLICY module_catalog ON hc.modules FOR SELECT USING (true);
REVOKE ALL ON ALL TABLES IN SCHEMA hc FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA hc FROM PUBLIC;
COMMIT;
