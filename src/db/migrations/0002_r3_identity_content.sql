CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"action" varchar(60) NOT NULL,
	"object_type" varchar(40) NOT NULL,
	"object_id" varchar(100),
	"changes" jsonb,
	"ip" varchar(45),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"company" varchar(100),
	"contact_name" varchar(50),
	"contact_phone" varchar(30),
	"customer_type" varchar(20),
	"source" varchar(20) DEFAULT 'website' NOT NULL,
	"city" varchar(50),
	"internal_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "customer_profiles_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "customer_profiles_type_valid" CHECK ("customer_profiles"."customer_type" in ('owner', 'contractor', 'design_firm', 'other')),
	CONSTRAINT "customer_profiles_source_valid" CHECK ("customer_profiles"."source" in ('website', 'referral', 'staff_entry', 'other'))
);
--> statement-breakpoint
CREATE TABLE "document_counters" (
	"prefix" varchar(10) NOT NULL,
	"day" date NOT NULL,
	"last_number" integer NOT NULL,
	CONSTRAINT "document_counters_prefix_day_pk" PRIMARY KEY("prefix","day")
);
--> statement-breakpoint
CREATE TABLE "faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seed_key" varchar(50),
	"question" varchar(200) NOT NULL,
	"answer" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "faqs_seed_key_unique" UNIQUE("seed_key")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" varchar(100) PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(80) NOT NULL,
	"name" varchar(50) NOT NULL,
	"summary" varchar(200) NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"receives" text[] DEFAULT '{}'::text[] NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "services_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" text NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"object_type" varchar(40) NOT NULL,
	"object_id" uuid NOT NULL,
	"from_status" varchar(40),
	"to_status" varchar(40) NOT NULL,
	"reason" varchar(500),
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "two_factors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"failed_verification_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	CONSTRAINT "two_factors_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"email" varchar(254) NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"two_factor_enabled" boolean DEFAULT false NOT NULL,
	"role" varchar(20) DEFAULT 'customer' NOT NULL,
	"disabled_at" timestamp with time zone,
	"login_phone" varchar(20),
	"login_phone_verified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_login_phone_unique" UNIQUE("login_phone"),
	CONSTRAINT "users_email_lowercase" CHECK ("users"."email" = lower(btrim("users"."email"))),
	CONSTRAINT "users_role_valid" CHECK ("users"."role" in ('customer', 'designer', 'admin')),
	CONSTRAINT "users_login_phone_verified" CHECK ("users"."login_phone" is null or "users"."login_phone_verified")
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"deliverable_type" varchar(30) NOT NULL,
	"file_id" uuid,
	"drawing_number" varchar(30),
	"drawing_title" varchar(100),
	"caption" varchar(300),
	"alt_text" varchar(200) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"source" varchar(200) NOT NULL,
	"license_note" varchar(300) NOT NULL,
	"is_ai_generated" boolean DEFAULT false NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_assets_type_valid" CHECK ("work_assets"."deliverable_type" in ('rendering', 'model', 'fixture_layout', 'detail', 'power_control', 'calculation')),
	CONSTRAINT "work_assets_review_complete" CHECK (("work_assets"."reviewed_by" is null) = ("work_assets"."reviewed_at" is null))
);
--> statement-breakpoint
CREATE TABLE "work_authorizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"licensor" varchar(100) NOT NULL,
	"scope" varchar(500) NOT NULL,
	"valid_from" date NOT NULL,
	"valid_until" date,
	"file_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_authorizations_period_valid" CHECK ("work_authorizations"."valid_until" is null or "work_authorizations"."valid_until" >= "work_authorizations"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "work_scores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"rendering" smallint NOT NULL,
	"logic" smallint NOT NULL,
	"drawings" smallint NOT NULL,
	"consistency" smallint NOT NULL,
	"standards" smallint NOT NULL,
	"layout" smallint NOT NULL,
	"legal" smallint NOT NULL,
	"comment" text,
	"reviewer_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_scores_in_range" CHECK (least("work_scores"."rendering", "work_scores"."logic", "work_scores"."drawings", "work_scores"."consistency", "work_scores"."standards", "work_scores"."layout", "work_scores"."legal") >= 0 and greatest("work_scores"."rendering", "work_scores"."logic", "work_scores"."drawings", "work_scores"."consistency", "work_scores"."standards", "work_scores"."layout", "work_scores"."legal") <= 5)
);
--> statement-breakpoint
CREATE TABLE "works" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(80) NOT NULL,
	"title" varchar(80) NOT NULL,
	"type" varchar(20) NOT NULL,
	"building_type" varchar(30) NOT NULL,
	"summary" varchar(200) DEFAULT '' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"design_points" text[] DEFAULT '{}'::text[] NOT NULL,
	"location" varchar(100),
	"year" smallint,
	"client_name" varchar(100),
	"is_published" boolean DEFAULT false NOT NULL,
	"is_featured" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "works_slug_unique" UNIQUE("slug"),
	CONSTRAINT "works_type_valid" CHECK ("works"."type" in ('real_project', 'design_work')),
	CONSTRAINT "works_building_type_valid" CHECK ("works"."building_type" in ('hotel', 'commercial', 'office', 'bridge', 'historic_district', 'cultural', 'other')),
	CONSTRAINT "works_design_work_has_no_client" CHECK ("works"."type" <> 'design_work' or ("works"."location" is null and "works"."year" is null and "works"."client_name" is null))
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "status_history" ADD CONSTRAINT "status_history_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "two_factors" ADD CONSTRAINT "two_factors_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_assets" ADD CONSTRAINT "work_assets_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_assets" ADD CONSTRAINT "work_assets_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_authorizations" ADD CONSTRAINT "work_authorizations_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_scores" ADD CONSTRAINT "work_scores_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_scores" ADD CONSTRAINT "work_scores_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_index" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "audit_logs_created_index" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_index" ON "audit_logs" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_object_index" ON "audit_logs" USING btree ("object_type","object_id","created_at");--> statement-breakpoint
CREATE INDEX "faqs_list_index" ON "faqs" USING btree ("is_published","sort_order");--> statement-breakpoint
CREATE INDEX "rate_limits_expires_index" ON "rate_limits" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "services_list_index" ON "services" USING btree ("is_published","sort_order");--> statement-breakpoint
CREATE INDEX "sessions_user_index" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_index" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "status_history_object_index" ON "status_history" USING btree ("object_type","object_id","created_at");--> statement-breakpoint
CREATE INDEX "status_history_actor_index" ON "status_history" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "users_role_index" ON "users" USING btree ("role");--> statement-breakpoint
CREATE INDEX "verifications_identifier_index" ON "verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "verifications_expires_index" ON "verifications" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "work_assets_work_index" ON "work_assets" USING btree ("work_id","deliverable_type","sort_order");--> statement-breakpoint
CREATE INDEX "work_assets_reviewer_index" ON "work_assets" USING btree ("reviewed_by");--> statement-breakpoint
CREATE INDEX "work_authorizations_work_index" ON "work_authorizations" USING btree ("work_id");--> statement-breakpoint
CREATE INDEX "work_scores_work_index" ON "work_scores" USING btree ("work_id","created_at");--> statement-breakpoint
CREATE INDEX "work_scores_reviewer_index" ON "work_scores" USING btree ("reviewer_id");--> statement-breakpoint
CREATE INDEX "works_list_index" ON "works" USING btree ("is_published","is_featured","sort_order");--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;