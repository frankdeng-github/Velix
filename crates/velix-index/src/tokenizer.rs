use jieba_rs::Jieba;
use std::sync::{Arc, OnceLock};
use tantivy::tokenizer::{Token, TokenStream, Tokenizer};

static SHARED_JIEBA: OnceLock<Arc<Jieba>> = OnceLock::new();

/// Custom Tantivy tokenizer backed directly by `jieba-rs`.
///
/// Avoids `tantivy-jieba` version skew with `tantivy = "0.27"`.
/// Lowercases ASCII/Latin tokens and segments CJK with accurate UTF-8 byte offsets.
#[derive(Clone)]
pub struct JiebaTokenizer {
    jieba: Arc<Jieba>,
}

impl Default for JiebaTokenizer {
    fn default() -> Self {
        Self::new()
    }
}

impl JiebaTokenizer {
    pub fn new() -> Self {
        let jieba = SHARED_JIEBA
            .get_or_init(|| Arc::new(Jieba::new()))
            .clone();
        Self { jieba }
    }
}

pub struct JiebaTokenStream {
    tokens: Vec<Token>,
    index: usize,
}

impl TokenStream for JiebaTokenStream {
    fn advance(&mut self) -> bool {
        if self.index < self.tokens.len() {
            self.index += 1;
            true
        } else {
            false
        }
    }

    fn token(&self) -> &Token {
        &self.tokens[self.index - 1]
    }

    fn token_mut(&mut self) -> &mut Token {
        &mut self.tokens[self.index - 1]
    }
}

impl Tokenizer for JiebaTokenizer {
    type TokenStream<'a> = JiebaTokenStream;

    fn token_stream<'a>(&'a mut self, text: &'a str) -> Self::TokenStream<'a> {
        let mut tokens = Vec::new();
        let mut byte_cursor = 0usize;
        let mut position = 0usize;

        for word in self.jieba.cut(text, true) {
            let len = word.len();
            let start = text[byte_cursor..]
                .find(word)
                .map(|rel| byte_cursor + rel)
                .unwrap_or(byte_cursor);
            let end = (start + len).min(text.len());
            byte_cursor = end;

            let trimmed = word.trim();
            if trimmed.is_empty()
                || trimmed
                    .chars()
                    .all(|c| !c.is_alphanumeric() && !is_cjk(c))
            {
                continue;
            }

            let normalized = trimmed.to_lowercase();
            tokens.push(Token {
                offset_from: start,
                offset_to: end,
                position,
                text: normalized,
                position_length: 1,
            });
            position += 1;
        }

        JiebaTokenStream { tokens, index: 0 }
    }
}

fn is_cjk(c: char) -> bool {
    matches!(
        c as u32,
        0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0x20000..=0x2A6DF | 0xF900..=0xFAFF
    )
}
