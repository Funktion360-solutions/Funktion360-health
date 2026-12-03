create schema health_medication;
create table health_medication.products (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 product_code text not null check(product_code ~ '^SIM-MED-[0-9]{3}$'),name text not null check(name like 'SIM-%'),
 form_label text not null,active boolean not null default true,
 unique(workspace_id,id),unique(workspace_id,product_code)
);
create table health_medication.orders (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 patient_id uuid not null,product_id uuid not null,organization_id uuid not null,unit_id uuid not null,author_membership_id uuid not null,
 schedule_label text not null check(schedule_label in ('SIM-A','SIM-B','SIM-C')),
 status text not null default 'active' check(status in ('active','paused','stopped')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(workspace_id,id),unique(workspace_id,id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,product_id) references health_medication.products(workspace_id,id),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,author_membership_id) references health_identity.memberships(workspace_id,id)
);
create unique index medication_active_product_idx on health_medication.orders(workspace_id,patient_id,product_id) where status in ('active','paused');
create index medication_orders_patient_idx on health_medication.orders(workspace_id,patient_id,created_at desc);
create table health_medication.prescriptions (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 order_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,author_membership_id uuid not null,
 prescription_number text not null check(prescription_number ~ '^SIM-RX-[A-F0-9]{32}$'),
 replaces_id uuid, status text not null default 'open' check(status in ('open','replaced','cancelled','dispensed')),
 issued_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(workspace_id,id),unique(workspace_id,prescription_number),unique(workspace_id,id,order_id),unique(replaces_id),
 check(replaces_id is null or replaces_id<>id),
 foreign key(workspace_id,order_id,patient_id,organization_id,unit_id) references health_medication.orders(workspace_id,id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,author_membership_id) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,replaces_id,order_id) references health_medication.prescriptions(workspace_id,id,order_id)
);
create unique index prescription_one_open_idx on health_medication.prescriptions(workspace_id,order_id) where status='open';
create index prescription_patient_idx on health_medication.prescriptions(workspace_id,patient_id,issued_at desc);
alter table health_audit.events drop constraint events_action_check;
alter table health_audit.events add constraint events_action_check check(action in ('patient.create','journal.create','appointment.create','appointment.arrive','appointment.start','appointment.complete','appointment.cancel','medication.create','medication.pause','medication.resume','medication.stop','prescription.issue','prescription.renew','prescription.cancel'));
revoke all on schema health_medication from public;
revoke all on all tables in schema health_medication from public;
alter default privileges in schema health_medication revoke all on tables from public;
alter table health_medication.products enable row level security;
alter table health_medication.orders enable row level security;
alter table health_medication.prescriptions enable row level security;
insert into health_medication.products(workspace_id,product_code,name,form_label)
select 'f3600000-0000-4000-8000-000000000001'::uuid,code,name,form from (values
 ('SIM-MED-001','SIM-Præparat Alfa','SIM-tablet'),('SIM-MED-002','SIM-Præparat Beta','SIM-kapsel'),
 ('SIM-MED-003','SIM-Præparat Gamma','SIM-væske'),('SIM-MED-004','SIM-Præparat Delta','SIM-plaster'),
 ('SIM-MED-005','SIM-Præparat Epsilon','SIM-creme'),('SIM-MED-006','SIM-Præparat Zeta','SIM-enhed')
) v(code,name,form);
