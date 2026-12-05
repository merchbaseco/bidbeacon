CREATE TABLE "report_source_control" (
	"account_id" text NOT NULL,
	"entity_type" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_source_control_pkey" PRIMARY KEY("account_id","entity_type")
);
--> statement-breakpoint
CREATE TABLE "search_term_daily" (
	"account_id" text NOT NULL,
	"country_code" text NOT NULL,
	"bucket_start" timestamp with time zone NOT NULL,
	"bucket_date" date NOT NULL,
	"campaign_id" text NOT NULL,
	"ad_group_id" text NOT NULL,
	"ad_id" text NOT NULL,
	"asin" text,
	"target_id" text NOT NULL,
	"keyword_text" text,
	"match_type" text,
	"search_term" text NOT NULL,
	"impressions" integer NOT NULL,
	"clicks" integer NOT NULL,
	"spend" numeric(10, 2) NOT NULL,
	"sales" numeric(10, 2) NOT NULL,
	"purchases" integer NOT NULL,
	CONSTRAINT "search_term_daily_pkey" PRIMARY KEY("account_id","country_code","bucket_date","ad_group_id","ad_id","target_id","search_term")
);
--> statement-breakpoint
CREATE INDEX "idx_search_term_daily_campaign_date" ON "search_term_daily" USING btree ("campaign_id","bucket_date");--> statement-breakpoint
CREATE INDEX "idx_search_term_daily_adgroup_date" ON "search_term_daily" USING btree ("ad_group_id","bucket_date");--> statement-breakpoint
CREATE INDEX "idx_search_term_daily_asin_date" ON "search_term_daily" USING btree ("asin","bucket_date");--> statement-breakpoint
CREATE INDEX "idx_search_term_daily_account_term" ON "search_term_daily" USING btree ("account_id","country_code","search_term");