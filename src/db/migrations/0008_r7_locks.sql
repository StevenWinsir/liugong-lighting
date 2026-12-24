-- 已发送的报价、已提交的成果、审核记录不能改（handoff 10.3、10.5、11.4）。
-- 约束放在数据库层，程序写错也改不了。只有触发器，不改变任何已有数据。
CREATE FUNCTION "reject_sent_quote_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION '报价已经发送，不能删除' USING ERRCODE = 'restrict_violation';
	END IF;
	-- 发送之后还会变的只有：状态、答复、PDF、内部备注和时间
	IF (to_jsonb(NEW) - ARRAY['status', 'pdf_file_id', 'internal_note', 'answer_channel', 'answered_by', 'answered_at', 'answer_ip', 'answer_note', 'version', 'updated_at'])
		IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'pdf_file_id', 'internal_note', 'answer_channel', 'answered_by', 'answered_at', 'answer_ip', 'answer_note', 'version', 'updated_at']) THEN
		RAISE EXCEPTION '报价已经发送，不能修改，请新建版本' USING ERRCODE = 'restrict_violation';
	END IF;
	-- 答复只能写一次
	IF OLD.answered_at IS NOT NULL AND
		(NEW.answer_channel, NEW.answered_by, NEW.answered_at, NEW.answer_ip, NEW.answer_note)
		IS DISTINCT FROM (OLD.answer_channel, OLD.answered_by, OLD.answered_at, OLD.answer_ip, OLD.answer_note) THEN
		RAISE EXCEPTION '报价的答复记录不能修改' USING ERRCODE = 'restrict_violation';
	END IF;
	-- PDF 生成之后不能换
	IF OLD.pdf_file_id IS NOT NULL AND NEW.pdf_file_id IS DISTINCT FROM OLD.pdf_file_id THEN
		RAISE EXCEPTION '报价单 PDF 已经生成，不能更换' USING ERRCODE = 'restrict_violation';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "quotes_locked" BEFORE UPDATE OR DELETE ON "quotes" FOR EACH ROW WHEN (OLD.status <> 'draft') EXECUTE FUNCTION "reject_sent_quote_change"();
--> statement-breakpoint
CREATE FUNCTION "reject_sent_quote_item_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF EXISTS (
		SELECT 1 FROM "quotes"
		WHERE "id" IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.quote_id END, CASE WHEN TG_OP <> 'DELETE' THEN NEW.quote_id END)
			AND "status" <> 'draft'
	) THEN
		RAISE EXCEPTION '报价已经发送，不能修改明细，请新建版本' USING ERRCODE = 'restrict_violation';
	END IF;
	RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "quote_items_locked" BEFORE INSERT OR UPDATE OR DELETE ON "quote_items" FOR EACH ROW EXECUTE FUNCTION "reject_sent_quote_item_change"();
--> statement-breakpoint
CREATE FUNCTION "reject_submitted_version_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION '成果版本已经提交，不能修改，请上传新版本' USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "deliverable_versions_locked" BEFORE UPDATE OR DELETE ON "deliverable_versions" FOR EACH ROW WHEN (OLD.submitted_at IS NOT NULL) EXECUTE FUNCTION "reject_submitted_version_change"();
--> statement-breakpoint
CREATE FUNCTION "reject_submitted_file_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF EXISTS (
		SELECT 1 FROM "deliverable_versions"
		WHERE "id" IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.version_id END, CASE WHEN TG_OP <> 'DELETE' THEN NEW.version_id END)
			AND "submitted_at" IS NOT NULL
	) THEN
		RAISE EXCEPTION '成果版本已经提交，不能增减文件，请上传新版本' USING ERRCODE = 'restrict_violation';
	END IF;
	RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "deliverable_files_locked" BEFORE INSERT OR UPDATE OR DELETE ON "deliverable_files" FOR EACH ROW EXECUTE FUNCTION "reject_submitted_file_change"();
--> statement-breakpoint
CREATE TRIGGER "deliverable_reviews_append_only" BEFORE UPDATE OR DELETE ON "deliverable_reviews" FOR EACH ROW EXECUTE FUNCTION "reject_change"();
