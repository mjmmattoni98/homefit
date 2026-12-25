DROP INDEX "ai_insight_user_kind_created_idx";--> statement-breakpoint
ALTER TABLE "google_health_oauth_state" DROP COLUMN "return_path";--> statement-breakpoint
ALTER TABLE "health_data_point" DROP COLUMN "provider";--> statement-breakpoint
ALTER TABLE "health_data_point" DROP COLUMN "last_seen_sync_id";