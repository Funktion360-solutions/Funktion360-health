create table health_identity.system_config (
 workspace_id uuid primary key references health_simulation.workspaces(id),
 mail_enabled boolean not null default true,
 operation_mode text not null default 'normal' check(operation_mode in ('normal','maintenance_notice')),
 updated_at timestamptz not null default now(),updated_by uuid,
 foreign key(workspace_id,updated_by) references health_identity.memberships(workspace_id,id)
);
insert into health_identity.system_config(workspace_id) select id from health_simulation.workspaces;
create table health_identity.internal_mail (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references health_simulation.workspaces(id),
 sender_id uuid not null,recipient_id uuid not null,
 subject text not null check(length(btrim(subject)) between 1 and 100),
 body text not null check(length(btrim(body)) between 1 and 2000),
 created_at timestamptz not null default now(),read_at timestamptz,
 check(sender_id<>recipient_id),check(read_at is null or read_at>=created_at),
 unique(workspace_id,id),
 foreign key(workspace_id,sender_id) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,recipient_id) references health_identity.memberships(workspace_id,id)
);
create index internal_mail_inbox on health_identity.internal_mail(workspace_id,recipient_id,created_at desc);
create index internal_mail_sent on health_identity.internal_mail(workspace_id,sender_id,created_at desc);
create table health_identity.system_events (
 id bigint generated always as identity primary key,workspace_id uuid not null references health_simulation.workspaces(id),
 actor_id uuid not null,action text not null check(action in ('mail.send','mail.read','config.update')),entity_id uuid,
 created_at timestamptz not null default now(),
 foreign key(workspace_id,actor_id) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,entity_id) references health_identity.internal_mail(workspace_id,id)
);
create index system_events_recent on health_identity.system_events(workspace_id,id desc);
create function health_identity.mail_eligible(w uuid,member uuid) returns boolean language sql stable set search_path=pg_catalog as $$
 select exists(select 1 from health_identity.memberships m join health_identity.accounts a on a.id=m.user_id and a.active
 where m.workspace_id=w and m.id=member and m.active and
 ((m.role='owner' and a.provider='bootstrap' and a.provider_subject='simulation-admin') or
 (m.role='viewer' and a.provider='local' and exists(select 1 from health_identity.staff s where s.workspace_id=w and s.user_id=a.id and s.active))))
$$;
create function health_identity.send_internal_mail(w uuid,actor uuid,recipient uuid,mail_subject text,mail_body text) returns uuid language plpgsql set search_path=pg_catalog as $$
declare mid uuid; enabled_now boolean;
begin
 if not health_identity.mail_eligible(w,actor) or not health_identity.mail_eligible(w,recipient) or actor=recipient then raise exception 'Mail access denied' using errcode='42501';end if;
 select mail_enabled into enabled_now from health_identity.system_config where workspace_id=w for share;
 if enabled_now is distinct from true then raise exception 'Mail disabled' using errcode='42501';end if;
 if mail_subject is null or mail_body is null or length(btrim(mail_subject)) not between 1 and 100 or length(btrim(mail_body)) not between 1 and 2000 or (mail_subject||' '||mail_body) ~ '[0-9]{6}[- ]?[0-9]{4}' then raise exception 'Invalid simulation message' using errcode='22023';end if;
 insert into health_identity.internal_mail(workspace_id,sender_id,recipient_id,subject,body) values(w,actor,recipient,btrim(mail_subject),btrim(mail_body)) returning id into mid;
 insert into health_identity.system_events(workspace_id,actor_id,action,entity_id) values(w,actor,'mail.send',mid);return mid;
end $$;
create function health_identity.read_internal_mail(w uuid,actor uuid,mid uuid) returns void language plpgsql set search_path=pg_catalog as $$
begin
 if not health_identity.mail_eligible(w,actor) or not exists(select 1 from health_identity.internal_mail where workspace_id=w and id=mid and recipient_id=actor) then raise exception 'Mail access denied' using errcode='42501';end if;
 update health_identity.internal_mail set read_at=now() where workspace_id=w and id=mid and recipient_id=actor and read_at is null;
 if found then insert into health_identity.system_events(workspace_id,actor_id,action,entity_id) values(w,actor,'mail.read',mid);end if;
end $$;
create function health_identity.set_system_config(w uuid,actor uuid,enabled boolean,mode text) returns void language plpgsql set search_path=pg_catalog as $$
begin
 if not health_identity.mail_eligible(w,actor) or not exists(select 1 from health_identity.memberships where workspace_id=w and id=actor and active and role='owner') then raise exception 'Configuration access denied' using errcode='42501';end if;
 update health_identity.system_config set mail_enabled=enabled,operation_mode=mode,updated_at=now(),updated_by=actor where workspace_id=w;
 if not found then raise exception 'Missing config';end if;
 insert into health_identity.system_events(workspace_id,actor_id,action) values(w,actor,'config.update');
end $$;
alter table health_identity.system_config enable row level security;
alter table health_identity.internal_mail enable row level security;
alter table health_identity.system_events enable row level security;
revoke all on all tables in schema health_identity from public;
revoke all on all sequences in schema health_identity from public;
revoke all on function health_identity.mail_eligible(uuid,uuid),health_identity.send_internal_mail(uuid,uuid,uuid,text,text),health_identity.read_internal_mail(uuid,uuid,uuid),health_identity.set_system_config(uuid,uuid,boolean,text) from public;
