//! Split and join `---` delimited YAML frontmatter.

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum FrontmatterError {
    #[error("file does not start with a `---` frontmatter block")]
    MissingOpen,
    #[error("frontmatter block is never closed with `---`")]
    MissingClose,
}

/// Returns `(yaml, body)`. Accepts CRLF and LF line endings and a BOM.
pub fn split(text: &str) -> Result<(&str, &str), FrontmatterError> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let rest = text
        .strip_prefix("---\r\n")
        .or_else(|| text.strip_prefix("---\n"))
        .ok_or(FrontmatterError::MissingOpen)?;
    split_at_close(rest).ok_or(FrontmatterError::MissingClose)
}

fn split_at_close(rest: &str) -> Option<(&str, &str)> {
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end_matches(['\r', '\n']) == "---" {
            let yaml = &rest[..offset];
            let body = &rest[offset + line.len()..];
            return Some((yaml, body));
        }
        offset += line.len();
    }
    None
}

/// Digits from which an integer may not fit in 64 bits.
const BIG_INT_DIGITS: usize = 19;

/// Parse a header. The YAML parser refuses an integer wider than 64 bits
/// anywhere in it (`id: 123456789012345678901234567890` from another
/// tool), which would make the whole file unloadable; such a header is read
/// again with those integers taken as text. The file is not changed.
pub fn from_yaml<T: serde::de::DeserializeOwned>(yaml: &str) -> Result<T, serde_yaml::Error> {
    match serde_yaml::from_str(yaml) {
        Err(e) if e.to_string().contains("128") => {
            serde_yaml::from_str(&quote_big_ints(yaml)).map_err(|_| e)
        }
        other => other,
    }
}

/// `yaml` with every plain integer of `BIG_INT_DIGITS` or more digits
/// quoted, when it stands alone as a value (after `: `, `- `, `[`, `,`).
fn quote_big_ints(yaml: &str) -> String {
    static NUMBER: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let number = NUMBER.get_or_init(|| {
        regex::Regex::new(&format!("[+-]?[0-9]{{{BIG_INT_DIGITS},}}")).expect("valid regex")
    });
    let mut out = String::with_capacity(yaml.len() + 16);
    let mut cursor = 0;
    for m in number.find_iter(yaml) {
        let before = yaml[..m.start()].chars().next_back();
        let after = yaml[m.end()..].chars().next();
        let starts = matches!(before, None | Some(' ' | '\t' | '\n' | '[' | ','));
        let ends = matches!(
            after,
            None | Some(' ' | '\t' | '\r' | '\n' | ',' | ']' | '}')
        );
        if starts && ends {
            out.push_str(&yaml[cursor..m.start()]);
            out.push('\'');
            out.push_str(m.as_str());
            out.push('\'');
            cursor = m.end();
        }
    }
    out.push_str(&yaml[cursor..]);
    out
}

pub fn join(yaml: &str, body: &str) -> String {
    let yaml = yaml.trim_end_matches('\n');
    let body = body.trim_start_matches('\n');
    if body.is_empty() {
        format!("---\n{yaml}\n---\n")
    } else {
        format!("---\n{yaml}\n---\n\n{body}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_lf_and_crlf() {
        assert_eq!(split("---\na: 1\n---\nbody"), Ok(("a: 1\n", "body")));
        assert_eq!(
            split("---\r\na: 1\r\n---\r\nbody"),
            Ok(("a: 1\r\n", "body"))
        );
    }

    #[test]
    fn empty_body_is_ok() {
        assert_eq!(split("---\na: 1\n---"), Ok(("a: 1\n", "")));
        assert_eq!(split("---\na: 1\n---\n"), Ok(("a: 1\n", "")));
    }

    #[test]
    fn bom_is_ignored() {
        assert_eq!(split("\u{feff}---\na: 1\n---\n"), Ok(("a: 1\n", "")));
    }

    #[test]
    fn errors() {
        assert_eq!(split("hello"), Err(FrontmatterError::MissingOpen));
        assert_eq!(split("---\na: 1\n"), Err(FrontmatterError::MissingClose));
    }

    #[test]
    fn fences_are_exactly_three_dashes() {
        // No trailing spaces on either fence.
        assert_eq!(
            split("--- \na: 1\n---\n"),
            Err(FrontmatterError::MissingOpen)
        );
        assert_eq!(
            split("---\t\na: 1\n---\n"),
            Err(FrontmatterError::MissingOpen)
        );
        assert_eq!(
            split("---\na: 1\n--- \n"),
            Err(FrontmatterError::MissingClose)
        );
        assert_eq!(
            split("---\na: 1\n ---\n"),
            Err(FrontmatterError::MissingClose)
        );
        assert_eq!(
            split("---\na: 1\n----\n"),
            Err(FrontmatterError::MissingClose)
        );
        // A `--- ` line is not the close; the exact one after it is.
        assert_eq!(
            split("---\na: 1\n--- \nb: 2\n---\nbody"),
            Ok(("a: 1\n--- \nb: 2\n", "body"))
        );
    }

    #[test]
    fn integers_wider_than_64_bits_are_read_as_text() {
        let yaml = "big: 123456789012345678901234567890\nlist: [1, -98765432109876543210987]\nsmall: 42\nword: x123456789012345678901234567890\n";
        assert!(serde_yaml::from_str::<serde_yaml::Value>(yaml).is_err());
        let value: serde_yaml::Value = from_yaml(yaml).unwrap();
        assert_eq!(value["big"], "123456789012345678901234567890");
        assert_eq!(value["list"][1], "-98765432109876543210987");
        assert_eq!(value["small"], 42);
        assert_eq!(value["word"], "x123456789012345678901234567890");
        // Fits in 64 bits: still a number.
        let fits: serde_yaml::Value = from_yaml("n: 1234567890123456789\n").unwrap();
        assert!(fits["n"].is_number());
        assert!(from_yaml::<serde_yaml::Value>("a: [\n").is_err());
    }

    #[test]
    fn join_is_inverse_of_split() {
        let text = join("a: 1", "body\n");
        assert_eq!(text, "---\na: 1\n---\n\nbody\n");
        assert_eq!(split(&text), Ok(("a: 1\n", "\nbody\n")));
        assert_eq!(join("a: 1\n", ""), "---\na: 1\n---\n");
    }
}
