CREATE TABLE "users" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "keycloak_id" varchar(64) UNIQUE NOT NULL,
  "username" varchar(100) UNIQUE NOT NULL,
  "email" varchar(100) UNIQUE NOT NULL,
  "full_name" varchar(150) NOT NULL,
  "phone" varchar(30),
  "avatar_url" varchar(255),
  "user_type" varchar(30) DEFAULT 'Internal',
  "status" varchar(30) DEFAULT 'ACTIVE',
  "created_at" bigint DEFAULT (now()),
  "updated_at" bigint DEFAULT (now()),
  "deleted_at" bigint
);

CREATE TABLE "student_profiles" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid UNIQUE NOT NULL,
  "nim" varchar(50) UNIQUE NOT NULL,
  "study_program" varchar(100) NOT NULL DEFAULT 'Sistem Informasi',
  "batch_year" int NOT NULL,
  "created_at" bigint DEFAULT (now())
);

CREATE TABLE "employee_profiles" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid UNIQUE NOT NULL,
  "nip" varchar(50) UNIQUE,
  "nidn" varchar(50) UNIQUE,
  "type" varchar(30) NOT NULL,
  "department" varchar(100) DEFAULT 'Sistem Informasi',
  "created_at" bigint DEFAULT (now())
);

CREATE TABLE "roles" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "code" varchar(60) UNIQUE NOT NULL,
  "name" varchar(100) NOT NULL,
  "description" text,
  "keycloak_group_id" varchar(64),
  "approver_role_id" uuid,
  "is_self_claimable" boolean DEFAULT true,
  "created_at" bigint DEFAULT (now())
);

CREATE TABLE "user_roles" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "role_id" uuid NOT NULL,
  "assigned_by" uuid,
  "assigned_at" bigint DEFAULT (now()),
  "revoked_at" bigint,
  "is_active" boolean DEFAULT true
);

CREATE TABLE "role_requests" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "role_id" uuid NOT NULL,
  "status" varchar(30) DEFAULT 'pending',
  "supporting_doc_url" varchar(255),
  "reason" text,
  "reviewed_by" uuid,
  "reviewed_at" bigint,
  "rejection_note" text,
  "created_at" bigint DEFAULT (now())
);

CREATE TABLE "external_applications" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "name" varchar(100) NOT NULL,
  "slug" varchar(100) UNIQUE NOT NULL,
  "app_url" varchar(255) NOT NULL,
  "icon_url" varchar(255),
  "display_order" int DEFAULT 0,
  "is_active" boolean DEFAULT true
);

CREATE TABLE "application_allowed_roles" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "application_id" uuid NOT NULL,
  "role_id" uuid NOT NULL
);

CREATE TABLE "login_history" (
  "id" uuid PRIMARY KEY DEFAULT (gen_random_uuid()),
  "user_id" uuid NOT NULL,
  "ip_address" varchar(45),
  "device" varchar(100),
  "login_at" bigint DEFAULT (now())
);

COMMENT ON COLUMN "users"."keycloak_id" IS 'UUID sub dari Keycloak JWT';

COMMENT ON COLUMN "users"."user_type" IS 'Internal | External';

COMMENT ON COLUMN "users"."status" IS 'ACTIVE | INACTIVE | SUSPENDED';

COMMENT ON COLUMN "employee_profiles"."type" IS 'Dosen | Laboran | Staf';

COMMENT ON COLUMN "roles"."code" IS 'SINF_Role_AsistenLaboratorium, dsb.';

COMMENT ON COLUMN "roles"."keycloak_group_id" IS 'UUID Group di Keycloak';

COMMENT ON COLUMN "roles"."approver_role_id" IS 'Role yang berhak approve role ini (Self-reference)';

COMMENT ON COLUMN "roles"."is_self_claimable" IS 'Bisa diajukan sendiri oleh user via portal';

COMMENT ON TABLE "user_roles" IS 'Daftar 1-2 role aktif yang sedang dimiliki user';

COMMENT ON COLUMN "user_roles"."assigned_by" IS 'User yang approve / assign';

COMMENT ON COLUMN "role_requests"."user_id" IS 'Pemohon';

COMMENT ON COLUMN "role_requests"."role_id" IS 'Role yang diajukan';

COMMENT ON COLUMN "role_requests"."status" IS 'pending | approved | rejected';

COMMENT ON COLUMN "role_requests"."supporting_doc_url" IS 'URL bukti SK / Surat Tugas';

COMMENT ON COLUMN "role_requests"."reason" IS 'Alasan pengajuan';

COMMENT ON COLUMN "role_requests"."reviewed_by" IS 'Admin/Dosen/Kalab yang mereview';

COMMENT ON COLUMN "external_applications"."slug" IS 'lab-system | skripsi-portal | inventory';

ALTER TABLE "student_profiles" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "employee_profiles" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "roles" ADD FOREIGN KEY ("approver_role_id") REFERENCES "roles" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "user_roles" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "user_roles" ADD FOREIGN KEY ("role_id") REFERENCES "roles" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "user_roles" ADD FOREIGN KEY ("assigned_by") REFERENCES "users" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "role_requests" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "role_requests" ADD FOREIGN KEY ("role_id") REFERENCES "roles" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "role_requests" ADD FOREIGN KEY ("reviewed_by") REFERENCES "users" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "application_allowed_roles" ADD FOREIGN KEY ("application_id") REFERENCES "external_applications" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "application_allowed_roles" ADD FOREIGN KEY ("role_id") REFERENCES "roles" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "login_history" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id") DEFERRABLE INITIALLY IMMEDIATE;
