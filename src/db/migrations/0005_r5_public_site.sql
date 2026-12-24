ALTER TABLE "files" DROP CONSTRAINT "files_scene_valid";--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "suitable_for" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "materials" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "duration" varchar(300) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_assets" ADD COLUMN "placement" varchar(20);--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "scale" varchar(200) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "facade_materials" varchar(200) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "design_scope" varchar(200) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "color_temperature" varchar(100) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "scenes" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "deliverable_list" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "brochure_file_id" uuid;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "previous_slugs" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "works" ADD CONSTRAINT "works_brochure_file_id_files_id_fk" FOREIGN KEY ("brochure_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "work_assets_placement_unique" ON "work_assets" USING btree ("work_id","placement");--> statement-breakpoint
CREATE INDEX "works_brochure_index" ON "works" USING btree ("brochure_file_id");--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_scene_valid" CHECK ("files"."scene" in ('inquiryAttachment', 'deliverablePreview', 'deliverableFinal', 'workAsset', 'workDrawing', 'workBrochure', 'contractVoucher'));--> statement-breakpoint
ALTER TABLE "work_assets" ADD CONSTRAINT "work_assets_placement_valid" CHECK ("work_assets"."placement" in ('cover', 'cover_day', 'home_hero'));--> statement-breakpoint
ALTER TABLE "work_assets" ADD CONSTRAINT "work_assets_placement_is_rendering" CHECK ("work_assets"."placement" is null or "work_assets"."deliverable_type" = 'rendering');