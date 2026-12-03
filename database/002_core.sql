create schema health_clinical;
create schema health_audit;
alter table health_organization.units add constraint unit_org_identity unique(workspace_id,organization_id,id);
create table health_clinical.journal_notes (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references health_simulation.workspaces(id),
 patient_id uuid not null, organization_id uuid not null, unit_id uuid not null,
 author_membership_id uuid not null, body text not null check(length(btrim(body)) between 1 and 4000),
 created_at timestamptz not null default now(),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,author_membership_id) references health_identity.memberships(workspace_id,id)
);
create index journal_patient_idx on health_clinical.journal_notes(workspace_id,patient_id,created_at desc);
create table health_audit.events (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references health_simulation.workspaces(id),
 actor_membership_id uuid not null, action text not null check(action in ('patient.create','journal.create')),
 patient_id uuid not null, entity_id uuid not null, organization_id uuid not null, unit_id uuid not null,
 created_at timestamptz not null default now(),
 foreign key(workspace_id,actor_membership_id) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id)
);
create index audit_workspace_idx on health_audit.events(workspace_id,created_at desc);
revoke all on schema health_clinical,health_audit from public;
revoke all on all tables in schema health_clinical,health_audit from public;
alter default privileges in schema health_clinical revoke all on tables from public;
alter default privileges in schema health_audit revoke all on tables from public;
alter table health_clinical.journal_notes enable row level security;
alter table health_audit.events enable row level security;
