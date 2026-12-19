use crate::db::{DbError, IndexDb};
use crate::tokenizer::JiebaTokenizer;
use std::ops::Bound;
use std::path::Path;
use std::time::Instant;
use tantivy::collector::TopDocs;
use tantivy::query::{BooleanQuery, Occur, Query, RangeQuery, TermQuery};
use tantivy::schema::{
    Field, IndexRecordOption, Schema, TextFieldIndexing, TextOptions, Value, FAST, INDEXED, STORED,
    STRING,
};
use tantivy::snippet::SnippetGenerator;
use tantivy::tokenizer::TokenStream;
use tantivy::{doc, Index, IndexWriter, TantivyDocument, Term};
use thiserror::Error;
use velix_core::{DocHash, PageProbeMetrics, PageRouteClass, SearchHit, SearchQuery, SearchResponse};

pub const JIEBA_TOKENIZER_NAME: &str = "jieba";

#[derive(Debug, Error)]
pub enum SearchError {
    #[error("Tantivy error: {0}")]
    Tantivy(#[from] tantivy::TantivyError),
    #[error("Database error: {0}")]
    Db(#[from] DbError),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}

pub type SearchResult<T> = std::result::Result<T, SearchError>;

/// Kind of indexed document chunk.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexKind {
    Text,
    Note,
    Formula,
    Table,
}

impl IndexKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            IndexKind::Text => "text",
            IndexKind::Note => "note",
            IndexKind::Formula => "formula",
            IndexKind::Table => "table",
        }
    }
}

/// Entry to insert into the Tantivy full-text index.
#[derive(Debug, Clone)]
pub struct IndexDocument {
    pub doc_hash: DocHash,
    pub title: String,
    pub authors: String,
    pub year: u64,
    pub page: u64,
    pub kind: IndexKind,
    pub body: String,
}

/// Enriched search hit returned by `TantivyBackend::search_detailed`.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct DetailedSearchHit {
    pub doc_hash: DocHash,
    pub title: String,
    pub authors: String,
    pub year: u64,
    pub kind: String,
    pub page_index: u32,
    pub snippet: String,
    pub score: f32,
}

/// Enriched search response envelope.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct DetailedSearchResponse {
    pub total_hits: usize,
    pub hits: Vec<DetailedSearchHit>,
    pub elapsed_ms: u64,
}

/// Quote-aware query tokenizer keeping `prefix:"quoted value"` together as a single token.
pub fn split_query_tokens(input: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;

    for c in input.chars() {
        match c {
            '"' => {
                in_quotes = !in_quotes;
                current.push(c);
            }
            c if c.is_whitespace() && !in_quotes => {
                if !current.is_empty() {
                    tokens.push(std::mem::take(&mut current));
                }
            }
            _ => current.push(c),
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

fn strip_enclosing_quotes(s: &str) -> &str {
    s.strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
        .unwrap_or(s)
}

/// Hybrid search backend abstraction allowing future visual-patch reranking.
pub trait HybridSearchBackend {
    fn search(&self, query: &SearchQuery) -> SearchResult<SearchResponse>;
}

/// Stub trait for future `ModernVBERT (250M) + DocPruner` visual patch indexing.
pub trait VisualPatchIndex {
    fn index_page_patches(&self, doc_hash: &DocHash, page_index: u32, image_bytes: &[u8]) -> SearchResult<()>;
    fn search_visual(&self, query: &str, limit: usize) -> SearchResult<Vec<SearchHit>>;
}

/// Tantivy 0.27 full-text backend with EN+CJK `JiebaTokenizer`.
pub struct TantivyBackend {
    index: Index,
    f_doc_hash: Field,
    f_title: Field,
    f_authors: Field,
    f_year: Field,
    f_page: Field,
    f_kind: Field,
    f_body: Field,
}

impl TantivyBackend {
    fn build_schema() -> (Schema, Field, Field, Field, Field, Field, Field, Field) {
        let mut builder = Schema::builder();
        let text_opts = TextOptions::default()
            .set_indexing_options(
                TextFieldIndexing::default()
                    .set_tokenizer(JIEBA_TOKENIZER_NAME)
                    .set_index_option(IndexRecordOption::WithFreqsAndPositions),
            )
            .set_stored();

        let f_doc_hash = builder.add_text_field("doc_hash", STRING | STORED);
        let f_title = builder.add_text_field("title", text_opts.clone());
        let f_authors = builder.add_text_field("authors", text_opts.clone());
        let f_year = builder.add_u64_field("year", INDEXED | FAST | STORED);
        let f_page = builder.add_u64_field("page", INDEXED | FAST | STORED);
        let f_kind = builder.add_text_field("kind", STRING | STORED);
        let f_body = builder.add_text_field("body", text_opts);
        (
            builder.build(),
            f_doc_hash,
            f_title,
            f_authors,
            f_year,
            f_page,
            f_kind,
            f_body,
        )
    }

    pub fn open_in_dir(dir: &Path) -> SearchResult<Self> {
        std::fs::create_dir_all(dir)?;
        let (schema, f_doc_hash, f_title, f_authors, f_year, f_page, f_kind, f_body) =
            Self::build_schema();
        let index = Index::create_in_dir(dir, schema)
            .or_else(|_| Index::open_in_dir(dir))?;
        index.tokenizers().register(JIEBA_TOKENIZER_NAME, JiebaTokenizer::new());
        Ok(Self {
            index,
            f_doc_hash,
            f_title,
            f_authors,
            f_year,
            f_page,
            f_kind,
            f_body,
        })
    }

    pub fn open_in_memory() -> SearchResult<Self> {
        let (schema, f_doc_hash, f_title, f_authors, f_year, f_page, f_kind, f_body) =
            Self::build_schema();
        let index = Index::create_in_ram(schema);
        index.tokenizers().register(JIEBA_TOKENIZER_NAME, JiebaTokenizer::new());
        Ok(Self {
            index,
            f_doc_hash,
            f_title,
            f_authors,
            f_year,
            f_page,
            f_kind,
            f_body,
        })
    }

    pub fn writer(&self) -> SearchResult<IndexWriter> {
        Ok(self.index.writer(50_000_000)?)
    }

    /// Indexes a page if its route class is indexable.
    ///
    /// Strictly skips `BadCMap` and `ScannedImage` garbage pages from body indexing
    /// while always recording their route status in SQLite.
    pub fn index_page_with_route(
        &self,
        writer: &mut IndexWriter,
        db: &IndexDb,
        metrics: &PageProbeMetrics,
        entry: &IndexDocument,
    ) -> SearchResult<bool> {
        db.upsert_page_route(&entry.doc_hash, metrics)?;
        if matches!(
            metrics.route_class,
            PageRouteClass::BadCMap | PageRouteClass::ScannedImage
        ) {
            return Ok(false);
        }
        self.add_document(writer, entry)?;
        Ok(true)
    }

    pub fn add_document(&self, writer: &mut IndexWriter, entry: &IndexDocument) -> SearchResult<()> {
        writer.add_document(doc!(
            self.f_doc_hash => entry.doc_hash.as_str(),
            self.f_title => entry.title.as_str(),
            self.f_authors => entry.authors.as_str(),
            self.f_year => entry.year,
            self.f_page => entry.page,
            self.f_kind => entry.kind.as_str(),
            self.f_body => entry.body.as_str(),
        ))?;
        Ok(())
    }

    fn tokenize_terms(&self, text: &str) -> Vec<String> {
        let mut tok = JiebaTokenizer::new();
        let mut stream = tantivy::tokenizer::Tokenizer::token_stream(&mut tok, text);
        let mut out = Vec::new();
        while stream.advance() {
            out.push(stream.token().text.clone());
        }
        out
    }

    fn build_query(&self, raw: &SearchQuery) -> Box<dyn Query> {
        let mut clauses: Vec<(Occur, Box<dyn Query>)> = Vec::new();

        if let Some(doc_hash) = &raw.doc_hash {
            clauses.push((
                Occur::Must,
                Box::new(TermQuery::new(
                    Term::from_field_text(self.f_doc_hash, doc_hash.as_str()),
                    IndexRecordOption::Basic,
                )),
            ));
        }

        let mut free_terms = Vec::new();
        for token in split_query_tokens(&raw.query) {
            if let Some(author) = token.strip_prefix("author:") {
                let author = strip_enclosing_quotes(author);
                for t in self.tokenize_terms(author) {
                    clauses.push((
                        Occur::Must,
                        Box::new(TermQuery::new(
                            Term::from_field_text(self.f_authors, &t),
                            IndexRecordOption::Basic,
                        )),
                    ));
                }
            } else if let Some(year_spec) = token.strip_prefix("year:") {
                let year_spec = strip_enclosing_quotes(year_spec);
                if let Some((start_s, end_s)) = year_spec.split_once("..") {
                    if let (Ok(start), Ok(end)) = (start_s.parse::<u64>(), end_s.parse::<u64>()) {
                        clauses.push((
                            Occur::Must,
                            Box::new(RangeQuery::new(
                                Bound::Included(Term::from_field_u64(self.f_year, start)),
                                Bound::Included(Term::from_field_u64(self.f_year, end)),
                            )),
                        ));
                    }
                } else if let Ok(y) = year_spec.parse::<u64>() {
                    clauses.push((
                        Occur::Must,
                        Box::new(RangeQuery::new(
                            Bound::Included(Term::from_field_u64(self.f_year, y)),
                            Bound::Included(Term::from_field_u64(self.f_year, y)),
                        )),
                    ));
                }
            } else if token == "notes:only" {
                clauses.push((
                    Occur::Must,
                    Box::new(TermQuery::new(
                        Term::from_field_text(self.f_kind, IndexKind::Note.as_str()),
                        IndexRecordOption::Basic,
                    )),
                ));
            } else if let Some(_prefix) = token.strip_prefix("doc:") {
                // Exact hash handled via raw.doc_hash; prefix filtering can be applied post-query
                free_terms.push(token);
            } else {
                free_terms.push(token);
            }
        }

        let free_text = free_terms
            .into_iter()
            .filter(|t| !t.starts_with("doc:"))
            .collect::<Vec<_>>()
            .join(" ");

        for t in self.tokenize_terms(&free_text) {
            let body_q: Box<dyn Query> = Box::new(TermQuery::new(
                Term::from_field_text(self.f_body, &t),
                IndexRecordOption::WithFreqs,
            ));
            let title_q: Box<dyn Query> = Box::new(TermQuery::new(
                Term::from_field_text(self.f_title, &t),
                IndexRecordOption::WithFreqs,
            ));
            clauses.push((
                Occur::Must,
                Box::new(BooleanQuery::new(vec![
                    (Occur::Should, body_q),
                    (Occur::Should, title_q),
                ])),
            ));
        }

        if clauses.is_empty() {
            Box::new(tantivy::query::AllQuery)
        } else {
            Box::new(BooleanQuery::new(clauses))
        }
    }
    /// Executes a search returning enriched metadata hits for UI display.
    pub fn search_detailed(&self, query: &SearchQuery) -> SearchResult<DetailedSearchResponse> {
        let start = Instant::now();
        let reader = self.index.reader()?;
        let searcher = reader.searcher();

        let doc_prefix: Option<String> = split_query_tokens(&query.query)
            .into_iter()
            .find_map(|t| {
                t.strip_prefix("doc:")
                    .map(|s| strip_enclosing_quotes(s).to_string())
            });

        let built = self.build_query(query);
        let limit = query.limit.max(1);
        let top_docs = searcher.search(
            &built,
            &TopDocs::with_limit(limit + query.offset + 20).order_by_score(),
        )?;
        let snippet_gen = SnippetGenerator::create(&searcher, &*built, self.f_body)?;

        let mut hits = Vec::new();
        for (score, doc_addr) in top_docs {
            let doc: TantivyDocument = searcher.doc(doc_addr)?;
            let doc_hash_str = doc
                .get_first(self.f_doc_hash)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if let Some(prefix) = &doc_prefix {
                if !doc_hash_str.starts_with(prefix) {
                    continue;
                }
            }
            let title = doc
                .get_first(self.f_title)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let authors = doc
                .get_first(self.f_authors)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let year = doc
                .get_first(self.f_year)
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let kind = doc
                .get_first(self.f_kind)
                .and_then(|v| v.as_str())
                .unwrap_or("text")
                .to_string();
            let page_index = doc
                .get_first(self.f_page)
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32;
            let snippet = snippet_gen.snippet_from_doc(&doc).to_html();
            hits.push(DetailedSearchHit {
                doc_hash: DocHash(doc_hash_str),
                title,
                authors,
                year,
                kind,
                page_index,
                snippet,
                score,
            });
        }

        let total_hits = hits.len();
        let paged = hits
            .into_iter()
            .skip(query.offset)
            .take(limit)
            .collect::<Vec<_>>();

        Ok(DetailedSearchResponse {
            total_hits,
            hits: paged,
            elapsed_ms: start.elapsed().as_millis() as u64,
        })
    }
}

impl HybridSearchBackend for TantivyBackend {
    fn search(&self, query: &SearchQuery) -> SearchResult<SearchResponse> {
        let detailed = self.search_detailed(query)?;
        Ok(SearchResponse {
            total_hits: detailed.total_hits,
            hits: detailed
                .hits
                .into_iter()
                .map(|h| SearchHit {
                    doc_hash: h.doc_hash,
                    page_index: h.page_index,
                    snippet: h.snippet,
                    score: h.score,
                    rects: Vec::new(),
                })
                .collect(),
            elapsed_ms: detailed.elapsed_ms,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn probe(page_index: u32, route_class: PageRouteClass) -> PageProbeMetrics {
        PageProbeMetrics {
            page_index,
            char_count: 500,
            image_coverage: 0.1,
            invalid_char_ratio: 0.0,
            route_class,
        }
    }

    #[test]
    fn tantivy_en_cjk_filters_and_skips_bad_cmap() {
        let db = IndexDb::open_in_memory().unwrap();
        let backend = TantivyBackend::open_in_memory().unwrap();
        let mut writer = backend.writer().unwrap();

        let h1 = DocHash("aaa111222333".into());
        let h2 = DocHash("bbb444555666".into());

        // Indexed clean native page with EN + CJK
        assert!(backend
            .index_page_with_route(
                &mut writer,
                &db,
                &probe(0, PageRouteClass::CleanNative),
                &IndexDocument {
                    doc_hash: h1.clone(),
                    title: "FlashAttention Paper".into(),
                    authors: "Tri Dao".into(),
                    year: 2024,
                    page: 0,
                    kind: IndexKind::Text,
                    body: "Flash Attention uses SRAM 显存分块 to reduce HBM traffic.".into(),
                }
            )
            .unwrap());

        // BadCMap page MUST be skipped from index while recorded in SQLite
        assert!(!backend
            .index_page_with_route(
                &mut writer,
                &db,
                &probe(1, PageRouteClass::BadCMap),
                &IndexDocument {
                    doc_hash: h1.clone(),
                    title: "FlashAttention Paper".into(),
                    authors: "Tri Dao".into(),
                    year: 2024,
                    page: 1,
                    kind: IndexKind::Text,
                    body: "garbage_badcmap_token".into(),
                }
            )
            .unwrap());

        // Note entry in older year
        backend
            .add_document(
                &mut writer,
                &IndexDocument {
                    doc_hash: h2.clone(),
                    title: "Attention Notes".into(),
                    authors: "Jane Smith".into(),
                    year: 2021,
                    page: 2,
                    kind: IndexKind::Note,
                    body: "Personal note about Flash Attention SRAM 显存分块.".into(),
                },
            )
            .unwrap();

        writer.commit().unwrap();

        // Route recorded in SQLite
        assert_eq!(
            db.get_page_route(&h1, 1).unwrap(),
            Some(PageRouteClass::BadCMap)
        );

        // EN + CJK query
        let res = backend
            .search(&SearchQuery {
                query: "flash attention SRAM 显存分块".into(),
                doc_hash: None,
                limit: 10,
                offset: 0,
            })
            .unwrap();
        assert_eq!(res.total_hits, 2);

        // author: + year range filter
        let res = backend
            .search(&SearchQuery {
                query: "author:dao year:2023..2026 SRAM".into(),
                doc_hash: None,
                limit: 10,
                offset: 0,
            })
            .unwrap();
        assert_eq!(res.total_hits, 1);
        assert_eq!(res.hits[0].doc_hash, h1);

        // notes:only filter
        let res = backend
            .search(&SearchQuery {
                query: "notes:only 显存分块".into(),
                doc_hash: None,
                limit: 10,
                offset: 0,
            })
            .unwrap();
        assert_eq!(res.total_hits, 1);
        assert_eq!(res.hits[0].doc_hash, h2);

        // BadCMap garbage must not be indexed
        let bad = backend
            .search(&SearchQuery {
                query: "garbage_badcmap_token".into(),
                doc_hash: None,
                limit: 10,
                offset: 0,
            })
            .unwrap();
        assert_eq!(bad.total_hits, 0);
    }

    #[test]
    fn quoted_multi_word_author_and_cjk_search_detailed() {
        let backend = TantivyBackend::open_in_memory().unwrap();
        let mut writer = backend.writer().unwrap();

        let h_en = DocHash("7d4c00001111".into());
        let h_zh = DocHash("9a2b00002222".into());

        backend
            .add_document(
                &mut writer,
                &IndexDocument {
                    doc_hash: h_en.clone(),
                    title: "FlashAttention-2 Notes".into(),
                    authors: "Tri Dao".into(),
                    year: 2024,
                    page: 3,
                    kind: IndexKind::Note,
                    body: "Flash Attention tiling reduces HBM traffic.".into(),
                },
            )
            .unwrap();

        backend
            .add_document(
                &mut writer,
                &IndexDocument {
                    doc_hash: h_zh.clone(),
                    title: "显存优化笔记".into(),
                    authors: "陈明远".into(),
                    year: 2025,
                    page: 1,
                    kind: IndexKind::Text,
                    body: "通过显存分块降低注意力计算带宽瓶颈。".into(),
                },
            )
            .unwrap();
        writer.commit().unwrap();

        let en_res = backend
            .search_detailed(&SearchQuery {
                query: "author:\"Tri Dao\" year:2023..2026 notes:only flash".into(),
                doc_hash: None,
                limit: 10,
                offset: 0,
            })
            .unwrap();
        assert_eq!(en_res.total_hits, 1);
        assert_eq!(en_res.hits[0].doc_hash, h_en);
        assert_eq!(en_res.hits[0].title, "FlashAttention-2 Notes");
        assert_eq!(en_res.hits[0].authors, "Tri Dao");
        assert_eq!(en_res.hits[0].year, 2024);
        assert_eq!(en_res.hits[0].kind, "note");

        let zh_res = backend
            .search_detailed(&SearchQuery {
                query: "author:\"陈明远\" 显存分块".into(),
                doc_hash: None,
                limit: 10,
                offset: 0,
            })
            .unwrap();
        assert_eq!(zh_res.total_hits, 1);
        assert_eq!(zh_res.hits[0].doc_hash, h_zh);
        assert_eq!(zh_res.hits[0].title, "显存优化笔记");
    }
}
