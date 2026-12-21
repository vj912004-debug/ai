-- =============================================================================
-- DEVELOPMENT / TEST SAMPLE DATA ONLY. Never load this into a production
-- database. `npm run db:seed` refuses to run when NODE_ENV=production.
--
-- Creates a fictional manufacturing company in schema "sample_erp" and a
-- "demo" client whose adapter config maps the engine's canonical entities to
-- these tables. Some tables deliberately use non-canonical column names and
-- status codes to demonstrate the mapping layer.
-- Dates are relative to CURRENT_DATE so "today"/"this month" always have data.
-- =============================================================================

DROP SCHEMA IF EXISTS sample_erp CASCADE;
CREATE SCHEMA sample_erp;
SET search_path = sample_erp, public;

CREATE TABLE engineers (id serial PRIMARY KEY, name text NOT NULL);
INSERT INTO engineers (name) VALUES ('Ravi Kumar'), ('Anita Sharma'), ('Suresh Patel'), ('Meena Iyer'), ('John Mathew');

CREATE TABLE machines (id serial PRIMARY KEY, name text NOT NULL);
INSERT INTO machines (name) VALUES ('CNC-01'), ('CNC-02'), ('Lathe-03'), ('Press-04'), ('Laser-05');

-- Customers use client-specific column names (mapped in the demo config).
CREATE TABLE customer_master (
  cust_id     serial PRIMARY KEY,
  cust_code   text NOT NULL,
  cust_name   text NOT NULL,
  email_id    text,
  mobile      text,
  city        text,
  segment     text,
  account_mgr text,
  created_on  date NOT NULL
);
INSERT INTO customer_master (cust_code, cust_name, email_id, mobile, city, segment, account_mgr, created_on)
SELECT 'C' || lpad(g::text, 4, '0'),
       (ARRAY['Apex Engineering','Bharat Auto Parts','Crescent Tools','Delta Fabricators','Everest Motors',
              'Fusion Pumps','Global Valves','Horizon Castings','Indus Machinery','Jupiter Industries',
              'Kaveri Steels','Lotus Hydraulics'])[g],
       'purchase' || g || '@example.com',
       '+91-90000' || lpad(g::text, 5, '0'),
       (ARRAY['Chennai','Pune','Coimbatore','Bengaluru','Ahmedabad','Hyderabad'])[1 + (g % 6)],
       (ARRAY['Enterprise','SME','Distributor'])[1 + (g % 3)],
       (ARRAY['Priya','Arjun','Kiran'])[1 + (g % 3)],
       CURRENT_DATE - (400 - g * 20)
FROM generate_series(1, 12) g;

-- Production jobs use upper-case status codes (mapped to canonical values).
CREATE TABLE production_jobs (
  id                 serial PRIMARY KEY,
  job_no             text NOT NULL,
  product            text NOT NULL,
  customer_name      text NOT NULL,
  machine            text NOT NULL,
  engineer           text NOT NULL,
  quantity           integer NOT NULL,
  completed_quantity integer NOT NULL,
  status             text NOT NULL,
  start_date         date NOT NULL,
  due_date           date NOT NULL,
  completed_at       date
);
INSERT INTO production_jobs (job_no, product, customer_name, machine, engineer, quantity, completed_quantity, status, start_date, due_date, completed_at)
SELECT 'JOB-' || lpad(g::text, 5, '0'),
       (ARRAY['Gear Shaft','Pump Housing','Valve Body','Bearing Cap','Flange Plate','Bracket Assembly'])[1 + (g % 6)],
       (SELECT cust_name FROM customer_master WHERE cust_id = 1 + (g % 12)),
       (SELECT name FROM machines WHERE id = 1 + (g % 5)),
       (SELECT name FROM engineers WHERE id = 1 + ((g * 7) % 5)),
       qty,
       CASE WHEN st = 'COMPLETED' THEN qty WHEN st = 'IN_PROGRESS' THEN (qty * ((g % 7) + 2)) / 10 ELSE 0 END,
       st,
       start_d,
       start_d + (5 + (g % 10)),
       CASE WHEN st = 'COMPLETED' THEN least(start_d + (4 + (g % 12)), CURRENT_DATE) END
FROM (
  SELECT g,
         100 + (g * 37) % 400 AS qty,
         CURRENT_DATE - (75 - g) AS start_d,
         CASE
           WHEN g <= 50 THEN (ARRAY['COMPLETED','COMPLETED','COMPLETED','IN_PROGRESS','COMPLETED'])[1 + (g % 5)]
           WHEN g <= 66 THEN (ARRAY['IN_PROGRESS','IN_PROGRESS','PENDING','ON_HOLD'])[1 + (g % 4)]
           ELSE (ARRAY['PENDING','IN_PROGRESS','PENDING'])[1 + (g % 3)]
         END AS st
  FROM generate_series(1, 75) g
) s;

CREATE TABLE processing_sheets (
  id            serial PRIMARY KEY,
  sheet_no      text NOT NULL,
  job_no        text NOT NULL,
  process       text NOT NULL,
  machine       text NOT NULL,
  engineer      text NOT NULL,
  status        text NOT NULL,
  sheet_date    date NOT NULL,
  planned_qty   integer NOT NULL,
  processed_qty integer NOT NULL,
  remarks       text
);
INSERT INTO processing_sheets (sheet_no, job_no, process, machine, engineer, status, sheet_date, planned_qty, processed_qty, remarks)
SELECT 'PS-' || lpad(g::text, 5, '0'),
       'JOB-' || lpad((1 + (g % 75))::text, 5, '0'),
       (ARRAY['Turning','Milling','Drilling','Grinding','Heat Treatment','Inspection'])[1 + (g % 6)],
       (SELECT name FROM machines WHERE id = 1 + (g % 5)),
       (SELECT name FROM engineers WHERE id = 1 + (g % 5)),
       CASE WHEN g > 110 THEN (ARRAY['pending','in_progress','pending'])[1 + (g % 3)]
            ELSE (ARRAY['completed','completed','completed','pending'])[1 + (g % 4)] END,
       CURRENT_DATE - ((120 - g) / 4),
       50 + (g * 13) % 150,
       CASE WHEN g > 110 THEN 0 ELSE 40 + (g * 11) % 140 END,
       CASE WHEN g % 9 = 0 THEN 'Tool change required' END
FROM generate_series(1, 120) g;

CREATE TABLE inventory_items (
  id            serial PRIMARY KEY,
  sku           text NOT NULL,
  name          text NOT NULL,
  category      text NOT NULL,
  unit          text NOT NULL,
  quantity      numeric NOT NULL,
  reorder_level numeric NOT NULL,
  location      text,
  unit_cost     numeric NOT NULL
);
INSERT INTO inventory_items (sku, name, category, unit, quantity, reorder_level, location, unit_cost) VALUES
  ('RM-001', 'MS Round Bar 40mm', 'Raw Material', 'kg', 120, 500, 'Store A', 78),
  ('RM-002', 'SS 304 Sheet 2mm', 'Raw Material', 'kg', 940, 400, 'Store A', 245),
  ('RM-003', 'Aluminium Billet 6061', 'Raw Material', 'kg', 60, 300, 'Store B', 310),
  ('RM-004', 'EN8 Bright Bar 25mm', 'Raw Material', 'kg', 820, 350, 'Store A', 92),
  ('RM-005', 'Cast Iron Blank', 'Raw Material', 'nos', 0, 150, 'Store C', 410),
  ('CO-001', 'Carbide Insert CNMG', 'Consumable', 'nos', 35, 100, 'Tool Crib', 520),
  ('CO-002', 'Coolant Oil', 'Consumable', 'ltr', 210, 150, 'Store C', 180),
  ('CO-003', 'Grinding Wheel 200mm', 'Consumable', 'nos', 4, 10, 'Tool Crib', 1450),
  ('PK-001', 'Corrugated Box Large', 'Packing', 'nos', 1500, 500, 'Dispatch', 32),
  ('PK-002', 'VCI Bag', 'Packing', 'nos', 220, 400, 'Dispatch', 9),
  ('BO-001', 'Hex Bolt M12', 'Bought-out', 'nos', 5400, 2000, 'Store B', 6),
  ('BO-002', 'Bearing 6205', 'Bought-out', 'nos', 140, 120, 'Store B', 185);

CREATE TABLE purchase_orders (
  id            serial PRIMARY KEY,
  po_no         text NOT NULL,
  supplier      text NOT NULL,
  order_date    date NOT NULL,
  expected_date date NOT NULL,
  status        text NOT NULL,
  total_amount  numeric NOT NULL
);
INSERT INTO purchase_orders (po_no, supplier, order_date, expected_date, status, total_amount)
SELECT 'PO-' || lpad(g::text, 4, '0'),
       (ARRAY['Sri Steels','Metro Metals','Precision Tools Co','PackWell','Hydro Supplies'])[1 + (g % 5)],
       CURRENT_DATE - (60 - g * 2),
       CURRENT_DATE - (60 - g * 2) + 10,
       CASE WHEN g <= 18 THEN 'received' WHEN g <= 24 THEN 'partially_received' WHEN g <= 29 THEN 'open' ELSE 'draft' END,
       25000 + (g * 7919) % 180000
FROM generate_series(1, 30) g;

CREATE TABLE purchase_order_items (
  id                serial PRIMARY KEY,
  po_no             text NOT NULL,
  sku               text NOT NULL,
  quantity          numeric NOT NULL,
  received_quantity numeric NOT NULL
);
INSERT INTO purchase_order_items (po_no, sku, quantity, received_quantity) VALUES
  ('PO-0026', 'RM-001', 600, 0),
  ('PO-0027', 'RM-005', 200, 0),
  ('PO-0028', 'CO-001', 150, 0),
  ('PO-0022', 'RM-003', 300, 120);

CREATE TABLE sales_orders (
  id            serial PRIMARY KEY,
  order_no      text NOT NULL,
  customer_id   integer NOT NULL REFERENCES customer_master(cust_id),
  customer_name text NOT NULL,
  order_date    date NOT NULL,
  status        text NOT NULL,
  total_amount  numeric NOT NULL
);
INSERT INTO sales_orders (order_no, customer_id, customer_name, order_date, status, total_amount)
SELECT 'SO-' || lpad(g::text, 5, '0'),
       c,
       (SELECT cust_name FROM customer_master WHERE cust_id = c),
       CURRENT_DATE - (90 - g),
       CASE WHEN g > 82 THEN 'open' WHEN g > 75 THEN 'confirmed' WHEN g % 17 = 0 THEN 'cancelled' ELSE 'delivered' END,
       40000 + (g * 15485) % 360000
FROM (SELECT g, 1 + ((g * 5) % 11) AS c FROM generate_series(1, 90) g) s;

CREATE TABLE invoices (
  id            serial PRIMARY KEY,
  invoice_no    text NOT NULL,
  customer_id   integer NOT NULL REFERENCES customer_master(cust_id),
  customer_name text NOT NULL,
  invoice_date  date NOT NULL,
  due_date      date NOT NULL,
  amount        numeric NOT NULL,
  paid_amount   numeric NOT NULL,
  status        text NOT NULL
);
INSERT INTO invoices (invoice_no, customer_id, customer_name, invoice_date, due_date, amount, paid_amount, status)
SELECT 'INV-' || lpad(so.id::text, 5, '0'), so.customer_id, so.customer_name,
       so.order_date + 3, so.order_date + 33, so.total_amount,
       CASE WHEN so.id % 4 = 0 THEN 0 WHEN so.id % 7 = 0 THEN round(so.total_amount * 0.4) ELSE so.total_amount END,
       CASE WHEN so.id % 4 = 0 THEN 'unpaid' WHEN so.id % 7 = 0 THEN 'partially_paid' ELSE 'paid' END
FROM sales_orders so WHERE so.status IN ('delivered', 'confirmed');

CREATE TABLE opportunities (
  id             serial PRIMARY KEY,
  title          text NOT NULL,
  customer_name  text NOT NULL,
  stage          text NOT NULL,
  value          numeric NOT NULL,
  probability    integer NOT NULL,
  expected_close date NOT NULL,
  owner          text NOT NULL
);
INSERT INTO opportunities (title, customer_name, stage, value, probability, expected_close, owner)
SELECT (ARRAY['Annual rate contract','New product trial','Spare parts order','Tooling upgrade','Export batch'])[1 + (g % 5)] || ' #' || g,
       (SELECT cust_name FROM customer_master WHERE cust_id = 1 + (g % 12)),
       st, 150000 + (g * 48611) % 1200000,
       CASE st WHEN 'prospecting' THEN 10 WHEN 'qualification' THEN 25 WHEN 'proposal' THEN 50 WHEN 'negotiation' THEN 75 WHEN 'won' THEN 100 ELSE 0 END,
       CURRENT_DATE + (g * 3 - 20),
       (ARRAY['Priya','Arjun','Kiran'])[1 + (g % 3)]
FROM (SELECT g, (ARRAY['prospecting','qualification','proposal','negotiation','won','lost'])[1 + (g % 6)] AS st
      FROM generate_series(1, 24) g) s;

CREATE TABLE leads (
  id             serial PRIMARY KEY,
  name           text NOT NULL,
  company        text NOT NULL,
  source         text NOT NULL,
  status         text NOT NULL,
  owner          text NOT NULL,
  created_at     date NOT NULL,
  next_follow_up date,
  notes          text
);
INSERT INTO leads (name, company, source, status, owner, created_at, next_follow_up, notes)
SELECT 'Contact ' || g,
       (ARRAY['Nova Forgings','Orbit Engineering','Pioneer Pumps','Quantum Gears','Royal Castings','Sigma Auto'])[1 + (g % 6)] || ' ' || g,
       (ARRAY['Website','Trade Show','Referral','Cold Call'])[1 + (g % 4)],
       (ARRAY['new','contacted','qualified','lost','converted'])[1 + (g % 5)],
       (ARRAY['Priya','Arjun','Kiran'])[1 + (g % 3)],
       CURRENT_DATE - (40 - g),
       CASE WHEN g % 5 IN (0, 1, 2) THEN CURRENT_DATE + (g % 7) - 3 END,
       CASE WHEN g % 3 = 0 THEN 'Asked for quotation' WHEN g % 3 = 1 THEN 'Interested in CNC capacity' END
FROM generate_series(1, 20) g;

CREATE TABLE follow_ups (
  id            serial PRIMARY KEY,
  customer_name text NOT NULL,
  subject       text NOT NULL,
  due_date      date NOT NULL,
  status        text NOT NULL,
  owner         text NOT NULL
);
INSERT INTO follow_ups (customer_name, subject, due_date, status, owner)
SELECT (SELECT cust_name FROM customer_master WHERE cust_id = 1 + (g % 12)),
       (ARRAY['Payment reminder','Quotation follow-up','Delivery schedule','Feedback call'])[1 + (g % 4)],
       CURRENT_DATE + (g - 8),
       CASE WHEN g <= 4 THEN 'done' ELSE 'open' END,
       (ARRAY['Priya','Arjun','Kiran'])[1 + (g % 3)]
FROM generate_series(1, 14) g;

RESET search_path;

-- Read-only grant for the runtime role (if present).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_ai_app') THEN
    GRANT USAGE ON SCHEMA sample_erp TO erp_ai_app;
    GRANT SELECT ON ALL TABLES IN SCHEMA sample_erp TO erp_ai_app;
  END IF;
END $$;
