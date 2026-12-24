CREATE TABLE "deliverable_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"kind" varchar(10) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deliverable_files_file_id_unique" UNIQUE("file_id"),
	CONSTRAINT "deliverable_files_kind_valid" CHECK ("deliverable_files"."kind" in ('preview', 'final'))
);
--> statement-breakpoint
CREATE TABLE "deliverable_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"conclusion" varchar(20) NOT NULL,
	"channel" varchar(20) NOT NULL,
	"actor_id" uuid NOT NULL,
	"ip" varchar(45) NOT NULL,
	"note" varchar(1000) DEFAULT '' NOT NULL,
	"files" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deliverable_reviews_conclusion_valid" CHECK ("deliverable_reviews"."conclusion" in ('approved', 'changes_requested')),
	CONSTRAINT "deliverable_reviews_channel_valid" CHECK ("deliverable_reviews"."channel" in ('customer', 'offline'))
);
--> statement-breakpoint
CREATE TABLE "deliverable_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deliverable_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"note" varchar(1000) DEFAULT '' NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deliverable_versions_number_unique" UNIQUE("deliverable_id","version_number"),
	CONSTRAINT "deliverable_versions_submitted_complete" CHECK (("deliverable_versions"."submitted_at" is null) = ("deliverable_versions"."submitted_by" is null))
);
--> statement-breakpoint
CREATE TABLE "deliverables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"milestone_id" uuid,
	"type" varchar(30) NOT NULL,
	"name" varchar(100) NOT NULL,
	"status" varchar(20) DEFAULT 'drafting' NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_required" boolean DEFAULT true NOT NULL,
	"included_revisions" integer NOT NULL,
	"granted_revisions" integer DEFAULT 0 NOT NULL,
	"used_revisions" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deliverables_type_valid" CHECK ("deliverables"."type" in ('rendering', 'model', 'fixture_layout', 'detail', 'power_control', 'calculation')),
	CONSTRAINT "deliverables_status_valid" CHECK ("deliverables"."status" in ('drafting', 'in_review', 'changes_requested', 'approved')),
	CONSTRAINT "deliverables_revisions_valid" CHECK ("deliverables"."included_revisions" >= 0 and "deliverables"."granted_revisions" >= 0 and "deliverables"."used_revisions" between 0 and "deliverables"."included_revisions" + "deliverables"."granted_revisions")
);
--> statement-breakpoint
CREATE TABLE "offline_vouchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quote_id" uuid,
	"review_id" uuid,
	"file_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offline_vouchers_file_id_unique" UNIQUE("file_id"),
	CONSTRAINT "offline_vouchers_one_owner" CHECK (num_nonnulls("offline_vouchers"."quote_id", "offline_vouchers"."review_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "project_members" (
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" varchar(20) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_members_project_id_user_id_pk" PRIMARY KEY("project_id","user_id"),
	CONSTRAINT "project_members_role_valid" CHECK ("project_members"."role" in ('lighting', 'modeling', 'drafting', 'commissioning', 'other'))
);
--> statement-breakpoint
CREATE TABLE "project_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"content" text NOT NULL,
	"is_internal" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_milestones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" varchar(60) NOT NULL,
	"planned_on" date,
	"completed_on" date,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" varchar(30) NOT NULL,
	"inquiry_id" uuid NOT NULL,
	"quote_id" uuid NOT NULL,
	"customer_id" uuid,
	"name" varchar(100) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"manager_id" uuid,
	"planned_start_on" date,
	"planned_delivery_on" date,
	"delivered_on" date,
	"paused_days" integer DEFAULT 0 NOT NULL,
	"settlement_note" varchar(500),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "projects_number_unique" UNIQUE("number"),
	CONSTRAINT "projects_quote_id_unique" UNIQUE("quote_id"),
	CONSTRAINT "projects_status_valid" CHECK ("projects"."status" in ('pending', 'in_progress', 'paused', 'delivered', 'completed', 'terminated')),
	CONSTRAINT "projects_settlement_present" CHECK ("projects"."status" not in ('completed', 'terminated') or "projects"."settlement_note" is not null)
);
--> statement-breakpoint
CREATE TABLE "quote_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quote_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" varchar(1000) DEFAULT '' NOT NULL,
	"quantity" numeric(12, 2) NOT NULL,
	"unit" varchar(20) NOT NULL,
	"unit_price" bigint NOT NULL,
	"amount" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quote_items_position_unique" UNIQUE("quote_id","position"),
	CONSTRAINT "quote_items_amount_valid" CHECK ("quote_items"."quantity" > 0 and "quote_items"."unit_price" >= 0 and "quote_items"."amount" = round("quote_items"."quantity" * "quote_items"."unit_price"))
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inquiry_id" uuid NOT NULL,
	"number" varchar(30) NOT NULL,
	"version_number" integer NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"title" varchar(100) NOT NULL,
	"recipient" varchar(100) NOT NULL,
	"subtotal" bigint NOT NULL,
	"discount" bigint NOT NULL,
	"tax_rate" integer,
	"tax" bigint NOT NULL,
	"total" bigint NOT NULL,
	"valid_days" integer NOT NULL,
	"valid_until" date,
	"payment_milestones" jsonb NOT NULL,
	"included_revisions" integer NOT NULL,
	"schedule" varchar(1000) DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"internal_note" varchar(1000) DEFAULT '' NOT NULL,
	"statement_version" varchar(40),
	"statement_text" text,
	"pdf_file_id" uuid,
	"created_by" uuid NOT NULL,
	"sent_by" uuid,
	"sent_at" timestamp with time zone,
	"answer_channel" varchar(20),
	"answered_by" uuid,
	"answered_at" timestamp with time zone,
	"answer_ip" varchar(45),
	"answer_note" varchar(1000),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotes_inquiry_version_unique" UNIQUE("inquiry_id","version_number"),
	CONSTRAINT "quotes_number_version_unique" UNIQUE("number","version_number"),
	CONSTRAINT "quotes_status_valid" CHECK ("quotes"."status" in ('draft', 'sent', 'accepted', 'rejected', 'expired', 'superseded', 'voided')),
	CONSTRAINT "quotes_channel_valid" CHECK ("quotes"."answer_channel" in ('customer', 'offline')),
	CONSTRAINT "quotes_amounts_valid" CHECK ("quotes"."subtotal" >= 0 and "quotes"."discount" between 0 and "quotes"."subtotal" and "quotes"."tax" >= 0 and "quotes"."total" = "quotes"."subtotal" - "quotes"."discount" + "quotes"."tax"),
	CONSTRAINT "quotes_sent_complete" CHECK ("quotes"."status" in ('draft', 'voided') or ("quotes"."tax_rate" is not null and "quotes"."valid_until" is not null and "quotes"."sent_at" is not null and "quotes"."sent_by" is not null and "quotes"."statement_text" is not null and "quotes"."statement_version" is not null)),
	CONSTRAINT "quotes_answer_complete" CHECK ("quotes"."status" not in ('accepted', 'rejected') or ("quotes"."answer_channel" is not null and "quotes"."answered_by" is not null and "quotes"."answered_at" is not null and "quotes"."answer_ip" is not null))
);
--> statement-breakpoint
CREATE TABLE "revision_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"review_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"content" varchar(1000) NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"resolution" varchar(1000),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "revision_comments_position_unique" UNIQUE("review_id","position"),
	CONSTRAINT "revision_comments_resolution_complete" CHECK (("revision_comments"."resolved_at" is null) = ("revision_comments"."resolved_by" is null) and ("revision_comments"."resolved_at" is null) = ("revision_comments"."resolution" is null))
);
--> statement-breakpoint
ALTER TABLE "files" DROP CONSTRAINT "files_scene_valid";--> statement-breakpoint
ALTER TABLE "deliverable_files" ADD CONSTRAINT "deliverable_files_version_id_deliverable_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."deliverable_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverable_files" ADD CONSTRAINT "deliverable_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverable_reviews" ADD CONSTRAINT "deliverable_reviews_version_id_deliverable_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."deliverable_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverable_reviews" ADD CONSTRAINT "deliverable_reviews_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverable_versions" ADD CONSTRAINT "deliverable_versions_deliverable_id_deliverables_id_fk" FOREIGN KEY ("deliverable_id") REFERENCES "public"."deliverables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverable_versions" ADD CONSTRAINT "deliverable_versions_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_milestone_id_project_milestones_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."project_milestones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_vouchers" ADD CONSTRAINT "offline_vouchers_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_vouchers" ADD CONSTRAINT "offline_vouchers_review_id_deliverable_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."deliverable_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_vouchers" ADD CONSTRAINT "offline_vouchers_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_messages" ADD CONSTRAINT "project_messages_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_messages" ADD CONSTRAINT "project_messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_customer_id_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_manager_id_users_id_fk" FOREIGN KEY ("manager_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_pdf_file_id_files_id_fk" FOREIGN KEY ("pdf_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_answered_by_users_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision_comments" ADD CONSTRAINT "revision_comments_review_id_deliverable_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."deliverable_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision_comments" ADD CONSTRAINT "revision_comments_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deliverable_files_version_index" ON "deliverable_files" USING btree ("version_id","created_at");--> statement-breakpoint
CREATE INDEX "deliverable_reviews_version_index" ON "deliverable_reviews" USING btree ("version_id","created_at");--> statement-breakpoint
CREATE INDEX "deliverable_reviews_actor_index" ON "deliverable_reviews" USING btree ("actor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "deliverable_versions_one_draft" ON "deliverable_versions" USING btree ("deliverable_id") WHERE "deliverable_versions"."submitted_at" is null;--> statement-breakpoint
CREATE INDEX "deliverable_versions_submitter_index" ON "deliverable_versions" USING btree ("submitted_by");--> statement-breakpoint
CREATE INDEX "deliverables_project_index" ON "deliverables" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "deliverables_status_index" ON "deliverables" USING btree ("status","status_changed_at");--> statement-breakpoint
CREATE INDEX "deliverables_milestone_index" ON "deliverables" USING btree ("milestone_id");--> statement-breakpoint
CREATE INDEX "offline_vouchers_quote_index" ON "offline_vouchers" USING btree ("quote_id");--> statement-breakpoint
CREATE INDEX "offline_vouchers_review_index" ON "offline_vouchers" USING btree ("review_id");--> statement-breakpoint
CREATE INDEX "project_members_user_index" ON "project_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "project_messages_project_index" ON "project_messages" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "project_messages_author_index" ON "project_messages" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "project_milestones_project_index" ON "project_milestones" USING btree ("project_id","position");--> statement-breakpoint
CREATE INDEX "projects_status_index" ON "projects" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "projects_customer_index" ON "projects" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "projects_manager_index" ON "projects" USING btree ("manager_id","status");--> statement-breakpoint
CREATE INDEX "projects_inquiry_index" ON "projects" USING btree ("inquiry_id");--> statement-breakpoint
CREATE INDEX "projects_delivery_index" ON "projects" USING btree ("status","planned_delivery_on");--> statement-breakpoint
CREATE UNIQUE INDEX "quotes_one_draft" ON "quotes" USING btree ("inquiry_id") WHERE "quotes"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "quotes_one_sent" ON "quotes" USING btree ("inquiry_id") WHERE "quotes"."status" = 'sent';--> statement-breakpoint
CREATE UNIQUE INDEX "quotes_one_accepted" ON "quotes" USING btree ("inquiry_id") WHERE "quotes"."status" = 'accepted';--> statement-breakpoint
CREATE INDEX "quotes_status_index" ON "quotes" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "quotes_valid_until_index" ON "quotes" USING btree ("status","valid_until");--> statement-breakpoint
CREATE INDEX "quotes_pdf_index" ON "quotes" USING btree ("pdf_file_id");--> statement-breakpoint
CREATE INDEX "quotes_created_by_index" ON "quotes" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "quotes_sent_by_index" ON "quotes" USING btree ("sent_by");--> statement-breakpoint
CREATE INDEX "quotes_answered_by_index" ON "quotes" USING btree ("answered_by");--> statement-breakpoint
CREATE INDEX "revision_comments_resolver_index" ON "revision_comments" USING btree ("resolved_by");--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_scene_valid" CHECK ("files"."scene" in ('inquiryAttachment', 'deliverablePreview', 'deliverableFinal', 'workAsset', 'workDrawing', 'workBrochure', 'contractVoucher', 'quotePdf'));