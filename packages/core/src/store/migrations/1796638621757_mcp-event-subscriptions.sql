-- Up Migration
CREATE TABLE mcp_event_subscriptions (
  key text COLLATE "C" PRIMARY KEY,
  id text UNIQUE,
  record jsonb NOT NULL
);

-- Down Migration
DROP TABLE mcp_event_subscriptions;
