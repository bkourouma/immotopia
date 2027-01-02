-- La contrainte de 20261115210000 ignorait le wolof : PATCH /api/auth/me/language répondait 500.
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_assistant_language_check";

ALTER TABLE "users" ADD CONSTRAINT "users_assistant_language_check"
  CHECK ("preferred_assistant_language" IN ('fr', 'en', 'ar', 'es', 'zh', 'wo', 'hi'));
