-- 018: OSA can send an activity back to an earlier routing step; the history records it as "reverted".
-- migrate:up
ALTER TABLE approval MODIFY action ENUM('approved','to_revise','rejected','resubmitted','reverted') NOT NULL;

-- migrate:down
DELETE FROM approval WHERE action = 'reverted';
ALTER TABLE approval MODIFY action ENUM('approved','to_revise','rejected','resubmitted') NOT NULL;
