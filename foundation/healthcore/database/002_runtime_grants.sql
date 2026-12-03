-- DBA must provision a dedicated LOGIN role hc_api with NOINHERIT, NOSUPERUSER, NOBYPASSRLS.
-- Do not put its password in this file. Do not grant the migration owner role.
BEGIN;
GRANT USAGE ON SCHEMA hc TO hc_api;
GRANT EXECUTE ON FUNCTION hc.authenticate_service(text) TO hc_api;
GRANT SELECT ON hc.organizations,hc.products,hc.modules,hc.product_licenses,hc.module_licenses,hc.service_grants TO hc_api;
GRANT INSERT ON hc.audit_events TO hc_api;
GRANT USAGE ON SEQUENCE hc.audit_events_id_seq TO hc_api;
COMMIT;
