create schema health_radiology;
create table health_radiology.modalities (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),organization_id uuid not null,unit_id uuid not null,
 code text not null check(code in ('SIM-CT','SIM-MR','SIM-XR','SIM-US')),active boolean not null default true,
 unique(workspace_id,id,organization_id,unit_id),unique(workspace_id,unit_id,code),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id)
);
create table health_radiology.referrals (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),patient_id uuid not null,
 organization_id uuid not null,unit_id uuid not null,rad_organization_id uuid not null,rad_unit_id uuid not null,modality_id uuid not null,author_membership_id uuid not null,
 accession text not null unique check(accession ~ '^SIM-RAD-[A-F0-9]{32}$'),
 indication text not null check(indication in ('SIM-undersøgelse A','SIM-undersøgelse B','SIM-kontrol')),
 status text not null default 'referred' check(status in ('referred','booked','acquired','reported','validated','cancelled')),
 booked_at timestamptz,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check((status='referred' and booked_at is null) or status='cancelled' or (status in ('booked','acquired','reported','validated') and booked_at is not null)),
 unique(workspace_id,id,patient_id,rad_organization_id,rad_unit_id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,rad_organization_id,rad_unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,modality_id,rad_organization_id,rad_unit_id) references health_radiology.modalities(workspace_id,id,organization_id,unit_id),
 foreign key(workspace_id,author_membership_id) references health_identity.memberships(workspace_id,id)
);
create unique index radiology_booking_slot on health_radiology.referrals(workspace_id,modality_id,booked_at) where status<>'cancelled' and booked_at is not null;
create unique index radiology_patient_slot on health_radiology.referrals(workspace_id,patient_id,booked_at) where status<>'cancelled' and booked_at is not null;
create table health_radiology.studies (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,referral_id uuid not null,patient_id uuid not null,rad_organization_id uuid not null,rad_unit_id uuid not null,
 study_uid text not null unique check(study_uid ~ '^2[.]25[.][0-9]+$'),phantom_seed int not null check(phantom_seed between 1 and 999999),frame_count int not null check(frame_count between 1 and 24),
 acquired_at timestamptz not null default now(),acquired_by uuid not null,
 unique(workspace_id,referral_id),unique(workspace_id,id,referral_id,patient_id,rad_organization_id,rad_unit_id),
 foreign key(workspace_id,referral_id,patient_id,rad_organization_id,rad_unit_id) references health_radiology.referrals(workspace_id,id,patient_id,rad_organization_id,rad_unit_id),
 foreign key(workspace_id,acquired_by) references health_identity.memberships(workspace_id,id)
);
create table health_radiology.reports (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,referral_id uuid not null,study_id uuid not null,patient_id uuid not null,rad_organization_id uuid not null,rad_unit_id uuid not null,
 body text not null check(length(btrim(body)) between 1 and 3900),created_at timestamptz not null default now(),author_membership_id uuid not null,
 validated_at timestamptz,validated_by uuid,journal_note_id uuid unique,
 check((validated_at is null and validated_by is null and journal_note_id is null) or (validated_at is not null and validated_at>=created_at and validated_by is not null and journal_note_id is not null)),
 unique(workspace_id,referral_id),
 foreign key(workspace_id,study_id,referral_id,patient_id,rad_organization_id,rad_unit_id) references health_radiology.studies(workspace_id,id,referral_id,patient_id,rad_organization_id,rad_unit_id),
 foreign key(workspace_id,author_membership_id) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,validated_by) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,journal_note_id,patient_id,rad_organization_id,rad_unit_id) references health_clinical.journal_notes(workspace_id,id,patient_id,organization_id,unit_id)
);
create index radiology_queue on health_radiology.referrals(workspace_id,status,booked_at);
alter table health_audit.events drop constraint events_action_check;
alter table health_audit.events add constraint events_action_check check(action in ('patient.create','journal.create','appointment.create','appointment.arrive','appointment.start','appointment.complete','appointment.cancel','medication.create','medication.pause','medication.resume','medication.stop','prescription.issue','prescription.renew','prescription.cancel','prescription.dispense','hospital.admit','hospital.transfer','hospital.round','hospital.nursing','hospital.discharge','emergency.arrive','emergency.assess','emergency.start','emergency.observe','emergency.note','emergency.discharge','emergency.admit','lab.order','lab.receive','lab.analyze','lab.validate','lab.cancel','rad.refer','rad.book','rad.acquire','rad.report','rad.validate','rad.cancel'));
revoke all on schema health_radiology from public;
revoke all on all tables in schema health_radiology from public;
alter default privileges in schema health_radiology revoke all on tables from public;
alter table health_radiology.modalities enable row level security;
alter table health_radiology.referrals enable row level security;
alter table health_radiology.studies enable row level security;
alter table health_radiology.reports enable row level security;
insert into health_radiology.modalities(workspace_id,organization_id,unit_id,code)
select u.workspace_id,u.organization_id,u.id,c from health_organization.units u join health_organization.organizations o on o.workspace_id=u.workspace_id and o.id=u.organization_id cross join (values('SIM-CT'),('SIM-MR'),('SIM-XR'),('SIM-US')) v(c)
where o.kind='radiology' and u.workspace_id='f3600000-0000-4000-8000-000000000001';
