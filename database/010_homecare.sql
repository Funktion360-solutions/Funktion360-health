create schema health_homecare;
alter table health_identity.staff add constraint homecare_staff_unit_key unique(workspace_id,id,organization_id,unit_id);
alter table health_medication.orders add constraint homecare_order_patient_key unique(workspace_id,id,patient_id);
alter table health_hospital.admissions add constraint homecare_admission_patient_key unique(workspace_id,id,patient_id);
create table health_homecare.cases (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,created_by uuid not null,created_at timestamptz not null default now(),
 unique(workspace_id,patient_id,organization_id),unique(workspace_id,id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,created_by) references health_identity.memberships(workspace_id,id)
);
create table health_homecare.services (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,case_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,
 service_code text not null check(service_code in ('SIM-personlig pleje','SIM-praktisk hjælp','SIM-sygepleje','SIM-medicingennemgang')),
 minutes int not null check(minutes in (15,30,45,60)),active boolean not null default true,created_at timestamptz not null default now(),
 unique(workspace_id,id,case_id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,case_id,patient_id,organization_id,unit_id) references health_homecare.cases(workspace_id,id,patient_id,organization_id,unit_id)
);
create unique index homecare_service_active on health_homecare.services(workspace_id,case_id,service_code) where active;
create table health_homecare.routines (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,case_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,
 period text not null check(period in ('Morgen','Middag','Aften','Nat')),body text not null check(length(btrim(body)) between 1 and 2000),updated_at timestamptz not null default now(),
 unique(workspace_id,case_id,period),
 foreign key(workspace_id,case_id,patient_id,organization_id,unit_id) references health_homecare.cases(workspace_id,id,patient_id,organization_id,unit_id)
);
create table health_homecare.visits (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,case_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,service_id uuid not null,staff_id uuid not null,
 starts_at timestamptz not null,ends_at timestamptz not null,status text not null default 'planned' check(status in ('planned','started','completed','cancelled')),
 started_at timestamptz,closed_at timestamptz,journal_note_id uuid unique,
 check(ends_at>starts_at and ends_at<=starts_at+interval '60 minutes'),
 check((status='planned' and started_at is null and closed_at is null and journal_note_id is null) or (status='started' and started_at is not null and closed_at is null and journal_note_id is null) or (status='completed' and started_at is not null and closed_at is not null and closed_at>=started_at and journal_note_id is not null) or (status='cancelled' and started_at is null and closed_at is not null and journal_note_id is null)),
 unique(workspace_id,id,case_id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,service_id,case_id,patient_id,organization_id,unit_id) references health_homecare.services(workspace_id,id,case_id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,staff_id,organization_id,unit_id) references health_identity.staff(workspace_id,id,organization_id,unit_id),
 foreign key(workspace_id,journal_note_id,patient_id,organization_id,unit_id) references health_clinical.journal_notes(workspace_id,id,patient_id,organization_id,unit_id)
);
create index homecare_visit_calendar on health_homecare.visits(workspace_id,staff_id,starts_at);
create table health_homecare.administrations (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,visit_id uuid not null,case_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,order_id uuid not null,
 outcome text not null check(outcome in ('SIM-registreret','SIM-ikke udført')),actor_membership_id uuid not null,created_at timestamptz not null default now(),
 unique(workspace_id,visit_id,order_id),
 foreign key(workspace_id,visit_id,case_id,patient_id,organization_id,unit_id) references health_homecare.visits(workspace_id,id,case_id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,order_id,patient_id) references health_medication.orders(workspace_id,id,patient_id),
 foreign key(workspace_id,actor_membership_id) references health_identity.memberships(workspace_id,id)
);
create table health_homecare.handovers (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,case_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,admission_id uuid not null,
 received_by uuid not null,received_at timestamptz not null default now(),unique(workspace_id,admission_id),
 foreign key(workspace_id,case_id,patient_id,organization_id,unit_id) references health_homecare.cases(workspace_id,id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,admission_id,patient_id) references health_hospital.admissions(workspace_id,id,patient_id),
 foreign key(workspace_id,received_by) references health_identity.memberships(workspace_id,id)
);
alter table health_audit.events drop constraint events_action_check;
alter table health_audit.events add constraint events_action_check check(action in ('patient.create','journal.create','appointment.create','appointment.arrive','appointment.start','appointment.complete','appointment.cancel','medication.create','medication.pause','medication.resume','medication.stop','prescription.issue','prescription.renew','prescription.cancel','prescription.dispense','hospital.admit','hospital.transfer','hospital.round','hospital.nursing','hospital.discharge','emergency.arrive','emergency.assess','emergency.start','emergency.observe','emergency.note','emergency.discharge','emergency.admit','lab.order','lab.receive','lab.analyze','lab.validate','lab.cancel','rad.refer','rad.book','rad.acquire','rad.report','rad.validate','rad.cancel','care.open','care.service','care.service_stop','care.routine','care.plan','care.start','care.complete','care.cancel','care.medication','care.handover','care.note'));
revoke all on schema health_homecare from public;
revoke all on all tables in schema health_homecare from public;
alter default privileges in schema health_homecare revoke all on tables from public;
alter table health_homecare.cases enable row level security;
alter table health_homecare.services enable row level security;
alter table health_homecare.routines enable row level security;
alter table health_homecare.visits enable row level security;
alter table health_homecare.administrations enable row level security;
alter table health_homecare.handovers enable row level security;
insert into health_identity.staff(workspace_id,organization_id,unit_id,display_name,profession,sim_authorization_id)
select u.workspace_id,u.organization_id,u.id,'Simulationsmedarbejder Omsorg B','care_worker','SIM-AUTH-CARE-B' from health_organization.units u join health_organization.organizations o on o.workspace_id=u.workspace_id and o.id=u.organization_id where o.kind='municipality' and u.workspace_id='f3600000-0000-4000-8000-000000000001';
insert into health_identity.staff_roles(workspace_id,staff_id,role_code)
select workspace_id,id,'care_worker' from health_identity.staff where sim_authorization_id='SIM-AUTH-CARE-B' and workspace_id='f3600000-0000-4000-8000-000000000001';
