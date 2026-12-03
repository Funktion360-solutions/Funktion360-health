create schema health_pharmacy;
alter table health_medication.prescriptions add constraint rx_patient_scope unique(workspace_id,id,order_id,patient_id);
alter table health_medication.orders add constraint order_product_scope unique(workspace_id,id,product_id);
create table health_pharmacy.inventory (
 workspace_id uuid not null references health_simulation.workspaces(id), organization_id uuid not null,unit_id uuid not null,product_id uuid not null,
 quantity int not null default 0 check(quantity>=0), price_ore int not null check(price_ore between 0 and 1000000),
 primary key(workspace_id,unit_id,product_id),
 foreign key(workspace_id,organization_id,unit_id) references health_organization.units(workspace_id,organization_id,id),
 foreign key(workspace_id,product_id) references health_medication.products(workspace_id,id)
);
create table health_pharmacy.purchase_orders (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,unit_id uuid not null,product_id uuid not null,
 quantity int not null check(quantity between 1 and 1000),supplier text not null default 'SIM-Grossist Nord',
 status text not null default 'ordered' check(status in ('ordered','received')),created_by uuid not null,created_at timestamptz not null default now(),received_at timestamptz,
 check((status='ordered' and received_at is null) or (status='received' and received_at is not null)),
 foreign key(workspace_id,unit_id,product_id) references health_pharmacy.inventory(workspace_id,unit_id,product_id),
 foreign key(workspace_id,created_by) references health_identity.memberships(workspace_id,id),
 unique(workspace_id,id,unit_id,product_id)
);
create table health_pharmacy.dispensations (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,unit_id uuid not null,product_id uuid not null,
 prescription_id uuid not null,order_id uuid not null,patient_id uuid not null,actor_membership_id uuid not null,
 receipt_number text not null unique check(receipt_number ~ '^SIM-KV-[A-F0-9]{32}$'),
 quantity int not null default 1 check(quantity=1),gross_ore int not null check(gross_ore>=0),subsidy_ore int not null check(subsidy_ore between 0 and gross_ore),
 paid_ore int generated always as (gross_ore-subsidy_ore) stored,
 payment_method text not null check(payment_method in ('SIM-kontant','SIM-kort')),
 created_at timestamptz not null default now(),
 unique(workspace_id,prescription_id),unique(workspace_id,id,unit_id,product_id),
 foreign key(workspace_id,unit_id,product_id) references health_pharmacy.inventory(workspace_id,unit_id,product_id),
 foreign key(workspace_id,prescription_id,order_id,patient_id) references health_medication.prescriptions(workspace_id,id,order_id,patient_id),
 foreign key(workspace_id,order_id,product_id) references health_medication.orders(workspace_id,id,product_id),
 foreign key(workspace_id,actor_membership_id) references health_identity.memberships(workspace_id,id)
);
create table health_pharmacy.stock_movements (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null,unit_id uuid not null,product_id uuid not null,
 delta int not null check(delta<>0),kind text not null check(kind in ('dispense','receive')),
 purchase_id uuid,dispensation_id uuid,actor_membership_id uuid not null,created_at timestamptz not null default now(),
 check((kind='dispense' and delta=-1 and dispensation_id is not null and purchase_id is null) or (kind='receive' and delta>0 and purchase_id is not null and dispensation_id is null)),
 unique(purchase_id),unique(dispensation_id),
 foreign key(workspace_id,unit_id,product_id) references health_pharmacy.inventory(workspace_id,unit_id,product_id),
 foreign key(workspace_id,purchase_id,unit_id,product_id) references health_pharmacy.purchase_orders(workspace_id,id,unit_id,product_id),
 foreign key(workspace_id,dispensation_id,unit_id,product_id) references health_pharmacy.dispensations(workspace_id,id,unit_id,product_id),
 foreign key(workspace_id,actor_membership_id) references health_identity.memberships(workspace_id,id)
);
create index pharmacy_dispense_patient_idx on health_pharmacy.dispensations(workspace_id,patient_id,created_at desc);
create index pharmacy_stock_idx on health_pharmacy.stock_movements(workspace_id,unit_id,created_at desc);
alter table health_audit.events drop constraint events_action_check;
alter table health_audit.events add constraint events_action_check check(action in ('patient.create','journal.create','appointment.create','appointment.arrive','appointment.start','appointment.complete','appointment.cancel','medication.create','medication.pause','medication.resume','medication.stop','prescription.issue','prescription.renew','prescription.cancel','prescription.dispense'));
revoke all on schema health_pharmacy from public;
revoke all on all tables in schema health_pharmacy from public;
alter default privileges in schema health_pharmacy revoke all on tables from public;
alter table health_pharmacy.inventory enable row level security;
alter table health_pharmacy.purchase_orders enable row level security;
alter table health_pharmacy.dispensations enable row level security;
alter table health_pharmacy.stock_movements enable row level security;
insert into health_pharmacy.inventory(workspace_id,organization_id,unit_id,product_id,quantity,price_ore)
select u.workspace_id,u.organization_id,u.id,p.id,20,5000+1000*right(p.product_code,3)::int
from health_organization.units u join health_organization.organizations o on o.workspace_id=u.workspace_id and o.id=u.organization_id
join health_medication.products p on p.workspace_id=u.workspace_id where o.kind='pharmacy' and u.workspace_id='f3600000-0000-4000-8000-000000000001';
