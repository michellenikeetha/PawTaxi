-- ============================================================================
-- PawTaxi — Supabase schema
-- Pet taxi booking platform. Built to start with a single vehicle/driver,
-- but modeled so more drivers & vehicles can be registered later with no
-- structural changes (everything already hangs off `vehicles` and `drivers`).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Extensions
-- ----------------------------------------------------------------------------
create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- ENUM types
-- ----------------------------------------------------------------------------
create type booking_status as enum ('pending', 'confirmed', 'declined', 'cancelled', 'completed');
create type pet_size as enum ('small', 'medium', 'large', 'extra_large');
create type vehicle_status as enum ('active', 'inactive', 'maintenance');

-- ----------------------------------------------------------------------------
-- DRIVERS
-- One row today. More can be inserted later — no schema change needed.
-- ----------------------------------------------------------------------------
create table drivers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone text not null,
  whatsapp_number text not null, -- E.164 format, e.g. +94771234567
  photo_url text,
  bio text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- VEHICLES
-- Linked to a driver. Today: exactly one active vehicle. Tomorrow: many.
-- ----------------------------------------------------------------------------
create table vehicles (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid references drivers(id) on delete set null,
  name text not null,                 -- e.g. "PawTaxi Van 01"
  plate_number text not null unique,
  make_model text,                    -- e.g. "Toyota Hiace"
  max_pets integer not null default 3,
  max_pet_size pet_size not null default 'large',
  has_ac boolean not null default true,
  has_carrier boolean not null default true,
  photo_url text,
  status vehicle_status not null default 'active',
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- SERVICE AREAS (optional, lets you cap where the vehicle will travel)
-- ----------------------------------------------------------------------------
create table service_areas (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default true
);

-- ----------------------------------------------------------------------------
-- VEHICLE AVAILABILITY
-- Defines recurring working hours per vehicle (used to generate bookable slots).
-- ----------------------------------------------------------------------------
create table vehicle_availability (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references vehicles(id) on delete cascade,
  day_of_week int not null check (day_of_week between 0 and 6), -- 0 = Sunday
  start_time time not null,
  end_time time not null,
  slot_minutes int not null default 60,
  is_active boolean not null default true
);

-- Blackout dates / one-off closures (holidays, servicing days, etc.)
create table vehicle_blackouts (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references vehicles(id) on delete cascade,
  blackout_date date not null,
  reason text
);

-- ----------------------------------------------------------------------------
-- CLIENTS
-- Lightweight — no login required to book. Identified by phone number.
-- ----------------------------------------------------------------------------
create table clients (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone text not null,               -- E.164 format
  whatsapp_number text,              -- defaults to phone if not provided
  email text,
  created_at timestamptz not null default now(),
  unique (phone)
);

-- ----------------------------------------------------------------------------
-- PETS (optional convenience — lets a returning client re-select a pet)
-- ----------------------------------------------------------------------------
create table pets (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  name text not null,
  species text not null default 'dog', -- dog, cat, other
  breed text,
  size pet_size not null default 'medium',
  notes text,                          -- temperament, medical notes, etc.
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- BOOKINGS
-- The core object. A booking reserves one vehicle for one time slot.
-- ----------------------------------------------------------------------------
create table bookings (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 7)),

  vehicle_id uuid not null references vehicles(id),
  driver_id uuid references drivers(id),
  client_id uuid not null references clients(id),

  pickup_address text not null,
  pickup_lat double precision,
  pickup_lng double precision,
  dropoff_address text not null,
  dropoff_lat double precision,
  dropoff_lng double precision,

  ride_date date not null,
  start_time time not null,
  end_time time not null,

  pet_names text not null,           -- comma-separated free text, simple v1
  pet_count int not null default 1,
  pet_size pet_size not null default 'medium',
  special_instructions text,

  status booking_status not null default 'pending',
  admin_note text,                   -- internal note, not shown to client
  decline_reason text,

  whatsapp_sent boolean not null default false,
  whatsapp_sent_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,

  -- Prevent double-booking the same vehicle for an overlapping slot
  constraint valid_time_range check (end_time > start_time)
);

create index idx_bookings_vehicle_date on bookings (vehicle_id, ride_date);
create index idx_bookings_status on bookings (status);
create index idx_bookings_client on bookings (client_id);

-- Prevent overlapping *active* bookings (pending or confirmed) on the same vehicle/day.
create or replace function prevent_double_booking() returns trigger as $$
begin
  if new.status in ('pending', 'confirmed') then
    if exists (
      select 1 from bookings
      where vehicle_id = new.vehicle_id
        and ride_date = new.ride_date
        and status in ('pending', 'confirmed')
        and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000')
        and (new.start_time, new.end_time) overlaps (start_time, end_time)
    ) then
      raise exception 'This time slot was just taken. Please pick another slot.';
    end if;
  end if;
  return new;
end;
$$ language plpgsql;

create trigger trg_prevent_double_booking
  before insert or update on bookings
  for each row execute function prevent_double_booking();

create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger trg_bookings_updated_at
  before update on bookings
  for each row execute function set_updated_at();

-- Stamp confirmed_at automatically when status flips to confirmed
create or replace function stamp_confirmed_at() returns trigger as $$
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    new.confirmed_at = now();
  end if;
  return new;
end;
$$ language plpgsql;

create trigger trg_bookings_confirmed_at
  before update on bookings
  for each row execute function stamp_confirmed_at();

-- ----------------------------------------------------------------------------
-- ADMIN PROFILES
-- One row per Supabase Auth user who is allowed into the admin dashboard.
-- ----------------------------------------------------------------------------
create table admin_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  role text not null default 'admin', -- admin | dispatcher (room to grow)
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- NOTIFICATION LOG (audit trail of every WhatsApp send attempt)
-- ----------------------------------------------------------------------------
create table notification_log (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references bookings(id) on delete cascade,
  channel text not null default 'whatsapp',
  status text not null,             -- sent | failed
  provider_response jsonb,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ROW LEVEL SECURITY
-- Public (anon) can: read active vehicles/availability, create clients/pets/
-- bookings, and read only their OWN booking by reference+phone (via RPC below).
-- Only authenticated admins can read/update the full bookings table.
-- ============================================================================

alter table drivers enable row level security;
alter table vehicles enable row level security;
alter table service_areas enable row level security;
alter table vehicle_availability enable row level security;
alter table vehicle_blackouts enable row level security;
alter table clients enable row level security;
alter table pets enable row level security;
alter table bookings enable row level security;
alter table admin_profiles enable row level security;
alter table notification_log enable row level security;

-- Helper: is the current user an admin?
create or replace function is_admin() returns boolean as $$
  select exists (select 1 from admin_profiles where id = auth.uid());
$$ language sql stable security definer;

-- Public read of active fleet/availability info (needed to render the booking UI)
create policy "public read active vehicles" on vehicles for select using (status = 'active');
create policy "public read drivers" on drivers for select using (is_active = true);
create policy "public read availability" on vehicle_availability for select using (is_active = true);
create policy "public read blackouts" on vehicle_blackouts for select using (true);
create policy "public read service areas" on service_areas for select using (is_active = true);

-- Admins can manage the fleet
create policy "admin manage vehicles" on vehicles for all using (is_admin()) with check (is_admin());
create policy "admin manage drivers" on drivers for all using (is_admin()) with check (is_admin());
create policy "admin manage availability" on vehicle_availability for all using (is_admin()) with check (is_admin());
create policy "admin manage blackouts" on vehicle_blackouts for all using (is_admin()) with check (is_admin());
create policy "admin manage service areas" on service_areas for all using (is_admin()) with check (is_admin());

-- Clients: anyone can create a client row (needed to book); admins can read all.
create policy "public insert clients" on clients for insert with check (true);
create policy "admin read clients" on clients for select using (is_admin());
create policy "admin update clients" on clients for update using (is_admin());

-- Pets: anyone can insert; admins can read all.
create policy "public insert pets" on pets for insert with check (true);
create policy "admin read pets" on pets for select using (is_admin());

-- Bookings: public can INSERT (create a booking) but cannot freely SELECT
-- (booking lookups go through the get_booking_status() RPC below, which
-- checks reference code + phone before returning anything).
create policy "public insert bookings" on bookings for insert with check (true);
create policy "admin read bookings" on bookings for select using (is_admin());
create policy "admin update bookings" on bookings for update using (is_admin()) with check (is_admin());

create policy "admin all admin_profiles" on admin_profiles for all using (is_admin()) with check (is_admin());
create policy "self read own admin profile" on admin_profiles for select using (auth.uid() = id);

create policy "admin read notification_log" on notification_log for select using (is_admin());
create policy "admin insert notification_log" on notification_log for insert with check (is_admin());

-- ----------------------------------------------------------------------------
-- RPC: look up a booking's status without exposing the whole table to anon.
-- Client provides the reference code they were given + the phone they booked with.
-- ----------------------------------------------------------------------------
create or replace function get_booking_status(p_reference text, p_phone text)
returns table (
  reference_code text,
  status booking_status,
  ride_date date,
  start_time time,
  end_time time,
  pickup_address text,
  dropoff_address text,
  vehicle_name text,
  driver_name text,
  driver_phone text,
  decline_reason text
) as $$
  select
    b.reference_code, b.status, b.ride_date, b.start_time, b.end_time,
    b.pickup_address, b.dropoff_address,
    v.name, d.full_name, d.phone, b.decline_reason
  from bookings b
  join clients c on c.id = b.client_id
  left join vehicles v on v.id = b.vehicle_id
  left join drivers d on d.id = b.driver_id
  where upper(b.reference_code) = upper(p_reference)
    and c.phone = p_phone;
$$ language sql stable security definer;

-- ----------------------------------------------------------------------------
-- RPC: return open slots for a vehicle on a given date (availability minus
-- blackouts minus already-booked slots). Frontend calls this to render the
-- time picker.
-- ----------------------------------------------------------------------------
create or replace function get_open_slots(p_vehicle_id uuid, p_date date)
returns table (slot_start time, slot_end time) as $$
declare
  v_dow int := extract(dow from p_date);
begin
  if exists (select 1 from vehicle_blackouts where vehicle_id = p_vehicle_id and blackout_date = p_date) then
    return; -- no slots on blackout days
  end if;

  return query
  with avail as (
    select va.start_time, va.end_time, va.slot_minutes
    from vehicle_availability va
    where va.vehicle_id = p_vehicle_id
      and va.day_of_week = v_dow
      and va.is_active = true
  ),
  generated as (
    select
      (a.start_time + (n || ' minutes')::interval)::time as slot_start,
      (a.start_time + ((n + a.slot_minutes) || ' minutes')::interval)::time as slot_end
    from avail a,
      lateral generate_series(0, (extract(epoch from (a.end_time - a.start_time)) / 60)::int - a.slot_minutes, a.slot_minutes) as n
  )
  select g.slot_start, g.slot_end
  from generated g
  where not exists (
    select 1 from bookings b
    where b.vehicle_id = p_vehicle_id
      and b.ride_date = p_date
      and b.status in ('pending', 'confirmed')
      and (g.slot_start, g.slot_end) overlaps (b.start_time, b.end_time)
  )
  order by g.slot_start;
end;
$$ language plpgsql stable security definer;

-- ============================================================================
-- SEED DATA — one driver, one vehicle, Mon–Sat 8am–6pm availability.
-- Edit freely before running, or run as-is and edit in the admin dashboard.
-- ============================================================================
insert into drivers (full_name, phone, whatsapp_number, bio)
values ('Ruwan Perera', '+94771234567', '+94771234567', 'Founding driver — 6 years pet handling experience.');

insert into vehicles (driver_id, name, plate_number, make_model, max_pets, max_pet_size, has_ac, has_carrier)
select id, 'PawTaxi 01', 'WP-CAB-4521', 'Toyota Hiace', 3, 'large', true, true
from drivers limit 1;

insert into vehicle_availability (vehicle_id, day_of_week, start_time, end_time, slot_minutes)
select v.id, d, '08:00', '18:00', 60
from vehicles v, generate_series(1, 6) as d; -- Mon–Sat

-- ============================================================================
-- Trigger a WhatsApp message automatically on confirm (optional, needs the
-- pg_net extension + your project URL/anon key). See README for wiring this
-- to the send-whatsapp Edge Function via Database Webhooks (recommended,
-- simpler alternative to this trigger — configurable from the dashboard UI).
-- ============================================================================
