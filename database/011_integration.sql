create schema health_integration;
create table health_integration.gateways (
 workspace_id uuid not null references health_simulation.workspaces(id),
 code text not null check(code in ('SIM-MEDCOM','SIM-SOR','SIM-FMK','SIM-CTR','SIM-DICOM')),
 label text not null,enabled boolean not null default true,
 updated_at timestamptz not null default now(),primary key(workspace_id,code)
);
alter table health_audit.events add constraint integration_audit_workspace_key unique(workspace_id,id);
create table health_integration.messages (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 gateway_code text not null,kind text not null check(kind in ('test','lab.result','rad.report','hospital.discharge')),
 source_event_id uuid,patient_id uuid,source_entity_id uuid,
 sender_organization_id uuid not null,sender_unit_id uuid not null,recipient_organization_id uuid not null,recipient_unit_id uuid not null,
 message_number text not null unique check(message_number ~ '^SIM-MSG-[A-F0-9]{32}$'),
 status text not null default 'queued' check(status in ('queued','failed','delivered','acknowledged')),
 attempts int not null default 0 check(attempts between 0 and 5),last_error text,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check((kind='test' and patient_id is null and source_entity_id is null and source_event_id is null) or (kind<>'test' and patient_id is not null and source_entity_id is not null and gateway_code='SIM-MEDCOM')),
 check(sender_unit_id<>recipient_unit_id),
 check((status='failed' and last_error is not null) or (status<>'failed' and last_error is null)),
 unique(workspace_id,id),unique(workspace_id,source_event_id),unique(workspace_id,kind,source_entity_id,recipient_unit_id),
 foreign key(workspace_id,gateway_code) references health_integration.gateways(workspace_id,code),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,source_event_id) references health_audit.events(workspace_id,id),
 foreign key(workspace_id,sender_organization_id,sender_unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,recipient_organization_id,recipient_unit_id) references health_organization.units(workspace_id,organization_id,id)
);
create index integration_queue on health_integration.messages(workspace_id,status,created_at);
create table health_integration.events (
 id bigint generated always as identity primary key,workspace_id uuid not null references health_simulation.workspaces(id),
 message_id uuid,gateway_code text not null,actor_membership_id uuid,
 action text not null check(action in ('enqueue','dispatch','fail','retry','acknowledge','enable','disable')),
 detail text not null,created_at timestamptz not null default now(),
 foreign key(workspace_id,message_id) references health_integration.messages(workspace_id,id),
 foreign key(workspace_id,gateway_code) references health_integration.gateways(workspace_id,code),
 foreign key(workspace_id,actor_membership_id) references health_identity.memberships(workspace_id,id)
);
create index integration_events_recent on health_integration.events(workspace_id,created_at desc);
insert into health_integration.gateways(workspace_id,code,label)
select 'f3600000-0000-4000-8000-000000000001'::uuid,code,label from (values
 ('SIM-MEDCOM','Intern meddelelsescentral'),('SIM-SOR','Organisationsregister'),('SIM-FMK','Medicinregister'),('SIM-CTR','Tilskudsregister'),('SIM-DICOM','Billedstudieregister')) g(code,label);
-- Transactional outbox: validated results create an envelope with a record reference, not a copied clinical payload.
create function health_integration.enqueue_result() returns trigger language plpgsql set search_path=pg_catalog as $$
declare q record; msg uuid; typ text;
begin
 if new.action='lab.validate' then
  select r.patient_id,r.lab_organization_id as so,r.lab_unit_id as su,r.organization_id as ro,r.unit_id as ru into q
  from health_laboratory.requisitions r where r.workspace_id=new.workspace_id and r.id=new.entity_id and r.status='validated';
  typ:='lab.result';
 elsif new.action='rad.validate' then
  select r.patient_id,r.rad_organization_id as so,r.rad_unit_id as su,r.organization_id as ro,r.unit_id as ru into q
  from health_radiology.referrals r where r.workspace_id=new.workspace_id and r.id=new.entity_id and r.status='validated';
  typ:='rad.report';
 else return new; end if;
 if not found or q.patient_id<>new.patient_id then raise exception 'Integration source mismatch'; end if;
 insert into health_integration.messages(workspace_id,gateway_code,kind,source_event_id,patient_id,source_entity_id,sender_organization_id,sender_unit_id,recipient_organization_id,recipient_unit_id,message_number)
 values(new.workspace_id,'SIM-MEDCOM',typ,new.id,q.patient_id,new.entity_id,q.so,q.su,q.ro,q.ru,'SIM-MSG-'||upper(replace(gen_random_uuid()::text,'-',''))) returning id into msg;
 insert into health_integration.events(workspace_id,message_id,gateway_code,actor_membership_id,action,detail)
 values(new.workspace_id,msg,'SIM-MEDCOM',new.actor_membership_id,'enqueue','Automatisk intern resultathenvisning');
 return new;
end $$;
create trigger integration_result_outbox after insert on health_audit.events for each row when (new.action in ('lab.validate','rad.validate')) execute function health_integration.enqueue_result();
create function health_integration.transition(w uuid,msg uuid,actor uuid,op text) returns text language plpgsql set search_path=pg_catalog as $$
declare m health_integration.messages%rowtype; enabled_now boolean; next_status text; event_action text; detail_text text; attempt_count int;
begin
 select * into m from health_integration.messages where workspace_id=w and id=msg for update;
 if not found then raise exception 'Unknown message'; end if;
 if not exists(select 1 from health_identity.memberships where workspace_id=w and id=actor and active and role='owner') then raise exception 'Invalid actor'; end if;
 attempt_count:=m.attempts;
 if op='dispatch' and m.status='queued' and m.attempts<5 then
  select enabled into enabled_now from health_integration.gateways where workspace_id=w and code=m.gateway_code for share;
  attempt_count:=m.attempts+1;
  if enabled_now then next_status:='delivered';event_action:='dispatch';detail_text:='Leveret til intern simulationsindbakke';
  else next_status:='failed';event_action:='fail';detail_text:='SIM_GATEWAY_PAUSED';end if;
 elsif op='retry' and m.status='failed' and m.attempts<5 then next_status:='queued';event_action:='retry';detail_text:='Sat i kø igen';
 elsif op='acknowledge' and m.status='delivered' then next_status:='acknowledged';event_action:='acknowledge';detail_text:='Manuelt kvitteret i simulationsindbakke';
 else raise exception 'Invalid transition';end if;
 update health_integration.messages set status=next_status,attempts=attempt_count,last_error=case when next_status='failed' then detail_text else null end,updated_at=now() where workspace_id=w and id=msg;
 insert into health_integration.events(workspace_id,message_id,gateway_code,actor_membership_id,action,detail) values(w,msg,m.gateway_code,actor,event_action,detail_text);
 return next_status;
end $$;
revoke all on schema health_integration from public;
revoke all on all tables in schema health_integration from public;
revoke all on all sequences in schema health_integration from public;
revoke all on all functions in schema health_integration from public;
alter default privileges in schema health_integration revoke all on tables from public;
alter default privileges in schema health_integration revoke execute on functions from public;
alter table health_integration.gateways enable row level security;
alter table health_integration.messages enable row level security;
alter table health_integration.events enable row level security;
