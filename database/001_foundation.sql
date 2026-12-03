-- First migration, extracted from the v0.2.1 Simply schema.
create schema health_identity;
create schema health_simulation;
create schema health_organization;
create schema health_registry;
create table health_identity.accounts (
 id uuid primary key default gen_random_uuid(), provider text not null, provider_subject text not null, active boolean not null default true, created_at timestamptz not null default now(), unique(provider,provider_subject)
);
create table health_simulation.workspaces (
 id uuid primary key default gen_random_uuid(), name text not null, created_by uuid references health_identity.accounts(id), simulation_time timestamptz not null default now(), paused boolean not null default true, created_at timestamptz not null default now()
);
create table health_identity.memberships (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references health_simulation.workspaces(id), user_id uuid not null references health_identity.accounts(id), role text not null check(role in ('owner','administrator','operator','viewer')), active boolean not null default true, created_at timestamptz not null default now(), unique(workspace_id,id), unique(workspace_id,user_id)
);
create table health_organization.organizations (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references health_simulation.workspaces(id), name text not null, kind text not null check(kind in ('hospital','practice','pharmacy','municipality','laboratory','radiology')), sim_sor_id text not null, created_at timestamptz not null default now(), unique(workspace_id,id), unique(workspace_id,sim_sor_id)
);
create table health_organization.units (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references health_simulation.workspaces(id), name text not null, code text not null, organization_id uuid not null, created_at timestamptz not null default now(), unique(workspace_id,id), unique(workspace_id,organization_id,code), foreign key(workspace_id,organization_id) references health_organization.organizations(workspace_id,id)
);
create table health_identity.staff (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references health_simulation.workspaces(id), display_name text not null, user_id uuid references health_identity.accounts(id), profession text not null, sim_authorization_id text, active boolean not null default true, organization_id uuid not null, unit_id uuid, created_at timestamptz not null default now(), unique(workspace_id,id), foreign key(workspace_id,organization_id) references health_organization.organizations(workspace_id,id), foreign key(workspace_id,unit_id) references health_organization.units(workspace_id,id)
);
create table health_identity.staff_roles (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references health_simulation.workspaces(id), role_code text not null check(role_code in ('doctor','nurse','secretary','lab_technician','radiographer','radiologist','pharmacist','pharmacy_technician','care_worker','care_planner','admin')), staff_id uuid not null, created_at timestamptz not null default now(), unique(workspace_id,id), unique(workspace_id,staff_id,role_code), foreign key(workspace_id,staff_id) references health_identity.staff(workspace_id,id)
);
create table health_registry.patients (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references health_simulation.workspaces(id), patient_number text not null check(patient_number ~ '^SIM-[0-9]{6,12}$'), given_name text not null, family_name text not null, birth_date date not null, sex text check(sex in ('female','male','other','unknown')), synthetic boolean not null default true check(synthetic), address_label text, active boolean not null default true, created_at timestamptz not null default now(), unique(workspace_id,id), unique(workspace_id,patient_number)
);
create table health_registry.contacts (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references health_simulation.workspaces(id), display_name text not null, relationship text not null, contact_label text, primary_contact boolean not null default false, patient_id uuid not null, created_at timestamptz not null default now(), unique(workspace_id,id), foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id)
);
create table health_registry.care_relationships (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references health_simulation.workspaces(id), purpose text not null, valid_from timestamptz not null default now(), valid_until timestamptz, revoked boolean not null default false, patient_id uuid not null, organization_id uuid not null, created_at timestamptz not null default now(), unique(workspace_id,id), check(valid_until is null or valid_until > valid_from), foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id), foreign key(workspace_id,organization_id) references health_organization.organizations(workspace_id,id)
);
create table health_registry.consents (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references health_simulation.workspaces(id), scope text not null, granted boolean not null, recorded_at timestamptz not null default now(), patient_id uuid not null, recorded_by uuid not null, created_at timestamptz not null default now(), unique(workspace_id,id), foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id), foreign key(workspace_id,recorded_by) references health_identity.staff(workspace_id,id)
);
create index on health_identity.memberships(workspace_id,user_id);
create index on health_organization.units(workspace_id,organization_id);
create index on health_identity.staff(workspace_id,user_id);
create index on health_identity.staff(workspace_id,organization_id);
create index on health_identity.staff(workspace_id,unit_id);
create index on health_identity.staff_roles(workspace_id,staff_id);
create index on health_registry.contacts(workspace_id,patient_id);
create index on health_registry.care_relationships(workspace_id,patient_id);
create index on health_registry.care_relationships(workspace_id,organization_id);
create index on health_registry.consents(workspace_id,patient_id);
revoke all on schema health_identity from public;
revoke all on all tables in schema health_identity from public;
alter default privileges in schema health_identity revoke all on tables from public;
revoke all on schema health_simulation from public;
revoke all on all tables in schema health_simulation from public;
alter default privileges in schema health_simulation revoke all on tables from public;
revoke all on schema health_organization from public;
revoke all on all tables in schema health_organization from public;
alter default privileges in schema health_organization revoke all on tables from public;
revoke all on schema health_registry from public;
revoke all on all tables in schema health_registry from public;
alter default privileges in schema health_registry revoke all on tables from public;
alter table health_identity.accounts enable row level security;
alter table health_simulation.workspaces enable row level security;
alter table health_identity.memberships enable row level security;
alter table health_organization.organizations enable row level security;
alter table health_organization.units enable row level security;
alter table health_identity.staff enable row level security;
alter table health_identity.staff_roles enable row level security;
alter table health_registry.patients enable row level security;
alter table health_registry.contacts enable row level security;
alter table health_registry.care_relationships enable row level security;
alter table health_registry.consents enable row level security;
