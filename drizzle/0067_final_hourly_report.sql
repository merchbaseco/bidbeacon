CREATE TABLE "final_hourly_report" (
	"account_id" text NOT NULL,
	"bucket_date" date NOT NULL,
	"report_created_at" timestamp with time zone NOT NULL,
	"loaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "final_hourly_report_account_id_bucket_date_pk" PRIMARY KEY("account_id","bucket_date")
);
--> statement-breakpoint
-- Backfill from the hourly report metadata still on hand (the last 14 account-local dates): a processed,
-- error-free hourly target report created at or after local T+7. Time zones mirror src/utils/timezones.ts.
INSERT INTO "final_hourly_report" ("account_id", "bucket_date", "report_created_at")
SELECT m."account_id", (m."period_start" AT TIME ZONE tz."name")::date, m."last_report_created_at"
FROM "report_dataset_metadata" m
CROSS JOIN LATERAL (
	SELECT CASE m."country_code"
		WHEN 'US' THEN 'America/Los_Angeles'
		WHEN 'MX' THEN 'America/Los_Angeles'
		WHEN 'CA' THEN 'America/Los_Angeles'
		WHEN 'DE' THEN 'Europe/London'
		WHEN 'ES' THEN 'Europe/London'
		WHEN 'FR' THEN 'Europe/London'
		WHEN 'IT' THEN 'Europe/London'
		WHEN 'GB' THEN 'Europe/London'
		WHEN 'JP' THEN 'Asia/Tokyo'
		ELSE 'UTC'
	END AS "name"
) tz
WHERE m."aggregation" = 'hourly'
	AND m."entity_type" = 'target'
	AND m."status" = 'completed'
	AND m."last_processed_report_id" IS NOT NULL
	AND m."report_id" IS NULL
	AND m."error_records" = 0
	AND m."last_report_created_at" >= (((m."period_start" AT TIME ZONE tz."name") + interval '7 days') AT TIME ZONE tz."name")
ON CONFLICT DO NOTHING;
