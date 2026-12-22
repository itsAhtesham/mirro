ALTER TABLE "users" DROP CONSTRAINT "normalized_email";--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "canonical_email" CHECK ("users"."email" <> '' AND "users"."email" = lower("users"."email")
      AND "users"."email" !~ U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]');