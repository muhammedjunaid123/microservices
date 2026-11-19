-- The auth module owns the auth_* tables.
-- Only a SHA-256 hash of each refresh token is stored, so a DB leak doesn't leak usable tokens.
-- Tokens in the same family come from one login; reuse of a rotated token revokes the family.
CREATE TABLE auth_refresh_tokens (
  id          char(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  user_id     char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  family_id   char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  token_hash  char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  expires_at  datetime(6) NOT NULL,
  revoked_at  datetime(6) NULL,
  created_at  datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY refresh_tokens_user_id_idx (user_id),
  KEY refresh_tokens_family_id_idx (family_id),
  KEY refresh_tokens_expires_at_idx (expires_at)
);
