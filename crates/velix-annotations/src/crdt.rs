use loro::{ExportMode, LoroDoc, LoroMap, LoroValue};
use std::fs;
use std::path::{Path, PathBuf};
use thiserror::Error;
use velix_core::{AnnotationRecord, DocHash, PinRecord};

const ANNOTATIONS_MAP: &str = "annotations";
const PINS_MAP: &str = "pins";

#[derive(Debug, Error)]
pub enum AnnotationStoreError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Loro CRDT error: {0}")]
    Loro(String),
    #[error("Core error: {0}")]
    Core(#[from] velix_core::VelixError),
}

pub type StoreResult<T> = std::result::Result<T, AnnotationStoreError>;

/// Per-document Loro CRDT annotation and pin store.
///
/// Persists each document snapshot at `<data_dir>/crdt/<blake3>.loro`.
pub struct AnnotationStore {
    doc_hash: DocHash,
    path: PathBuf,
    doc: LoroDoc,
}

impl AnnotationStore {
    /// Opens (or creates) the CRDT store for `doc_hash` under `data_dir`.
    ///
    /// Pass `None` for `data_dir` to resolve `$VELIX_DATA_DIR` via `velix_core`.
    pub fn open(data_dir: Option<&Path>, doc_hash: DocHash) -> StoreResult<Self> {
        let base = match data_dir {
            Some(p) => p.to_path_buf(),
            None => velix_core::resolve_data_dir()?,
        };
        let dir = base.join("crdt");
        fs::create_dir_all(&dir)?;
        let path = dir.join(format!("{}.loro", doc_hash.as_str()));

        let doc = LoroDoc::new();
        if path.exists() {
            let bytes = fs::read(&path)?;
            if !bytes.is_empty() {
                doc.import(&bytes)
                    .map_err(|e| AnnotationStoreError::Loro(format!("{e:?}")))?;
            }
        }

        Ok(Self {
            doc_hash,
            path,
            doc,
        })
    }

    /// Creates an in-memory store (still backed by a temporary path only when `save()` is called).
    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn doc_hash(&self) -> &DocHash {
        &self.doc_hash
    }

    fn annotations_map(&self) -> LoroMap {
        self.doc.get_map(ANNOTATIONS_MAP)
    }

    fn pins_map(&self) -> LoroMap {
        self.doc.get_map(PINS_MAP)
    }

    /// Persists a full Loro snapshot atomically to disk.
    pub fn save(&self) -> StoreResult<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let bytes = self
            .doc
            .export(ExportMode::Snapshot)
            .map_err(|e| AnnotationStoreError::Loro(format!("{e:?}")))?;
        let tmp_path = self.path.with_extension("loro.tmp");
        fs::write(&tmp_path, bytes)?;
        fs::rename(&tmp_path, &self.path)?;
        Ok(())
    }

    /// Inserts or updates an annotation record in the CRDT map.
    pub fn upsert_annotation(&self, record: &AnnotationRecord) -> StoreResult<()> {
        let json = serde_json::to_string(record)?;
        self.annotations_map()
            .insert(&record.id, json)
            .map_err(|e| AnnotationStoreError::Loro(format!("{e:?}")))?;
        self.doc.commit();
        Ok(())
    }

    /// Deletes an annotation record by ID.
    pub fn delete_annotation(&self, id: &str) -> StoreResult<()> {
        self.annotations_map()
            .delete(id)
            .map_err(|e| AnnotationStoreError::Loro(format!("{e:?}")))?;
        self.doc.commit();
        Ok(())
    }

    /// Inserts or updates a region pin in the CRDT map.
    pub fn upsert_pin(&self, pin: &PinRecord) -> StoreResult<()> {
        let json = serde_json::to_string(pin)?;
        self.pins_map()
            .insert(&pin.id, json)
            .map_err(|e| AnnotationStoreError::Loro(format!("{e:?}")))?;
        self.doc.commit();
        Ok(())
    }

    /// Deletes a region pin by ID.
    pub fn delete_pin(&self, id: &str) -> StoreResult<()> {
        self.pins_map()
            .delete(id)
            .map_err(|e| AnnotationStoreError::Loro(format!("{e:?}")))?;
        self.doc.commit();
        Ok(())
    }

    /// Lists all annotations sorted deterministically by `(page_index, created_at_ms, id)`.
    pub fn list_annotations(&self) -> StoreResult<Vec<AnnotationRecord>> {
        let mut out = Vec::new();
        for (_k, v) in self
            .annotations_map()
            .get_deep_value()
            .into_map()
            .unwrap_or_default()
            .iter()
        {
            if let LoroValue::String(s) = v {
                let rec: AnnotationRecord = serde_json::from_str(&s)?;
                out.push(rec);
            }
        }
        out.sort_by(|a, b| {
            a.page_index
                .cmp(&b.page_index)
                .then(a.created_at_ms.cmp(&b.created_at_ms))
                .then(a.id.cmp(&b.id))
        });
        Ok(out)
    }

    /// Lists all pins sorted deterministically by `(page_index, created_at_ms, id)`.
    pub fn list_pins(&self) -> StoreResult<Vec<PinRecord>> {
        let mut out = Vec::new();
        for (_k, v) in self
            .pins_map()
            .get_deep_value()
            .into_map()
            .unwrap_or_default()
            .iter()
        {
            if let LoroValue::String(s) = v {
                let pin: PinRecord = serde_json::from_str(&s)?;
                out.push(pin);
            }
        }
        out.sort_by(|a, b| {
            a.page_index
                .cmp(&b.page_index)
                .then(a.created_at_ms.cmp(&b.created_at_ms))
                .then(a.id.cmp(&b.id))
        });
        Ok(out)
    }

    /// Exports CRDT updates (all updates when called without a frontier) for delta sync.
    pub fn export_updates(&self) -> StoreResult<Vec<u8>> {
        self.doc
            .export(ExportMode::all_updates())
            .map_err(|e| AnnotationStoreError::Loro(format!("{e:?}")))
    }

    /// Imports CRDT updates from another replica deterministically and conflict-free.
    pub fn import_updates(&self, bytes: &[u8]) -> StoreResult<()> {
        if bytes.is_empty() {
            return Ok(());
        }
        self.doc
            .import(bytes)
            .map_err(|e| AnnotationStoreError::Loro(format!("{e:?}")))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;
    use velix_core::{AnnotationKind, HighlightColor, NormalizedRect};

    fn sample_ann(id: &str, doc_hash: &DocHash, page: u32, quote: &str) -> AnnotationRecord {
        AnnotationRecord {
            id: id.into(),
            doc_hash: doc_hash.clone(),
            page_index: page,
            kind: AnnotationKind::Highlight,
            color: Some(HighlightColor::Ochre),
            rects: vec![NormalizedRect::new(0.1, 0.2, 0.3, 0.05)],
            quote: Some(quote.into()),
            note: None,
            created_at_ms: 1000,
            updated_at_ms: 1000,
        }
    }

    #[test]
    fn crdt_concurrent_merge_is_idempotent_and_convergent() {
        let dir_a = TempDir::new().unwrap();
        let dir_b = TempDir::new().unwrap();
        let hash = DocHash("deadbeef01234567".into());

        let store_a = AnnotationStore::open(Some(dir_a.path()), hash.clone()).unwrap();
        let store_b = AnnotationStore::open(Some(dir_b.path()), hash.clone()).unwrap();

        let ann_a = sample_ann("a1", &hash, 0, "FlashAttention uses SRAM tiling");
        let ann_b = sample_ann("b1", &hash, 1, "Online softmax avoids HBM writes");
        store_a.upsert_annotation(&ann_a).unwrap();
        store_b.upsert_annotation(&ann_b).unwrap();

        let pin_a = PinRecord {
            id: "p1".into(),
            doc_hash: hash.clone(),
            page_index: 0,
            rect: NormalizedRect::new(0.2, 0.3, 0.4, 0.2),
            label: "Algorithm 1".into(),
            created_at_ms: 1000,
        };
        store_a.upsert_pin(&pin_a).unwrap();

        let delta_a = store_a.export_updates().unwrap();
        let delta_b = store_b.export_updates().unwrap();

        // Merge in opposite orders and re-apply to confirm idempotency
        store_a.import_updates(&delta_b).unwrap();
        store_a.import_updates(&delta_b).unwrap();
        store_b.import_updates(&delta_a).unwrap();
        store_b.import_updates(&delta_a).unwrap();

        assert_eq!(
            store_a.list_annotations().unwrap(),
            store_b.list_annotations().unwrap()
        );
        assert_eq!(store_a.list_annotations().unwrap().len(), 2);
        assert_eq!(store_a.list_pins().unwrap(), store_b.list_pins().unwrap());
        assert_eq!(store_a.list_pins().unwrap().len(), 1);

        // Save and reload from disk
        store_a.save().unwrap();
        let reloaded = AnnotationStore::open(Some(dir_a.path()), hash).unwrap();
        assert_eq!(reloaded.list_annotations().unwrap().len(), 2);
        assert_eq!(reloaded.list_pins().unwrap().len(), 1);
    }
}
