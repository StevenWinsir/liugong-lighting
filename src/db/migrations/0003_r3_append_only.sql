-- 审计日志和状态历史只增不改（handoff 11.1）。约束放在数据库层，程序写错也改不了。
CREATE FUNCTION "reject_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION '% 只允许新增，不能修改或删除', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION "reject_change"();
--> statement-breakpoint
CREATE TRIGGER "status_history_append_only" BEFORE UPDATE OR DELETE ON "status_history" FOR EACH ROW EXECUTE FUNCTION "reject_change"();
