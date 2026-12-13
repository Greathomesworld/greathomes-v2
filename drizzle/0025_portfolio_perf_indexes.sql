-- Additive performance indexes for Portfolio Detail & History queries.
-- Target: Neon Preview only via --target=preview. Do NOT apply automatically to Production without maintenance review.

CREATE INDEX IF NOT EXISTS idx_project_media_project_type_sort
  ON project_media (project_id, media_type, sort_order);

CREATE INDEX IF NOT EXISTS idx_audit_logs_after_portfolio_id
  ON audit_logs ((after->>'portfolioId'))
  WHERE (after->>'portfolioId') IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_before_portfolio_id
  ON audit_logs ((before->>'portfolioId'))
  WHERE (before->>'portfolioId') IS NOT NULL;
