create schema health_practice;
create table health_practice.appointments (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,created_by uuid not null,
 starts_at timestamptz not null,ends_at timestamptz not null,
 reason text not null check(reason in ('Kontrol','Opfølgning','Ny konsultation','Forebyggelse')),
 status text not null default 'booked' check(status in ('booked','arrived','in_progress','completed','cancelled')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check(ends_at>starts_at and ends_at<=starts_at+interval '60 minutes'),
 unique(workspace_id,id),unique(workspace_id,id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,created_by) references health_identity.memberships(workspace_id,id)
);
create index appointments_calendar_idx on health_practice.appointments(workspace_id,unit_id,starts_at);
create index appointments_patient_idx on health_practice.appointments(workspace_id,patient_id,starts_at);
create table health_practice.consultations (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 appointment_id uuid not null,patient_id uuid not null,organization_id uuid not null,unit_id uuid not null,
 author_membership_id uuid not null,started_at timestamptz not null default now(),completed_at timestamptz,
 journal_note_id uuid references health_clinical.journal_notes(id),
 unique(workspace_id,appointment_id),unique(journal_note_id),
 check((completed_at is null and journal_note_id is null) or (completed_at is not null and completed_at>=started_at and journal_note_id is not null)),
 foreign key(workspace_id,appointment_id,patient_id,organization_id,unit_id) references health_practice.appointments(workspace_id,id,patient_id,organization_id,unit_id),
 foreign key(workspace_id,author_membership_id) references health_identity.memberships(workspace_id,id)
);
-- Composite note linkage prevents cross-patient/unit associations.
alter table health_clinical.journal_notes add constraint journal_note_scope_key unique(workspace_id,id,patient_id,organization_id,unit_id);
alter table health_practice.consultations add constraint consultation_note_scope_fk foreign key(workspace_id,journal_note_id,patient_id,organization_id,unit_id) references health_clinical.journal_notes(workspace_id,id,patient_id,organization_id,unit_id);
alter table health_audit.events drop constraint events_action_check;
alter table health_audit.events add constraint events_action_check check(action in ('patient.create','journal.create','appointment.create','appointment.arrive','appointment.start','appointment.complete','appointment.cancel'));
revoke all on schema health_practice from public;
revoke all on all tables in schema health_practice from public;
alter default privileges in schema health_practice revoke all on tables from public;
alter table health_practice.appointments enable row level security;
alter table health_practice.consultations enable row level security;
