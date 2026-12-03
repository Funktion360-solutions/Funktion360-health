create schema health_laboratory;
create table health_laboratory.tests (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),code text not null check(code ~ '^SIM-LAB-[0-9]{3}$'),name text not null check(name like 'SIM-%'),specimen text not null,active boolean not null default true,
 unique(workspace_id,id),unique(workspace_id,code)
);
create table health_laboratory.requisitions (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,lab_organization_id uuid not null,lab_unit_id uuid not null,author_membership_id uuid not null,test_id uuid not null,
 requisition_number text not null unique check(requisition_number ~ '^SIM-REQ-[A-F0-9]{32}$'),
 status text not null default 'ordered' check(status in ('ordered','received','analyzed','validated','cancelled')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(workspace_id,id,patient_id,lab_organization_id,lab_unit_id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,lab_organization_id,lab_unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,author_membership_id) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,test_id) references health_laboratory.tests(workspace_id,id)
);
create table health_laboratory.specimens (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,requisition_id uuid not null,patient_id uuid not null,lab_organization_id uuid not null,lab_unit_id uuid not null,
 barcode text not null unique check(barcode ~ '^SIM-TUBE-[A-F0-9]{32}$'),received_at timestamptz not null default now(),received_by uuid not null,
 unique(workspace_id,requisition_id),unique(workspace_id,id,requisition_id,patient_id,lab_organization_id,lab_unit_id),
 foreign key(workspace_id,requisition_id,patient_id,lab_organization_id,lab_unit_id) references health_laboratory.requisitions(workspace_id,id,patient_id,lab_organization_id,lab_unit_id),
 foreign key(workspace_id,received_by) references health_identity.memberships(workspace_id,id)
);
create table health_laboratory.results (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,requisition_id uuid not null,specimen_id uuid not null,patient_id uuid not null,lab_organization_id uuid not null,lab_unit_id uuid not null,
 value numeric(8,2) not null check(value between 0 and 9999),source text not null check(source in ('manual','simulator')),
 analyzed_at timestamptz not null default now(),analyzed_by uuid not null,validated_at timestamptz,validated_by uuid,journal_note_id uuid unique,
 check((validated_at is null and validated_by is null and journal_note_id is null) or (validated_at is not null and validated_at>=analyzed_at and validated_by is not null and journal_note_id is not null)),
 unique(workspace_id,requisition_id),
 foreign key(workspace_id,specimen_id,requisition_id,patient_id,lab_organization_id,lab_unit_id) references health_laboratory.specimens(workspace_id,id,requisition_id,patient_id,lab_organization_id,lab_unit_id),
 foreign key(workspace_id,analyzed_by) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,validated_by) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,journal_note_id,patient_id,lab_organization_id,lab_unit_id) references health_clinical.journal_notes(workspace_id,id,patient_id,organization_id,unit_id)
);
create index laboratory_queue_idx on health_laboratory.requisitions(workspace_id,lab_unit_id,status,created_at);
create index laboratory_patient_idx on health_laboratory.requisitions(workspace_id,patient_id,created_at desc);
alter table health_audit.events drop constraint events_action_check;
alter table health_audit.events add constraint events_action_check check(action in ('patient.create','journal.create','appointment.create','appointment.arrive','appointment.start','appointment.complete','appointment.cancel','medication.create','medication.pause','medication.resume','medication.stop','prescription.issue','prescription.renew','prescription.cancel','prescription.dispense','hospital.admit','hospital.transfer','hospital.round','hospital.nursing','hospital.discharge','emergency.arrive','emergency.assess','emergency.start','emergency.observe','emergency.note','emergency.discharge','emergency.admit','lab.order','lab.receive','lab.analyze','lab.validate','lab.cancel'));
revoke all on schema health_laboratory from public;
revoke all on all tables in schema health_laboratory from public;
alter default privileges in schema health_laboratory revoke all on tables from public;
alter table health_laboratory.tests enable row level security;
alter table health_laboratory.requisitions enable row level security;
alter table health_laboratory.specimens enable row level security;
alter table health_laboratory.results enable row level security;
insert into health_laboratory.tests(workspace_id,code,name,specimen)
select 'f3600000-0000-4000-8000-000000000001'::uuid,code,name,specimen from (values
 ('SIM-LAB-001','SIM-Analyse Alfa','SIM-rør A'),('SIM-LAB-002','SIM-Analyse Beta','SIM-rør B'),('SIM-LAB-003','SIM-Analyse Gamma','SIM-rør A'),('SIM-LAB-004','SIM-Analyse Delta','SIM-rør C'),('SIM-LAB-005','SIM-Analyse Epsilon','SIM-rør B'),('SIM-LAB-006','SIM-Analyse Zeta','SIM-rør C')) v(code,name,specimen);
