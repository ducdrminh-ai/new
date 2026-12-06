use std::path::Path;

use crate::db::files::FileCategory;

pub fn classify_file(path: &Path) -> (FileCategory, Option<String>) {
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();

    let lower_name = file_name.to_ascii_lowercase();
    match lower_name.as_str() {
        "makefile" | "gnumakefile" | "dockerfile" | "cmakelists.txt" | "justfile" | "rakefile"
        | "gemfile" | "podfile" | "vagrantfile" | ".gitignore" | ".gitattributes"
        | ".editorconfig" | ".env" | ".env.example" | "cargo.lock" => {
            return (FileCategory::Code, Some("text/plain".to_string()));
        }
        _ => {}
    }

    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        // Documents
        "pdf" => (FileCategory::Document, Some("application/pdf".to_string())),
        "md" | "markdown" => (FileCategory::Document, Some("text/markdown".to_string())),
        "txt" | "log" | "rst" | "org" | "tex" => {
            (FileCategory::Document, Some("text/plain".to_string()))
        }
        "csv" => (FileCategory::Document, Some("text/csv".to_string())),
        "tsv" => (
            FileCategory::Document,
            Some("text/tab-separated-values".to_string()),
        ),
        "docx" => (
            FileCategory::Document,
            Some(
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    .to_string(),
            ),
        ),
        "doc" => (
            FileCategory::Document,
            Some("application/msword".to_string()),
        ),
        "odt" => (
            FileCategory::Document,
            Some("application/vnd.oasis.opendocument.text".to_string()),
        ),
        "rtf" => (FileCategory::Document, Some("application/rtf".to_string())),
        "epub" => (
            FileCategory::Document,
            Some("application/epub+zip".to_string()),
        ),
        "xlsx" | "xls" | "ods" | "pptx" | "ppt" | "odp" => (FileCategory::Document, None),

        // Code & Config
        "rs" => (FileCategory::Code, Some("text/x-rust".to_string())),
        "py" | "pyi" => (FileCategory::Code, Some("text/x-python".to_string())),
        "c" | "h" => (FileCategory::Code, Some("text/x-c".to_string())),
        "cc" | "cpp" | "cxx" | "hpp" | "hh" => (FileCategory::Code, Some("text/x-c++".to_string())),
        "java" => (FileCategory::Code, Some("text/x-java-source".to_string())),
        "js" | "jsx" | "mjs" | "cjs" => (FileCategory::Code, Some("text/javascript".to_string())),
        "ts" | "tsx" | "mts" | "cts" => (FileCategory::Code, Some("text/typescript".to_string())),
        "json" | "jsonc" => (FileCategory::Code, Some("application/json".to_string())),
        "yaml" | "yml" => (FileCategory::Code, Some("application/yaml".to_string())),
        "toml" => (FileCategory::Code, Some("application/toml".to_string())),
        "xml" => (FileCategory::Code, Some("application/xml".to_string())),
        "html" | "htm" => (FileCategory::Code, Some("text/html".to_string())),
        "css" | "scss" | "sass" | "less" => (FileCategory::Code, Some("text/css".to_string())),
        "sh" | "bash" | "zsh" | "fish" => {
            (FileCategory::Code, Some("text/x-shellscript".to_string()))
        }
        "sql" => (FileCategory::Code, Some("application/sql".to_string())),
        "go" | "kt" | "kts" | "rb" | "php" | "swift" | "dart" | "lua" | "r" | "m" | "vue"
        | "svelte" | "astro" | "proto" | "graphql" | "gql" | "ini" | "cfg" | "conf" | "nix"
        | "zig" => (FileCategory::Code, Some("text/plain".to_string())),

        // Images
        "png" => (FileCategory::Image, Some("image/png".to_string())),
        "jpg" | "jpeg" => (FileCategory::Image, Some("image/jpeg".to_string())),
        "webp" => (FileCategory::Image, Some("image/webp".to_string())),
        "gif" => (FileCategory::Image, Some("image/gif".to_string())),
        "svg" => (FileCategory::Image, Some("image/svg+xml".to_string())),
        "bmp" => (FileCategory::Image, Some("image/bmp".to_string())),
        "ico" => (FileCategory::Image, Some("image/x-icon".to_string())),
        "tif" | "tiff" => (FileCategory::Image, Some("image/tiff".to_string())),
        "avif" => (FileCategory::Image, Some("image/avif".to_string())),
        "heic" | "jxl" => (FileCategory::Image, None),

        // Archives
        "zip" => (FileCategory::Archive, Some("application/zip".to_string())),
        "tar" => (FileCategory::Archive, Some("application/x-tar".to_string())),
        "gz" | "tgz" => (FileCategory::Archive, Some("application/gzip".to_string())),
        "bz2" | "tbz2" => (
            FileCategory::Archive,
            Some("application/x-bzip2".to_string()),
        ),
        "xz" | "txz" => (FileCategory::Archive, Some("application/x-xz".to_string())),
        "7z" => (
            FileCategory::Archive,
            Some("application/x-7z-compressed".to_string()),
        ),
        "rar" => (
            FileCategory::Archive,
            Some("application/vnd.rar".to_string()),
        ),
        "zst" => (FileCategory::Archive, Some("application/zstd".to_string())),
        "deb" | "rpm" | "appimage" => (FileCategory::Archive, None),

        _ => (FileCategory::Other, None),
    }
}

pub fn is_plain_text_document(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    matches!(
        ext.as_str(),
        "md" | "markdown" | "txt" | "log" | "csv" | "tsv" | "rst" | "org" | "tex"
    )
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::classify_file;
    use crate::db::files::FileCategory;

    #[test]
    fn classifies_extensions_and_special_filenames() {
        assert_eq!(
            classify_file(Path::new("/tmp/Paper.PDF")),
            (FileCategory::Document, Some("application/pdf".to_string()))
        );
        assert_eq!(
            classify_file(Path::new("/tmp/notes.md")).0,
            FileCategory::Document
        );
        assert_eq!(
            classify_file(Path::new("/tmp/main.rs")).0,
            FileCategory::Code
        );
        assert_eq!(
            classify_file(Path::new("/tmp/Makefile")).0,
            FileCategory::Code
        );
        assert_eq!(
            classify_file(Path::new("/tmp/Dockerfile")).0,
            FileCategory::Code
        );
        assert_eq!(
            classify_file(Path::new("/tmp/diagram.PNG")).0,
            FileCategory::Image
        );
        assert_eq!(
            classify_file(Path::new("/tmp/bundle.tar.gz")).0,
            FileCategory::Archive
        );
        assert_eq!(
            classify_file(Path::new("/tmp/weights.pt")).0,
            FileCategory::Other
        );
    }
}
