create table health_simulation.runs (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),scenario text not null check(scenario in ('patient_flow','gateway_failure','queue_only')),
 status text not null default 'active' check(status in ('active','completed','cancelled')),created_by uuid not null,started_sim timestamptz not null,created_at timestamptz not null default now(),ended_at timestamptz,
 patient_id uuid,check((status='active' and ended_at is null) or (status<>'active' and ended_at is not null)),
 unique(workspace_id,id),foreign key(workspace_id,created_by) references health_identity.memberships(workspace_id,id),foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id)
);
create unique index sim_one_active_run on health_simulation.runs(workspace_id) where status='active';
create table health_simulation.jobs (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,run_id uuid not null,ordinal int not null check(ordinal>0),
 kind text not null check(kind in ('arrival','lab_order','gateway_pause','gateway_restore','dispatch','retry_queue')),
 due_at timestamptz not null,status text not null default 'pending' check(status in ('pending','done','failed','cancelled')),detail text,processed_at timestamptz,
 unique(workspace_id,run_id,ordinal),foreign key(workspace_id,run_id) references health_simulation.runs(workspace_id,id),
 check((status='pending' and processed_at is null) or (status<>'pending' and processed_at is not null))
);
create index sim_jobs_due on health_simulation.jobs(workspace_id,run_id,status,due_at,ordinal);
create table health_simulation.events (
 id bigint generated always as identity primary key,workspace_id uuid not null references health_simulation.workspaces(id),run_id uuid,actor_membership_id uuid not null,
 action text not null,detail text not null,sim_time timestamptz not null,recorded_at timestamptz not null default now(),
 foreign key(workspace_id,run_id) references health_simulation.runs(workspace_id,id),foreign key(workspace_id,actor_membership_id) references health_identity.memberships(workspace_id,id)
);
create index sim_events_recent on health_simulation.events(workspace_id,id desc);
-- All operations are explicitly invoked by the authenticated operator; no autonomous clock.
create function health_simulation.control(w uuid,actor uuid,op text,scenario_code text,minutes_step int) returns text language plpgsql set search_path=pg_catalog as $$
declare ws health_simulation.workspaces%rowtype; rr health_simulation.runs%rowtype; j health_simulation.jobs%rowtype;
 u record; lab record; prod uuid; pat uuid; visit uuid; req uuid; num text; message record; n int; detail_text text; outcome text; now_sim timestamptz; active_id uuid;
begin
 if not exists(select 1 from health_identity.memberships where workspace_id=w and id=actor and active and role='owner') then raise exception 'Invalid actor'; end if;
 -- Same lock order as the existing application operations; no overlapping worker.
 perform pg_advisory_xact_lock(360006002);
 perform pg_advisory_xact_lock(360010002);
 perform pg_advisory_xact_lock(360011002);
 perform pg_advisory_xact_lock(360012002);
 perform pg_advisory_xact_lock(360015002);
 perform pg_advisory_xact_lock(360016002);
 select * into ws from health_simulation.workspaces where id=w for update;
 if not found then raise exception 'Invalid workspace';end if;
 select * into rr from health_simulation.runs where workspace_id=w and status='active' for update;
 active_id:=rr.id;now_sim:=ws.simulation_time;
 if op='create' then
  if active_id is not null or scenario_code not in ('patient_flow','gateway_failure','queue_only') then raise exception 'Invalid scenario';end if;
  insert into health_simulation.runs(workspace_id,scenario,created_by,started_sim) values(w,scenario_code,actor,now_sim) returning id into active_id;
  if scenario_code='patient_flow' then
   insert into health_simulation.jobs(workspace_id,run_id,ordinal,kind,due_at) values
   (w,active_id,1,'arrival',now_sim+interval '5 minutes'),(w,active_id,2,'lab_order',now_sim+interval '10 minutes'),(w,active_id,3,'dispatch',now_sim+interval '15 minutes');
  elsif scenario_code='gateway_failure' then
   insert into health_simulation.jobs(workspace_id,run_id,ordinal,kind,due_at) values
   (w,active_id,1,'gateway_pause',now_sim+interval '5 minutes'),(w,active_id,2,'dispatch',now_sim+interval '10 minutes'),(w,active_id,3,'gateway_restore',now_sim+interval '20 minutes'),(w,active_id,4,'retry_queue',now_sim+interval '25 minutes'),(w,active_id,5,'dispatch',now_sim+interval '30 minutes');
  else
   insert into health_simulation.jobs(workspace_id,run_id,ordinal,kind,due_at) values(w,active_id,1,'dispatch',now_sim+interval '5 minutes');
  end if;
  update health_simulation.workspaces set paused=true where id=w;
  detail_text:='Scenarie oprettet';
 elsif op in ('start','pause') then
  if active_id is null then raise exception 'No active scenario';end if;
  update health_simulation.workspaces set paused=(op='pause') where id=w;
  detail_text:=case when op='start' then 'Scenarie klar til tidsfremskridt' else 'Scenarie pauseret' end;
 elsif op='cancel' then
  if active_id is null then raise exception 'No active scenario';end if;
  update health_simulation.jobs set status='cancelled',processed_at=now(),detail='Annulleret af operatør' where workspace_id=w and run_id=active_id and status='pending';
  update health_simulation.runs set status='cancelled',ended_at=now() where workspace_id=w and id=active_id;
  update health_simulation.workspaces set paused=true where id=w;
  detail_text:='Afsluttet uden tilbagerulning af udførte handlinger';
 elsif op='advance' then
  if active_id is null or ws.paused or minutes_step not in (5,15,30,60) then raise exception 'Invalid step';end if;
  now_sim:=now_sim+make_interval(mins=>minutes_step);
  update health_simulation.workspaces set simulation_time=now_sim where id=w;
  for j in select * from health_simulation.jobs where workspace_id=w and run_id=active_id and status='pending' and due_at<=now_sim order by ordinal limit 20 for update loop
   begin
    if j.kind='arrival' then
     select id,organization_id into strict u from health_organization.units where workspace_id=w and code='SIM-ED' order by id limit 1;
     select (coalesce(max(substring(patient_number from 5)::bigint),0)+1)::text into num from health_registry.patients where workspace_id=w;
     if length(num)>12 then raise exception 'Registry full';end if;
     num:='SIM-'||lpad(num,greatest(6,length(num)),'0');
     insert into health_registry.patients(workspace_id,patient_number,given_name,family_name,birth_date,sex) values(w,num,'Testpatient',num,(current_date-interval '40 years')::date,'unknown') returning id into pat;
     insert into health_emergency.visits(workspace_id,patient_id,organization_id,unit_id,author_membership_id,visit_number,arrival_mode) values(w,pat,u.organization_id,u.id,actor,'SIM-AK-'||upper(replace(gen_random_uuid()::text,'-','')),'SIM-selvhenvendelse') returning id into visit;
     update health_simulation.runs set patient_id=pat where workspace_id=w and id=active_id;
     insert into health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) values(w,actor,'patient.create',pat,pat,u.organization_id,u.id),(w,actor,'emergency.arrive',pat,visit,u.organization_id,u.id);
     detail_text:='Testpatient og akutankomst oprettet: '||num;
    elsif j.kind='lab_order' then
     select patient_id into pat from health_simulation.runs where workspace_id=w and id=active_id;
     if pat is null then raise exception 'Missing scenario patient';end if;
     select id,organization_id into strict u from health_organization.units where workspace_id=w and code='SIM-ED' order by id limit 1;
     select x.id,x.organization_id into strict lab from health_organization.units x join health_organization.organizations o on o.workspace_id=x.workspace_id and o.id=x.organization_id where x.workspace_id=w and o.kind='laboratory' order by x.id limit 1;
     select id into strict prod from health_laboratory.tests where workspace_id=w and active order by code limit 1;
     insert into health_laboratory.requisitions(workspace_id,patient_id,organization_id,unit_id,lab_organization_id,lab_unit_id,author_membership_id,test_id,requisition_number) values(w,pat,u.organization_id,u.id,lab.organization_id,lab.id,actor,prod,'SIM-REQ-'||upper(replace(gen_random_uuid()::text,'-',''))) returning id into req;
     insert into health_audit.events(workspace_id,actor_membership_id,action,patient_id,entity_id,organization_id,unit_id) values(w,actor,'lab.order',pat,req,u.organization_id,u.id);
     detail_text:='Fiktiv laboratorierekvisition oprettet';
    elsif j.kind in ('gateway_pause','gateway_restore') then
     update health_integration.gateways set enabled=(j.kind='gateway_restore'),updated_at=now() where workspace_id=w and code='SIM-MEDCOM';
     if not found then raise exception 'Missing gateway';end if;
     insert into health_integration.events(workspace_id,gateway_code,actor_membership_id,action,detail) values(w,'SIM-MEDCOM',actor,case when j.kind='gateway_pause' then 'disable' else 'enable' end,'Simulationsscenarie');
     detail_text:=case when j.kind='gateway_pause' then 'SIM-MedCom pauseret' else 'SIM-MedCom genaktiveret' end;
    elsif j.kind in ('dispatch','retry_queue') then
     n:=0;
     for message in select id from health_integration.messages where workspace_id=w and attempts<5 and ((j.kind='dispatch' and status='queued') or (j.kind='retry_queue' and status='failed' and gateway_code='SIM-MEDCOM' and last_error='SIM_GATEWAY_PAUSED')) and (rr.scenario<>'gateway_failure' or gateway_code='SIM-MEDCOM') order by created_at,id limit 10 for update skip locked loop
      perform health_integration.transition(w,message.id,actor,case when j.kind='dispatch' then 'dispatch' else 'retry' end);
      n:=n+1;
     end loop;
     detail_text:=n::text||' meddelelser behandlet';
    end if;
    update health_simulation.jobs set status='done',detail=detail_text,processed_at=now() where id=j.id and workspace_id=w;
    outcome:='job.done';
   exception when others then
    detail_text:='Hændelse fejlede (SQLSTATE '||sqlstate||')';
    update health_simulation.jobs set status='failed',detail=detail_text,processed_at=now() where id=j.id and workspace_id=w;
    outcome:='job.failed';
   end;
   insert into health_simulation.events(workspace_id,run_id,actor_membership_id,action,detail,sim_time) values(w,active_id,actor,outcome,j.kind||': '||detail_text,now_sim);
  end loop;
  if not exists(select 1 from health_simulation.jobs where workspace_id=w and run_id=active_id and status='pending') then
   update health_simulation.runs set status='completed',ended_at=now() where workspace_id=w and id=active_id;
   update health_simulation.workspaces set paused=true where id=w;
  end if;
  detail_text:='Virtuelt ur fremrykket '||minutes_step||' minutter';
 else raise exception 'Unknown operation';end if;
 insert into health_simulation.events(workspace_id,run_id,actor_membership_id,action,detail,sim_time) values(w,active_id,actor,op,detail_text,now_sim);
 return active_id::text;
end $$;
revoke all on function health_simulation.control(uuid,uuid,text,text,int) from public;
revoke all on all tables in schema health_simulation from public;
revoke all on all sequences in schema health_simulation from public;
alter table health_simulation.runs enable row level security;
alter table health_simulation.jobs enable row level security;
alter table health_simulation.events enable row level security;
