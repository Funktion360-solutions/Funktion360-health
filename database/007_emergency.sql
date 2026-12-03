create schema health_emergency;
create table health_emergency.rooms (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),organization_id uuid not null,unit_id uuid not null,code text not null,active boolean not null default true,
 unique(workspace_id,id,organization_id,unit_id),unique(workspace_id,unit_id,code),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id)
);
create table health_emergency.visits (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,author_membership_id uuid not null,
 visit_number text not null unique check(visit_number ~ '^SIM-AK-[A-F0-9]{32}$'),
 arrival_mode text not null check(arrival_mode in ('SIM-selvhenvendelse','SIM-ambulance','SIM-henvisning')),
 priority text check(priority in ('SIM-P1','SIM-P2','SIM-P3','SIM-P4')),
 status text not null default 'waiting' check(status in ('waiting','assessed','treatment','observation','discharged','admitted')),
 arrived_at timestamptz not null default now(),assessed_at timestamptz,started_at timestamptz,closed_at timestamptz,room_id uuid,admission_id uuid,
 check((status='waiting' and priority is null and assessed_at is null) or (status<>'waiting' and priority is not null and assessed_at is not null)),
 check((status in ('treatment','observation') and room_id is not null and started_at is not null) or (status not in ('treatment','observation') and room_id is null)),
 check((status in ('discharged','admitted') and closed_at is not null) or (status not in ('discharged','admitted') and closed_at is null)),
 check((status='admitted' and admission_id is not null) or (status<>'admitted' and admission_id is null)),
 unique(workspace_id,id,patient_id,organization_id,unit_id),unique(admission_id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,author_membership_id) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,room_id,organization_id,unit_id) references health_emergency.rooms(workspace_id,id,organization_id,unit_id),
 foreign key(workspace_id,admission_id,patient_id,organization_id) references health_hospital.admissions(workspace_id,id,patient_id,organization_id)
);
create unique index emergency_one_open_visit on health_emergency.visits(workspace_id,patient_id) where closed_at is null;
create unique index emergency_one_room on health_emergency.visits(workspace_id,room_id) where room_id is not null;
create index emergency_visit_queue on health_emergency.visits(workspace_id,status,arrived_at);
create table health_emergency.notes (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,visit_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,journal_note_id uuid not null unique,
 kind text not null check(kind in ('observation','discharged','admitted')),created_at timestamptz not null default now(),
 foreign key(workspace_id,visit_id,patient_id,organization_id,unit_id) references health_emergency.visits(workspace_id,id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,journal_note_id,patient_id,organization_id,unit_id) references health_clinical.journal_notes(workspace_id,id,patient_id,organization_id,unit_id)
);
alter table health_audit.events drop constraint events_action_check;
alter table health_audit.events add constraint events_action_check check(action in ('patient.create','journal.create','appointment.create','appointment.arrive','appointment.start','appointment.complete','appointment.cancel','medication.create','medication.pause','medication.resume','medication.stop','prescription.issue','prescription.renew','prescription.cancel','prescription.dispense','hospital.admit','hospital.transfer','hospital.round','hospital.nursing','hospital.discharge','emergency.arrive','emergency.assess','emergency.start','emergency.observe','emergency.note','emergency.discharge','emergency.admit'));
revoke all on schema health_emergency from public;
revoke all on all tables in schema health_emergency from public;
alter default privileges in schema health_emergency revoke all on tables from public;
alter table health_emergency.rooms enable row level security;
alter table health_emergency.visits enable row level security;
alter table health_emergency.notes enable row level security;
insert into health_organization.units(workspace_id,organization_id,name,code)
select workspace_id,id,'Akutmodtagelse SIM','SIM-ED' from health_organization.organizations where kind='hospital' and workspace_id='f3600000-0000-4000-8000-000000000001'
on conflict(workspace_id,organization_id,code) do nothing;
insert into health_emergency.rooms(workspace_id,organization_id,unit_id,code)
select workspace_id,organization_id,id,'SIM-RUM-'||lpad(n::text,2,'0') from health_organization.units cross join generate_series(1,4) n
where code='SIM-ED' and workspace_id='f3600000-0000-4000-8000-000000000001';
