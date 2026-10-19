-- Compact, mandatory learner diagnostics. No free-text event payloads.
BEGIN;
CREATE TABLE study.telemetry_devices (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 device_id uuid NOT NULL,
 last_sequence bigint NOT NULL CHECK(last_sequence>0),
 last_hash text NOT NULL CHECK(length(last_hash)=64),
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,device_id)
);
CREATE TABLE study.telemetry_daily (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 day date NOT NULL,
 section text NOT NULL CHECK(section IN ('auth','subjects','tree','theory','practice','diagnostic','general','review','progress','download','sync','settings')),
 code text NOT NULL CHECK(code IN ('open','load','render','timeout','network','sync_conflict','unexpected','closed')),
 count bigint NOT NULL CHECK(count>0 AND count<=1000000000),
 total_duration_ms bigint NOT NULL CHECK(total_duration_ms>=0 AND total_duration_ms<=1000000000000),
 max_duration_ms integer NOT NULL CHECK(max_duration_ms>=0 AND max_duration_ms<=600000),
 platform_bits smallint NOT NULL CHECK(platform_bits BETWEEN 1 AND 3),
 latest_app_version text NOT NULL CHECK(length(latest_app_version) BETWEEN 1 AND 40),
 PRIMARY KEY(user_id,day,section,code)
);
CREATE INDEX telemetry_retention_idx ON study.telemetry_daily(day);
CREATE TABLE study.telemetry_loss_daily (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 day date NOT NULL,
 dropped_count bigint NOT NULL CHECK(dropped_count>=0 AND dropped_count<=1000000000),
 PRIMARY KEY(user_id,day)
);
ALTER TABLE study.telemetry_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.telemetry_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.telemetry_loss_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.telemetry_devices,study.telemetry_daily,study.telemetry_loss_daily FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON study.telemetry_devices,study.telemetry_daily,study.telemetry_loss_daily TO service_role;
COMMIT;
