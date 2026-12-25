-- 性能测试数据（R8-09）：1 万客户、3 万询单、5 千项目，时间分布在近三年。只在 _test 结尾的库执行，见 seed.ts。
select setseed(0.42);

create temp table staff as
  select id, row_number() over (order by email) as n from users where role in ('designer', 'admin');

insert into users (email, name, role, email_verified, created_at)
select 'customer' || n || '@example.com', '客户' || n, 'customer', true, now() - random() * interval '1000 days'
from generate_series(1, 10000) n;
insert into customer_profiles (user_id, company, contact_name, contact_phone, customer_type, source, city, created_at)
select id, '某某置业第' || regexp_replace(email, '\D', '', 'g') || '分公司', name, '138' || lpad((random() * 99999999)::int::text, 8, '0'),
  (array['owner', 'contractor', 'design_firm', 'other'])[1 + (random() * 3)::int],
  (array['website', 'referral', 'staff_entry'])[1 + (random() * 2)::int],
  (array['杭州', '绍兴', '宁波', '上海', '苏州', '南京'])[1 + (random() * 5)::int], created_at
from users where email like 'customer%@example.com';

create temp table customers as
  select id, email, name, row_number() over () as n from users where email like 'customer%@example.com';

-- 前 9000 条走到报价，其中 5000 条成交；其余为各种状态
create temp table plan as
select n, gen_random_uuid() as id, 1 + (random() * 9999)::int as customer, now() - random() * interval '1000 days' as at,
  case when n <= 5000 then 'won' when n <= 7500 then 'closed' when n <= 9000 then 'quoted'
    when n <= 9400 then 'new' when n <= 10000 then 'evaluating' when n <= 10300 then 'awaiting_info'
    when n <= 27000 then 'closed' else 'invalid' end as status
from generate_series(1, 30000) n;

insert into inquiries (id, number, customer_id, contact_name, email, phone, project_name, building_type, city, height, area,
  budget_range, description, status, status_changed_at, missing_info, close_reason, assignee_id, next_follow_up_on,
  source_page, submission_key, content_hash, created_at, updated_at)
select p.id, 'XD' || to_char(p.at, 'YYYYMMDD') || lpad(p.n::text, 5, '0'), c.id, c.name, c.email,
  '139' || lpad((random() * 99999999)::int::text, 8, '0'),
  (array['某某大桥', '某某大酒店', '某某中心', '某某古街', '某某文化馆'])[1 + (random() * 4)::int] || p.n || '期泛光照明',
  (array['hotel', 'commercial', 'office', 'bridge', 'historic_district', 'cultural', 'other'])[1 + (random() * 6)::int],
  (array['杭州', '绍兴', '宁波', '上海', '苏州', '南京'])[1 + (random() * 5)::int], 'unknown', 'unknown', 'undecided',
  repeat('希望突出建筑轮廓，控制眩光，灯具不影响白天立面。', 4), p.status, p.at + interval '3 days',
  case when p.status = 'awaiting_info' then '立面图' end,
  case p.status when 'closed' then 'price' when 'invalid' then 'spam' end,
  case when p.status not in ('new', 'invalid') then s.id end,
  case when p.status in ('evaluating', 'awaiting_info', 'quoted') then current_date + (random() * 20)::int - 10 end,
  '/works', gen_random_uuid(), md5(p.id::text), p.at, p.at
from plan p join customers c on c.n = p.customer
join staff s on s.n = 1 + p.n % (select count(*) from staff);
insert into inquiry_services (inquiry_id, service_type)
select id, service from plan cross join unnest(array['concept_rendering', 'construction_drawing']) service;
insert into inquiry_follow_ups (inquiry_id, method, content, created_by, created_at)
select p.id, 'phone', '电话沟通了灯具选型和预算，客户希望下周给方案。', s.id, p.at + g * interval '1 day'
from plan p cross join generate_series(1, 2) g join staff s on s.n = 1 + p.n % (select count(*) from staff)
where p.status not in ('new', 'invalid');

-- 报价：每条一版，三分之一多一版旧的
create temp table quote_plan as
select gen_random_uuid() as id, p.id as inquiry_id, p.n, v.version, p.at, p.status as inquiry_status,
  case when v.version < v.last then 'superseded' when p.status = 'won' then 'accepted' when p.status = 'closed' then 'rejected' else 'sent' end as status,
  (1000 + (random() * 90000)::int) * 100::bigint as unit
from plan p cross join lateral (select g as version, case when p.n % 3 = 0 then 2 else 1 end as last
  from generate_series(1, case when p.n % 3 = 0 then 2 else 1 end) g) v
where p.n <= 9000;
insert into quotes (id, inquiry_id, number, version_number, status, title, recipient, subtotal, discount, tax_rate, tax, total,
  valid_days, valid_until, payment_milestones, included_revisions, statement_version, statement_text, created_by, sent_by, sent_at,
  answer_channel, answered_by, answered_at, answer_ip, created_at)
select q.id, q.inquiry_id, 'BJ' || to_char(q.at, 'YYYYMMDD') || lpad(q.n::text, 5, '0'), q.version, q.status, i.project_name,
  p.company, q.unit * 3, 0, 600, round(q.unit * 3 * 0.06), q.unit * 3 + round(q.unit * 3 * 0.06), 15,
  (q.at + interval '20 days')::date, '[{"name":"签约","percent":40},{"name":"方案确认","percent":30},{"name":"交付前","percent":30}]',
  3, 'v1', '作品说明', i.assignee_id, i.assignee_id, q.at + interval '5 days',
  case when q.status in ('accepted', 'rejected') then 'customer' end,
  case when q.status in ('accepted', 'rejected') then i.customer_id end,
  case when q.status in ('accepted', 'rejected') then q.at + interval '9 days' end,
  case when q.status in ('accepted', 'rejected') then '203.0.113.1' end, q.at + interval '4 days'
from quote_plan q join inquiries i on i.id = q.inquiry_id join customer_profiles p on p.user_id = i.customer_id;
-- 已发送的报价不能改明细，造数时临时停用这条触发器
alter table quote_items disable trigger quote_items_locked;
insert into quote_items (quote_id, position, name, quantity, unit, unit_price, amount)
select id, g, '分项' || g, 1, '项', unit, unit from quote_plan cross join generate_series(1, 3) g;
set constraints all immediate;
alter table quote_items enable trigger quote_items_locked;
set constraints all deferred;

-- 项目、成员、里程碑、成果、留言
create temp table project_plan as
select gen_random_uuid() as id, q.id as quote_id, q.inquiry_id, q.n, q.at + interval '10 days' as at, q.unit * 3 + round(q.unit * 3 * 0.06)::bigint as total,
  case when q.n <= 4200 then 'completed' when q.n <= 4350 then 'terminated' when q.n <= 4500 then 'delivered'
    when q.n <= 4900 then 'in_progress' when q.n <= 4940 then 'paused' else 'pending' end as status
from quote_plan q where q.status = 'accepted';
insert into projects (id, number, inquiry_id, quote_id, customer_id, name, status, status_changed_at, manager_id, planned_start_on,
  planned_delivery_on, settlement_note, created_at)
select p.id, 'XM' || to_char(p.at, 'YYYYMMDD') || lpad(p.n::text, 5, '0'), p.inquiry_id, p.quote_id, i.customer_id, i.project_name, p.status,
  p.at + interval '30 days', i.assignee_id, p.at::date, case when p.status in ('in_progress', 'pending') then current_date + (random() * 60)::int - 10 else (p.at + interval '40 days')::date end,
  case when p.status in ('completed', 'terminated') then '已处理' end, p.at
from project_plan p join inquiries i on i.id = p.inquiry_id;
insert into project_members (project_id, user_id, role)
select id, manager_id, 'lighting' from projects;
insert into project_milestones (project_id, name, planned_on, position)
select p.id, m.name, p.planned_delivery_on, m.n from projects p cross join unnest(array['方案', '深化', '交付']) with ordinality m(name, n);
insert into deliverables (project_id, type, name, status, included_revisions, created_at)
select id, (array['rendering', 'fixture_layout', 'detail', 'calculation'])[g], '成果' || g,
  case when status in ('completed', 'delivered') then 'approved' when g = 1 then 'in_review' else 'drafting' end, 3, created_at + g * interval '1 day'
from projects cross join generate_series(1, 4) g;
insert into deliverable_versions (deliverable_id, version_number, note, submitted_by, submitted_at)
select d.id, 1, '第一稿', p.manager_id, d.created_at + interval '5 days'
from deliverables d join projects p on p.id = d.project_id where d.status <> 'drafting';
insert into project_messages (project_id, author_id, content, is_internal, created_at)
select p.id, case when g % 2 = 0 then p.customer_id else p.manager_id end, '第 ' || g || ' 条：东立面的色温请再确认一下。', g % 5 = 1, p.created_at + g * interval '6 hours'
from projects p cross join generate_series(1, 8) g;

-- 合同、三个收款节点、到账。完结的全部收齐，进行中的收了首款
insert into contracts (project_id, number, amount, signed_on, created_by, created_at)
select p.id, 'HT' || to_char(p.at, 'YYYYMMDD') || lpad(p.n::text, 5, '0'), p.total, p.at::date, r.manager_id, p.at
from project_plan p join projects r on r.id = p.id where p.status <> 'pending';
insert into payment_plans (contract_id, position, name, amount, due_on)
select c.id, g, (array['签约', '方案确认', '交付前'])[g],
  case g when 1 then c.amount * 4 / 10 when 2 then c.amount * 3 / 10 else c.amount - c.amount * 4 / 10 - c.amount * 3 / 10 end,
  (c.created_at + g * interval '25 days')::date
from contracts c cross join generate_series(1, 3) g;
insert into payment_records (plan_id, amount, received_on, payer, recorded_by, created_at)
select l.id, l.amount, least(l.due_on, current_date), '某某置业', c.created_by, c.created_at + l.position * interval '25 days'
from payment_plans l join contracts c on c.id = l.contract_id join projects p on p.id = c.project_id
where p.status in ('completed', 'delivered') or l.position = 1;

-- 文件、审计、状态历史、通知
insert into files (bucket, object_key, original_name, extension, size, scene, status, uploaded_by, owner_type, owner_id, created_at)
select 'private', 'perf/' || p.id || '-' || g, '现场' || g || '.jpg', 'jpg', 2000000, 'inquiryAttachment', 'available', i.customer_id, 'inquiry', p.id, p.at
from plan p join inquiries i on i.id = p.id cross join generate_series(1, 2) g where p.n <= 15000;
insert into inquiry_attachments (inquiry_id, file_id, category, created_at)
select owner_id, id, 'site_photo', created_at from files where object_key like 'perf/%';
insert into audit_logs (actor_id, action, object_type, object_id, changes, ip, created_at)
select i.assignee_id, 'inquiry.updated', 'inquiry', i.id::text, '{"city": {"from": "杭州", "to": "绍兴"}}', '203.0.113.' || (g % 250), i.created_at + g * interval '1 hour'
from inquiries i cross join generate_series(1, 4) g;
insert into status_history (object_type, object_id, from_status, to_status, actor_id, created_at)
select 'inquiry', id, 'new', 'evaluating', assignee_id, created_at from inquiries where status <> 'new'
union all select 'project', id, null, 'pending', manager_id, created_at from projects;
insert into notifications (recipient_id, type, title, body, href, read_at, event_key, created_at)
select s.id, 'inquirySubmitted', '收到新需求', i.number, '/admin/inquiries/' || i.id, case when i.created_at < now() - interval '20 days' then i.created_at end, 'perf:' || i.id, i.created_at
from inquiries i join staff s on s.n <= 3;
insert into notification_deliveries (channel, recipient, recipient_id, template, params, status, attempts, sent_at, idempotency_key, created_at)
select 'email', i.email, i.customer_id, 'inquirySubmitted', jsonb_build_object('number', i.number, 'summary', '已收到'), 'sent', 1, i.created_at, 'perf:' || i.id, i.created_at from inquiries i;
analyze;
