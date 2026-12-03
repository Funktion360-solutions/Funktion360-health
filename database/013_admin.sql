alter table health_identity.staff add constraint staff_account_unique unique(workspace_id,user_id);
create table health_identity.credentials (
 account_id uuid primary key references health_identity.accounts(id),
 salt text not null check(salt ~ '^[0-9a-f]{32}$'), password_hash text not null check(password_hash ~ '^[0-9a-f]{128}$'),
 changed_at timestamptz not null default now()
);
create table health_identity.sessions (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null, membership_id uuid not null,
 token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'), expires_at timestamptz not null, revoked_at timestamptz, created_at timestamptz not null default now(),
 foreign key(workspace_id,membership_id) references health_identity.memberships(workspace_id,id),check(expires_at>created_at)
);
create index identity_sessions_member on health_identity.sessions(workspace_id,membership_id);
create table health_identity.access_grants (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,staff_id uuid not null,patient_id uuid not null,granted_by uuid not null,created_at timestamptz not null default now(),revoked_at timestamptz,
 foreign key(workspace_id,staff_id) references health_identity.staff(workspace_id,id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id),
 foreign key(workspace_id,granted_by) references health_identity.memberships(workspace_id,id)
);
create unique index identity_one_grant on health_identity.access_grants(workspace_id,staff_id,patient_id) where revoked_at is null;
create table health_identity.security_events (
 id bigint generated always as identity primary key,workspace_id uuid not null references health_simulation.workspaces(id),actor_membership_id uuid,staff_id uuid,patient_id uuid,
 action text not null check(action in ('login.success','login.failure','logout','account.create','account.disable','account.enable','password.reset','session.revoke','grant.create','grant.revoke','journal.read','directory.read','staff.create','unit.create')),
 detail text not null default '',created_at timestamptz not null default now(),
 foreign key(workspace_id,actor_membership_id) references health_identity.memberships(workspace_id,id),
 foreign key(workspace_id,staff_id) references health_identity.staff(workspace_id,id),
 foreign key(workspace_id,patient_id) references health_registry.patients(workspace_id,id)
);
create index identity_security_recent on health_identity.security_events(workspace_id,id desc);
create table health_identity.login_limits (
 workspace_id uuid not null references health_simulation.workspaces(id),bucket text not null,window_start timestamptz not null default now(),attempts int not null default 0 check(attempts>=0),
 primary key(workspace_id,bucket)
);
alter table health_identity.credentials enable row level security;
alter table health_identity.sessions enable row level security;
alter table health_identity.access_grants enable row level security;
alter table health_identity.security_events enable row level security;
alter table health_identity.login_limits enable row level security;
revoke all on all tables in schema health_identity from public;
revoke all on all sequences in schema health_identity from public;
