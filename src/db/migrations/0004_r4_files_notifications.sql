CREATE TABLE "download_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"file_id" uuid,
	"file_name" varchar(255) NOT NULL,
	"user_id" uuid,
	"ip" varchar(45) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file_derivatives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"file_id" uuid NOT NULL,
	"variant" varchar(20) NOT NULL,
	"bucket" varchar(10) NOT NULL,
	"object_key" varchar(200) NOT NULL,
	"width" integer,
	"height" integer,
	"size" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "file_derivatives_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "file_derivatives_variant_unique" UNIQUE("file_id","variant"),
	CONSTRAINT "file_derivatives_bucket_valid" CHECK ("file_derivatives"."bucket" in ('public', 'private'))
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bucket" varchar(10) NOT NULL,
	"object_key" varchar(200) NOT NULL,
	"original_name" varchar(255) NOT NULL,
	"extension" varchar(10) NOT NULL,
	"size" bigint NOT NULL,
	"checksum" varchar(20),
	"scene" varchar(30) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"uploaded_by" uuid,
	"owner_type" varchar(40) NOT NULL,
	"owner_id" uuid NOT NULL,
	"client_modified_at" timestamp with time zone,
	"reject_reason" varchar(200),
	"width" integer,
	"height" integer,
	"placeholder" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "files_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "files_bucket_valid" CHECK ("files"."bucket" in ('public', 'private')),
	CONSTRAINT "files_scene_valid" CHECK ("files"."scene" in ('inquiryAttachment', 'deliverablePreview', 'deliverableFinal', 'workAsset', 'contractVoucher')),
	CONSTRAINT "files_status_valid" CHECK ("files"."status" in ('pending', 'verifying', 'available', 'rejected', 'discarded')),
	CONSTRAINT "files_size_positive" CHECK ("files"."size" > 0),
	CONSTRAINT "files_reject_reason" CHECK ("files"."status" <> 'rejected' or "files"."reject_reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "notification_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel" varchar(20) NOT NULL,
	"recipient" varchar(254) NOT NULL,
	"recipient_id" uuid,
	"template" varchar(40) NOT NULL,
	"params" jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"receipt" varchar(300),
	"error_reason" varchar(500),
	"idempotency_key" varchar(400) NOT NULL,
	"merge_key" varchar(100),
	"merged_keys" text[] DEFAULT '{}'::text[] NOT NULL,
	"send_after" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_deliveries_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "notification_deliveries_channel_valid" CHECK ("notification_deliveries"."channel" in ('email', 'wecom', 'wecomOps', 'sms')),
	CONSTRAINT "notification_deliveries_status_valid" CHECK ("notification_deliveries"."status" in ('pending', 'sending', 'sent', 'failed', 'uncertain')),
	CONSTRAINT "notification_deliveries_sent_complete" CHECK (("notification_deliveries"."status" = 'sent') = ("notification_deliveries"."sent_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" uuid NOT NULL,
	"type" varchar(40) NOT NULL,
	"title" varchar(100) NOT NULL,
	"body" varchar(500) NOT NULL,
	"href" varchar(200),
	"read_at" timestamp with time zone,
	"event_key" varchar(150) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_event_unique" UNIQUE("recipient_id","event_key")
);
--> statement-breakpoint
ALTER TABLE "download_logs" ADD CONSTRAINT "download_logs_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "download_logs" ADD CONSTRAINT "download_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_derivatives" ADD CONSTRAINT "file_derivatives_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_recipient_id_users_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_id_users_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "download_logs_file_index" ON "download_logs" USING btree ("file_id","created_at");--> statement-breakpoint
CREATE INDEX "download_logs_user_index" ON "download_logs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "files_owner_index" ON "files" USING btree ("owner_type","owner_id","scene");--> statement-breakpoint
CREATE INDEX "files_uploader_index" ON "files" USING btree ("uploaded_by","status");--> statement-breakpoint
CREATE INDEX "files_status_index" ON "files" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "files_created_index" ON "files" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "files_deleted_index" ON "files" USING btree ("deleted_at") WHERE "files"."deleted_at" is not null;--> statement-breakpoint
CREATE INDEX "notification_deliveries_status_index" ON "notification_deliveries" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "notification_deliveries_recipient_index" ON "notification_deliveries" USING btree ("channel","recipient","created_at");--> statement-breakpoint
CREATE INDEX "notification_deliveries_recipient_id_index" ON "notification_deliveries" USING btree ("recipient_id");--> statement-breakpoint
CREATE INDEX "notification_deliveries_merge_index" ON "notification_deliveries" USING btree ("merge_key","recipient","send_after");--> statement-breakpoint
CREATE INDEX "notifications_unread_index" ON "notifications" USING btree ("recipient_id","read_at","created_at");--> statement-breakpoint
CREATE INDEX "notifications_list_index" ON "notifications" USING btree ("recipient_id","created_at");--> statement-breakpoint
ALTER TABLE "work_assets" ADD CONSTRAINT "work_assets_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_authorizations" ADD CONSTRAINT "work_authorizations_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_assets_file_index" ON "work_assets" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "work_authorizations_file_index" ON "work_authorizations" USING btree ("file_id");