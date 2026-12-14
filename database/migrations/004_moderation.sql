-- 004: post moderation. Flags come from automatic rules or user reports and live as their own records
-- (open, then resolved). Moderator decisions and appeals are kept as an append-only history.
-- migrate:up
CREATE TABLE moderation_rules (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(80)  NOT NULL UNIQUE,
  kind         ENUM('words','links','external_links','repeat','new_account','rate') NOT NULL,
  config       TEXT         NOT NULL,                -- JSON, e.g. {"words":["..."]} or {"max":3}
  severity     ENUM('low','medium','high') NOT NULL DEFAULT 'medium',
  action       ENUM('flag','hold') NOT NULL DEFAULT 'flag',  -- flag: stays visible, goes to the queue; hold: hidden until reviewed
  enabled      BOOLEAN      NOT NULL DEFAULT TRUE,
  false_positives INT       NOT NULL DEFAULT 0,      -- bumped when a moderator marks one of its flags a false positive
  updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE post_flags (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  post_id      INT          NOT NULL,
  source       ENUM('auto','report') NOT NULL,
  rule_id      INT          NULL,                    -- source auto
  reporter_id  VARCHAR(12)  NULL,                    -- source report: 'm12' / 'a3'
  reason       ENUM('rule','spam','harassment','inappropriate','misinformation','impersonation','other') NOT NULL,
  note         VARCHAR(500) NULL,
  status       ENUM('open','resolved') NOT NULL DEFAULT 'open',
  resolution   VARCHAR(30)  NULL,                    -- approved / removed / false_positive / ...
  resolved_by  VARCHAR(120) NULL,
  resolved_at  DATETIME     NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_report (post_id, reporter_id),       -- one report per account per post (NULL for automatic flags)
  FOREIGN KEY (post_id) REFERENCES post(id) ON DELETE CASCADE,
  FOREIGN KEY (rule_id) REFERENCES moderation_rules(id) ON DELETE SET NULL
);
CREATE INDEX ix_flag_status ON post_flags (status, created_at);

CREATE TABLE moderation_actions (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  post_id        INT          NULL,
  org_id         INT          NOT NULL,
  action         ENUM('approve','remove','warn','restrict','escalate','false_positive','auto_hide','appeal','appeal_upheld','appeal_overturned') NOT NULL,
  reason         VARCHAR(500) NULL,                  -- shown to the org for remove / warn / restrict
  restrict_until DATETIME     NULL,
  actor          VARCHAR(120) NOT NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (post_id) REFERENCES post(id) ON DELETE SET NULL,
  FOREIGN KEY (org_id)  REFERENCES organization(id)
);
CREATE INDEX ix_modaction_org ON moderation_actions (org_id, created_at);

-- One appeal per removal
CREATE TABLE post_appeals (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  action_id   INT          NOT NULL UNIQUE,          -- the 'remove' moderation action
  org_id      INT          NOT NULL,
  body        VARCHAR(1000) NOT NULL,
  status      ENUM('open','upheld','overturned') NOT NULL DEFAULT 'open',
  decided_by  VARCHAR(120) NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (action_id) REFERENCES moderation_actions(id),
  FOREIGN KEY (org_id)    REFERENCES organization(id)
);

CREATE TABLE app_setting (
  name   VARCHAR(60)  PRIMARY KEY,
  value  VARCHAR(200) NOT NULL
);

-- held: hidden by an automatic rule or the report threshold until a moderator reviews it
ALTER TABLE post ADD COLUMN held BOOLEAN NOT NULL DEFAULT FALSE AFTER pinned;
ALTER TABLE organization ADD COLUMN posting_restricted_until DATETIME NULL;

-- migrate:down
ALTER TABLE organization DROP COLUMN posting_restricted_until;
ALTER TABLE post DROP COLUMN held;
DROP TABLE IF EXISTS app_setting;
DROP TABLE IF EXISTS post_appeals;
DROP TABLE IF EXISTS moderation_actions;
DROP TABLE IF EXISTS post_flags;
DROP TABLE IF EXISTS moderation_rules;
