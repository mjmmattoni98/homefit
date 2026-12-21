ALTER TABLE "daily_goal" ADD COLUMN "tracks_speed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "daily_goal"
SET "tracks_speed" = true
WHERE "unit" = 'minutes'
	AND lower(btrim("name")) IN ('walking pad', 'cinta de andar');--> statement-breakpoint
ALTER TABLE "daily_goal_entry" ADD COLUMN "speed_tenths" integer;--> statement-breakpoint
CREATE INDEX "daily_goal_entry_user_goal_speed_idx" ON "daily_goal_entry" USING btree ("user_id","goal_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "daily_goal_entry"."speed_tenths" is not null;--> statement-breakpoint
ALTER TABLE "daily_goal_entry" ADD CONSTRAINT "daily_goal_entry_speed_tenths" CHECK ("daily_goal_entry"."speed_tenths" is null or "daily_goal_entry"."speed_tenths" between 1 and 200);