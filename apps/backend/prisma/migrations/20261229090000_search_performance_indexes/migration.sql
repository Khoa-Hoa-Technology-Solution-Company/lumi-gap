-- Search and list indexes for a corpus of several hundred thousand papers.
-- Additive only: no data changes. Building them takes a few minutes on a small server and blocks writes (not reads)
-- to papers / paper_authors meanwhile. To avoid that, create them beforehand with CREATE INDEX CONCURRENTLY under the
-- same names (docs/prisma-migrations.md); IF NOT EXISTS then makes this migration a no-op.

-- Keyword search is a substring match (ILIKE '%q%') on title, abstract and author name.
CREATE INDEX IF NOT EXISTS "papers_title_trgm_idx" ON "papers" USING GIN ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "papers_abstract_text_trgm_idx" ON "papers" USING GIN ("abstract_text" gin_trgm_ops);
-- Must stay identical to AUTHOR_SEARCH_EXPRESSION in modules/papers/paper.service.ts.
CREATE INDEX IF NOT EXISTS "paper_authors_display_name_search_idx" ON "paper_authors" USING GIN (
  translate(lower(display_name), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ–‐‑−—.', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd      ') gin_trgm_ops
);

-- "Most cited" and "newest" lists: read the first page from the index instead of sorting the whole corpus.
CREATE INDEX IF NOT EXISTS "papers_data_status_citation_count_idx" ON "papers" ("data_status", "citation_count" DESC, "publication_year" DESC);
CREATE INDEX IF NOT EXISTS "papers_data_status_created_at_idx" ON "papers" ("data_status", "created_at" DESC);

-- Semantic search: a one-bit-per-dimension HNSW index (about 100 MB for 270,000 papers, against about 600 MB for
-- halfvec) finds candidates, which findVectorCandidates' caller then ranks with the full 768-dim vectors.
CREATE INDEX IF NOT EXISTS "papers_embedding_binary_hnsw_idx" ON "papers" USING hnsw (
  (binary_quantize("embedding")::bit(768)) bit_hamming_ops
);

-- Admin dashboards count embedded and AI-analysed papers on every load. These small partial indexes answer the counts
-- without reading the papers table (their WHERE clauses must match the queries).
CREATE INDEX IF NOT EXISTS "papers_embedded_idx" ON "papers" ("data_status") WHERE "is_ai_analyzable" AND "embedding" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "papers_ai_analyzed_idx" ON "papers" ("data_status") WHERE "is_ai_analyzable" AND "ai_analysis" IS NOT NULL;

-- Admin paper list: one tab for papers without a PDF and one for papers with a PDF, newest first, each with a total.
CREATE INDEX IF NOT EXISTS "papers_without_pdf_created_at_idx" ON "papers" ("created_at" DESC) WHERE "pdf_path" IS NULL;
CREATE INDEX IF NOT EXISTS "papers_with_pdf_created_at_idx" ON "papers" ("created_at" DESC) WHERE "pdf_path" IS NOT NULL;
-- Its search box matches title OR doi, so the title index is only usable when doi has one too.
CREATE INDEX IF NOT EXISTS "papers_doi_trgm_idx" ON "papers" USING GIN ("doi" gin_trgm_ops);
