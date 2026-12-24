-- 后台按关键字模糊搜索询单用的三元组索引（handoff 11.5）。PostgreSQL 自带，库的所有者即可启用
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE TABLE "inquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" varchar(30) NOT NULL,
	"customer_id" uuid,
	"contact_name" varchar(50) NOT NULL,
	"email" varchar(254),
	"phone" varchar(30) NOT NULL,
	"project_name" varchar(100),
	"building_type" varchar(30) NOT NULL,
	"city" varchar(50) NOT NULL,
	"height" varchar(30),
	"area" varchar(30),
	"budget_range" varchar(30),
	"expected_date" date,
	"description" text DEFAULT '' NOT NULL,
	"status" varchar(20) DEFAULT 'new' NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"missing_info" varchar(500),
	"close_reason" varchar(30),
	"assignee_id" uuid,
	"next_follow_up_on" date,
	"source_page" varchar(200),
	"entered_by" uuid,
	"submission_key" uuid NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "inquiries_number_unique" UNIQUE("number"),
	CONSTRAINT "inquiries_submission_key_unique" UNIQUE("submission_key"),
	CONSTRAINT "inquiries_email_lowercase" CHECK ("inquiries"."email" = lower(btrim("inquiries"."email"))),
	CONSTRAINT "inquiries_building_type_valid" CHECK ("inquiries"."building_type" in ('hotel', 'commercial', 'office', 'bridge', 'historic_district', 'cultural', 'other')),
	CONSTRAINT "inquiries_height_valid" CHECK ("inquiries"."height" in ('under_24m', 'from_24m_to_50m', 'from_50m_to_100m', 'over_100m', 'unknown')),
	CONSTRAINT "inquiries_area_valid" CHECK ("inquiries"."area" in ('under_5k', 'from_5k_to_20k', 'from_20k_to_50k', 'over_50k', 'unknown')),
	CONSTRAINT "inquiries_budget_valid" CHECK ("inquiries"."budget_range" in ('under_10k', 'from_10k_to_50k', 'from_50k_to_200k', 'over_200k', 'undecided')),
	CONSTRAINT "inquiries_status_valid" CHECK ("inquiries"."status" in ('new', 'evaluating', 'awaiting_info', 'quoted', 'won', 'closed', 'invalid')),
	CONSTRAINT "inquiries_missing_info_present" CHECK ("inquiries"."status" <> 'awaiting_info' or "inquiries"."missing_info" is not null),
	CONSTRAINT "inquiries_close_reason_present" CHECK (("inquiries"."status" in ('closed', 'invalid')) = ("inquiries"."close_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "inquiry_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inquiry_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"category" varchar(20) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inquiry_attachments_file_id_unique" UNIQUE("file_id"),
	CONSTRAINT "inquiry_attachments_category_valid" CHECK ("inquiry_attachments"."category" in ('site_photo', 'drawing', 'reference', 'other'))
);
--> statement-breakpoint
CREATE TABLE "inquiry_follow_ups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inquiry_id" uuid NOT NULL,
	"method" varchar(20) NOT NULL,
	"content" varchar(2000) NOT NULL,
	"next_follow_up_on" date,
	"created_by" uuid NOT NULL,
	"statement_version" varchar(40),
	"statement_text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inquiry_follow_ups_method_valid" CHECK ("inquiry_follow_ups"."method" in ('phone', 'wechat', 'email', 'meeting', 'other', 'statement')),
	CONSTRAINT "inquiry_follow_ups_statement_complete" CHECK (("inquiry_follow_ups"."method" = 'statement') = ("inquiry_follow_ups"."statement_version" is not null and "inquiry_follow_ups"."statement_text" is not null))
);
--> statement-breakpoint
CREATE TABLE "inquiry_services" (
	"inquiry_id" uuid NOT NULL,
	"service_type" varchar(40) NOT NULL,
	CONSTRAINT "inquiry_services_inquiry_id_service_type_pk" PRIMARY KEY("inquiry_id","service_type"),
	CONSTRAINT "inquiry_services_type_valid" CHECK ("inquiry_services"."service_type" in ('concept_rendering', 'modeling', 'construction_drawing', 'calculation_commissioning'))
);
--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "file_id" uuid;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry_attachments" ADD CONSTRAINT "inquiry_attachments_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry_attachments" ADD CONSTRAINT "inquiry_attachments_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry_follow_ups" ADD CONSTRAINT "inquiry_follow_ups_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry_follow_ups" ADD CONSTRAINT "inquiry_follow_ups_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry_services" ADD CONSTRAINT "inquiry_services_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inquiries_created_index" ON "inquiries" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "inquiries_status_index" ON "inquiries" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "inquiries_assignee_index" ON "inquiries" USING btree ("assignee_id","status","created_at");--> statement-breakpoint
CREATE INDEX "inquiries_customer_index" ON "inquiries" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "inquiries_email_index" ON "inquiries" USING btree ("email","created_at");--> statement-breakpoint
CREATE INDEX "inquiries_follow_up_index" ON "inquiries" USING btree ("next_follow_up_on");--> statement-breakpoint
CREATE INDEX "inquiries_entered_by_index" ON "inquiries" USING btree ("entered_by");--> statement-breakpoint
CREATE INDEX "inquiries_content_index" ON "inquiries" USING btree ("content_hash","created_at");--> statement-breakpoint
CREATE INDEX "inquiries_search_index" ON "inquiries" USING gin ("number" gin_trgm_ops,"project_name" gin_trgm_ops,"contact_name" gin_trgm_ops,"city" gin_trgm_ops,"phone" gin_trgm_ops,"email" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "inquiry_attachments_inquiry_index" ON "inquiry_attachments" USING btree ("inquiry_id","created_at");--> statement-breakpoint
CREATE INDEX "inquiry_follow_ups_inquiry_index" ON "inquiry_follow_ups" USING btree ("inquiry_id","created_at");--> statement-breakpoint
CREATE INDEX "inquiry_follow_ups_author_index" ON "inquiry_follow_ups" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "inquiry_services_type_index" ON "inquiry_services" USING btree ("service_type");--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_settings_file_index" ON "site_settings" USING btree ("file_id");