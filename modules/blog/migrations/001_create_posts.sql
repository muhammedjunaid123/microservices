-- The blog module owns the blog_* tables.
-- author_id refers to a user, but deliberately has NO foreign key into the users table:
-- modules don't couple at the database level. Cleanup happens via the user.deleted event.
CREATE TABLE blog_posts (
  id          char(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  author_id   char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title       varchar(200) NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  content     mediumtext NOT NULL CHECK (char_length(content) BETWEEN 1 AND 50000),
  created_at  datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at  datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY posts_author_id_idx (author_id),
  -- Supports keyset pagination (newest first).
  KEY posts_created_at_id_idx (created_at DESC, id DESC)
);
