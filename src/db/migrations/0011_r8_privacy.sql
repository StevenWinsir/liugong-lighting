-- 去除个人信息时，允许把状态历史里的说明换成固定的占位文字（R8-07）。
-- 客户补充资料的原话会写进说明，不清掉就没有真正去标识。
-- 其他内容仍然只增不改：改成别的文字、改状态或操作人、删除，都会被拒绝。审计日志不受影响，仍然完全不能改。
CREATE FUNCTION "reject_history_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'UPDATE' AND OLD.reason IS NOT NULL AND NEW.reason = '已去除个人信息'
		AND (to_jsonb(NEW) - 'reason') = (to_jsonb(OLD) - 'reason') THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION '% 只允许新增，不能修改或删除', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
DROP TRIGGER "status_history_append_only" ON "status_history";
--> statement-breakpoint
CREATE TRIGGER "status_history_append_only" BEFORE UPDATE OR DELETE ON "status_history" FOR EACH ROW EXECUTE FUNCTION "reject_history_change"();
