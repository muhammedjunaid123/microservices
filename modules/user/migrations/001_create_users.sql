-- The user module owns the users table. No other module may query it directly.
-- email uses a binary collation so the CHECK really enforces lower case.
CREATE TABLE users (
  id            char(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  name          varchar(100) NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  email         varchar(254) COLLATE utf8mb4_bin NOT NULL CHECK (email = lower(email)),
  password_hash text NOT NULL,
  created_at    datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at    datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY users_email_key (email)
);
