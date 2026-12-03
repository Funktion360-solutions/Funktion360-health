create schema health_hospital;
create table health_hospital.beds (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 organization_id uuid not null,unit_id uuid not null,code text not null,room_label text not null,active boolean not null default true,
 unique(workspace_id,id),unique(workspace_id,id,organization_id,unit_id),unique(workspace_id,unit_id,code),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id)
);
create table health_hospital.admissions (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 patient_id uuid not null,organization_id uuid not null,author_membership_id uuid not null,
 admission_number text not null unique check(admission_number ~ '^SIM-IND-[A-F0-9]{32}$'),
 reason text not null check(reason in ('Planlagt simulation','Observation','Overflytning')),
 status text not null default 'admitted' check(status in ('admitted','discharged')),
 admitted_at timestamptz not null default now(),discharged_at timestamptz,
 check((status='admitted' and discharged_at is null) or (status='discharged' and discharged_at is not null and discharged_at>=admitted_at)),
 unique(workspace_id,id,patient_id,organization_id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,organization_id) references health_organization.organizations(workspace_id,id),
 foreign key(workspace_id,author_membership_id) references health_identity.memberships(workspace_id,id)
);
create unique index hospital_one_admission on health_hospital.admissions(workspace_id,patient_id) where status='admitted';
create table health_hospital.bed_assignments (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,admission_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,bed_id uuid not null,
 started_at timestamptz not null default now(),ended_at timestamptz,check(ended_at is null or ended_at>=started_at),
 foreign key(workspace_id,admission_id,patient_id,organization_id) references health_hospital.admissions(workspace_id,id,patient_id,organization_id),
 foreign key(workspace_id,bed_id,organization_id,unit_id) references health_hospital.beds(workspace_id,id,organization_id,unit_id)
);
create unique index hospital_bed_occupied on health_hospital.bed_assignments(workspace_id,bed_id) where ended_at is null;
create unique index hospital_one_bed on health_hospital.bed_assignments(workspace_id,admission_id) where ended_at is null;
create table health_hospital.documents (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,admission_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,
 journal_note_id uuid not null unique,kind text not null check(kind in ('round','nursing','discharge')),created_at timestamptz not null default now(),
 foreign key(workspace_id,admission_id,patient_id,organization_id) references health_hospital.admissions(workspace_id,id,patient_id,organization_id),
 foreign key(workspace_id,journal_note_id,patient_id,organization_id,unit_id) references health_clinical.journal_notes(workspace_id,id,patient_id,organization_id,unit_id)
);
create unique index hospital_one_epicrisis on health_hospital.documents(workspace_id,admission_id) where kind='discharge';
create index hospital_admissions_patient on health_hospital.admissions(workspace_id,patient_id,admitted_at desc);
alter table health_audit.events drop constraint events_action_check;
alter table health_audit.events add constraint events_action_check check(action in ('patient.create','journal.create','appointment.create','appointment.arrive','appointment.start','appointment.complete','appointment.cancel','medication.create','medication.pause','medication.resume','medication.stop','prescription.issue','prescription.renew','prescription.cancel','prescription.dispense','hospital.admit','hospital.transfer','hospital.round','hospital.nursing','hospital.discharge'));
revoke all on schema health_hospital from public;
revoke all on all tables in schema health_hospital from public;
alter default privileges in schema health_hospital revoke all on tables from public;
alter table health_hospital.beds enable row level security;
alter table health_hospital.admissions enable row level security;
alter table health_hospital.bed_assignments enable row level security;
alter table health_hospital.documents enable row level security;
insert into health_organization.units(workspace_id,organization_id,name,code)
select workspace_id,id,'Kirurgisk simulationsafdeling B','SIM-HOSP-B' from health_organization.organizations where kind='hospital' and workspace_id='f3600000-0000-4000-8000-000000000001'
on conflict(workspace_id,organization_id,code) do nothing;
insert into health_hospital.beds(workspace_id,organization_id,unit_id,code,room_label)
select u.workspace_id,u.organization_id,u.id,'SIM-SENG-'||lpad(n::text,2,'0'),'Stue '||((n+1)/2)::text
from health_organization.units u join health_organization.organizations o on o.workspace_id=u.workspace_id and o.id=u.organization_id cross join generate_series(1,6) n
where o.kind='hospital' and u.workspace_id='f3600000-0000-4000-8000-000000000001';
