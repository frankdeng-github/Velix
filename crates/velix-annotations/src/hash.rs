use std::fs::File;
use std::io::{self, Read};
use std::path::Path;
use velix_core::DocHash;

const CHUNK_SIZE: usize = 64 * 1024;

/// Computes the BLAKE3 hash of a PDF file opened strictly read-only.
///
/// Never opens the file with write, create, or append flags.
pub fn hash_pdf_readonly(path: &Path) -> io::Result<DocHash> {
    let mut file = File::open(path)?;
    let mut hasher = blake3::Hasher::new();
    let mut buf = vec![0u8; CHUNK_SIZE];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(DocHash(hasher.finalize().to_hex().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn hash_pdf_readonly_is_deterministic_and_matches_blake3() {
        let mut tmp = NamedTempFile::new().unwrap();
        let data = b"%PDF-1.7\nhello velix\n%%EOF\n";
        tmp.write_all(data).unwrap();
        tmp.flush().unwrap();

        let h1 = hash_pdf_readonly(tmp.path()).unwrap();
        let h2 = hash_pdf_readonly(tmp.path()).unwrap();
        let expected = blake3::hash(data).to_hex().to_string();

        assert_eq!(h1, h2);
        assert_eq!(h1.as_str(), expected);
        assert_eq!(h1.short(), format!("b3:{}", &expected[..6]));
    }
}
