-- 合同、收款的一致性，以及到期去除个人信息（handoff 11.4、R8-01、R8-02、R8-07）。
-- 约束放在数据库层，程序写错也改不了。只有函数和触发器，不改变任何已有数据。

-- 收款登记和凭证只增不改，录错只能冲销后重录。reject_change 在 0003 建立。
CREATE TRIGGER "payment_records_append_only" BEFORE UPDATE OR DELETE ON "payment_records" FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "payment_vouchers_append_only" BEFORE UPDATE OR DELETE ON "payment_vouchers" FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
-- 事务提交时核对：各收款节点的合计等于合同金额，每个节点的实收在 0 和应收之间。
-- 推迟到提交时，是因为一次保存要改合同和多个节点，中途必然不相等。
CREATE FUNCTION "check_contract_balance"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	target uuid;
	expected bigint;
	planned bigint;
BEGIN
	IF TG_TABLE_NAME = 'contracts' THEN
		target := NEW.id;
	ELSIF TG_OP = 'DELETE' THEN
		target := OLD.contract_id;
	ELSE
		target := NEW.contract_id;
	END IF;
	SELECT "amount" INTO expected FROM "contracts" WHERE "id" = target;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	SELECT coalesce(sum("amount"), 0) INTO planned FROM "payment_plans" WHERE "contract_id" = target;
	IF planned <> expected THEN
		RAISE EXCEPTION '收款节点合计 % 与合同金额 % 不一致', planned, expected USING ERRCODE = 'check_violation';
	END IF;
	IF EXISTS (
		SELECT 1 FROM "payment_plans" p
		WHERE p."contract_id" = target
			AND p."amount" < (SELECT coalesce(sum(r."amount"), 0) FROM "payment_records" r WHERE r."plan_id" = p."id")
	) THEN
		RAISE EXCEPTION '收款节点的应收金额不能小于已收金额' USING ERRCODE = 'check_violation';
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "contracts_balanced" AFTER INSERT OR UPDATE ON "contracts" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "check_contract_balance"();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "payment_plans_balanced" AFTER INSERT OR UPDATE OR DELETE ON "payment_plans" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "check_contract_balance"();
--> statement-breakpoint
-- 写入收款时核对：冲销必须和原记录同一节点、金额正好相反，且不能冲销一条冲销；合计不能为负，也不能超过应收。
-- 先锁住节点，两个人同时登记时排队，后到的看得到前一笔。
CREATE FUNCTION "check_payment_record"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	due bigint;
	received bigint;
	origin record;
BEGIN
	SELECT "amount" INTO due FROM "payment_plans" WHERE "id" = NEW.plan_id FOR UPDATE;
	IF NEW.reverses_id IS NOT NULL THEN
		SELECT "plan_id", "amount" INTO origin FROM "payment_records" WHERE "id" = NEW.reverses_id;
		IF origin.plan_id IS DISTINCT FROM NEW.plan_id OR origin.amount IS DISTINCT FROM -NEW.amount THEN
			RAISE EXCEPTION '冲销必须与原收款同一节点、金额相反' USING ERRCODE = 'check_violation';
		END IF;
	END IF;
	SELECT coalesce(sum("amount"), 0) + NEW.amount INTO received FROM "payment_records" WHERE "plan_id" = NEW.plan_id;
	IF received < 0 OR received > due THEN
		RAISE EXCEPTION '实收合计 % 超出范围，应收为 %', received, due USING ERRCODE = 'check_violation';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "payment_records_balanced" BEFORE INSERT ON "payment_records" FOR EACH ROW EXECUTE FUNCTION "check_payment_record"();
--> statement-breakpoint
-- 已发送报价的锁定规则（0008）只放开一处：没有成交的报价去除个人信息时，
-- 客户名称可以改成固定的占位文字，PDF 可以解除关联，随后由清理任务删除。其他内容仍然不能改。
CREATE OR REPLACE FUNCTION "reject_sent_quote_change"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	anonymizing boolean;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION '报价已经发送，不能删除' USING ERRCODE = 'restrict_violation';
	END IF;
	anonymizing := OLD.status <> 'accepted' AND NEW.status = OLD.status AND NEW.recipient = '已去除个人信息';
	-- 发送之后还会变的只有：状态、答复、PDF、内部备注和时间
	IF (to_jsonb(NEW) - ARRAY['status', 'pdf_file_id', 'internal_note', 'answer_channel', 'answered_by', 'answered_at', 'answer_ip', 'answer_note', 'version', 'updated_at'] - CASE WHEN anonymizing THEN ARRAY['recipient', 'title'] ELSE ARRAY[]::text[] END)
		IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'pdf_file_id', 'internal_note', 'answer_channel', 'answered_by', 'answered_at', 'answer_ip', 'answer_note', 'version', 'updated_at'] - CASE WHEN anonymizing THEN ARRAY['recipient', 'title'] ELSE ARRAY[]::text[] END) THEN
		RAISE EXCEPTION '报价已经发送，不能修改，请新建版本' USING ERRCODE = 'restrict_violation';
	END IF;
	-- 答复只能写一次；去除个人信息时只能清掉说明
	IF OLD.answered_at IS NOT NULL AND
		(NEW.answer_channel, NEW.answered_by, NEW.answered_at, NEW.answer_ip, CASE WHEN anonymizing THEN OLD.answer_note ELSE NEW.answer_note END)
		IS DISTINCT FROM (OLD.answer_channel, OLD.answered_by, OLD.answered_at, OLD.answer_ip, OLD.answer_note) THEN
		RAISE EXCEPTION '报价的答复记录不能修改' USING ERRCODE = 'restrict_violation';
	END IF;
	-- PDF 生成之后不能换
	IF OLD.pdf_file_id IS NOT NULL AND NEW.pdf_file_id IS DISTINCT FROM OLD.pdf_file_id AND NOT (anonymizing AND NEW.pdf_file_id IS NULL) THEN
		RAISE EXCEPTION '报价单 PDF 已经生成，不能更换' USING ERRCODE = 'restrict_violation';
	END IF;
	RETURN NEW;
END;
$$;
