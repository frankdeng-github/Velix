use crate::error::{Result, VelixError};
use crate::types::{DocHash, NormalizedRect};
use url::Url;

/// Parsed `velix://open?doc=<blake3>&page=<1-based>&rect=<x,y,w,h>` deep link.
#[derive(Debug, Clone, PartialEq)]
pub struct DeepLink {
    pub doc: DocHash,
    pub page: u32,
    pub rect: Option<NormalizedRect>,
}

impl DeepLink {
    pub fn parse(input: &str) -> Result<Self> {
        let url = Url::parse(input).map_err(|e| VelixError::InvalidDeepLink(e.to_string()))?;
        if url.scheme() != "velix" {
            return Err(VelixError::InvalidDeepLink(format!(
                "expected scheme 'velix', got '{}'",
                url.scheme()
            )));
        }
        if url.host_str() != Some("open") {
            return Err(VelixError::InvalidDeepLink(format!(
                "expected host 'open', got '{:?}'",
                url.host_str()
            )));
        }

        let mut doc: Option<String> = None;
        let mut page: Option<u32> = None;
        let mut rect: Option<NormalizedRect> = None;

        for (k, v) in url.query_pairs() {
            match k.as_ref() {
                "doc" => {
                    let s = v.trim();
                    if !s.is_empty() {
                        doc = Some(s.to_string());
                    }
                }
                "page" => {
                    let p: u32 = v.parse().map_err(|_| {
                        VelixError::InvalidDeepLink(format!("invalid page '{v}'"))
                    })?;
                    if p == 0 {
                        return Err(VelixError::InvalidDeepLink(
                            "page must be 1-based (>= 1)".to_string(),
                        ));
                    }
                    page = Some(p);
                }
                "rect" => {
                    let parts: Vec<&str> = v.split(',').collect();
                    if parts.len() != 4 {
                        return Err(VelixError::InvalidRect(format!(
                            "expected 4 comma-separated floats, got '{v}'"
                        )));
                    }
                    let parse_f32 = |s: &str| -> Result<f32> {
                        s.trim()
                            .parse::<f32>()
                            .map_err(|_| VelixError::InvalidRect(format!("invalid float '{s}'")))
                    };
                    rect = Some(NormalizedRect {
                        x: parse_f32(parts[0])?,
                        y: parse_f32(parts[1])?,
                        width: parse_f32(parts[2])?,
                        height: parse_f32(parts[3])?,
                    });
                }
                _ => {}
            }
        }

        let doc = doc.ok_or_else(|| VelixError::InvalidDeepLink("missing 'doc' param".into()))?;
        Ok(Self {
            doc: DocHash(doc),
            page: page.unwrap_or(1),
            rect,
        })
    }

    pub fn format(&self) -> String {
        let mut url = format!("velix://open?doc={}&page={}", self.doc.0, self.page);
        if let Some(r) = self.rect {
            url.push_str(&format!("&rect={},{},{},{}", r.x, r.y, r.width, r.height));
        }
        url
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_with_rect() {
        let input = "velix://open?doc=abcdef0123456789&page=3&rect=0.1,0.2,0.5,0.25";
        let link = DeepLink::parse(input).unwrap();
        assert_eq!(link.doc, DocHash("abcdef0123456789".into()));
        assert_eq!(link.doc.short(), "b3:abcdef");
        assert_eq!(link.page, 3);
        assert_eq!(
            link.rect,
            Some(NormalizedRect::new(0.1, 0.2, 0.5, 0.25))
        );
        assert_eq!(link.format(), input);
    }

    #[test]
    fn parse_without_rect_defaults_page() {
        let link = DeepLink::parse("velix://open?doc=deadbeef").unwrap();
        assert_eq!(link.page, 1);
        assert_eq!(link.rect, None);
        assert_eq!(link.format(), "velix://open?doc=deadbeef&page=1");
    }

    #[test]
    fn rejects_invalid_scheme_and_zero_page() {
        assert!(DeepLink::parse("https://open?doc=abc&page=1").is_err());
        assert!(DeepLink::parse("velix://open?doc=abc&page=0").is_err());
        assert!(DeepLink::parse("velix://open?page=2").is_err());
        assert!(DeepLink::parse("velix://open?doc=abc&rect=0.1,0.2,0.3").is_err());
    }
}
