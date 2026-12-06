use std::path::Path;

use globset::{Glob, GlobSet, GlobSetBuilder};

use crate::error::AppError;

#[derive(Debug, Clone)]
pub struct ExclusionMatcher {
    component_globs: GlobSet,
    path_globs: GlobSet,
}

impl ExclusionMatcher {
    pub fn new(patterns: &[String]) -> Result<Self, AppError> {
        let mut comp_builder = GlobSetBuilder::new();
        let mut path_builder = GlobSetBuilder::new();

        for raw in patterns {
            let trimmed = raw.trim().replace('\\', "/");
            let clean = trimmed.trim_matches('/');
            if clean.is_empty() {
                continue;
            }

            if !clean.contains('/') {
                let comp_glob = Glob::new(clean).map_err(|err| {
                    AppError::InvalidInput(format!("Invalid exclusion pattern '{clean}': {err}"))
                })?;
                comp_builder.add(comp_glob);
            }

            let path_glob = Glob::new(clean).map_err(|err| {
                AppError::InvalidInput(format!("Invalid exclusion pattern '{clean}': {err}"))
            })?;
            path_builder.add(path_glob);

            if let Ok(desc_glob) = Glob::new(&format!("{clean}/**")) {
                path_builder.add(desc_glob);
            }

            if !clean.starts_with("**/") {
                if let Ok(nested) = Glob::new(&format!("**/{clean}")) {
                    path_builder.add(nested);
                }
                if let Ok(nested_desc) = Glob::new(&format!("**/{clean}/**")) {
                    path_builder.add(nested_desc);
                }
            }
        }

        let component_globs = comp_builder
            .build()
            .map_err(|err| AppError::InvalidInput(format!("Exclusion build error: {err}")))?;
        let path_globs = path_builder
            .build()
            .map_err(|err| AppError::InvalidInput(format!("Exclusion build error: {err}")))?;

        Ok(Self {
            component_globs,
            path_globs,
        })
    }

    pub fn is_excluded(&self, root: &Path, candidate: &Path) -> bool {
        #[cfg(unix)]
        {
            for forbidden in ["/proc", "/sys", "/dev", "/run"] {
                let forbidden_path = Path::new(forbidden);
                if candidate == forbidden_path || candidate.starts_with(forbidden_path) {
                    return true;
                }
            }
        }

        let Ok(rel) = candidate.strip_prefix(root) else {
            return false;
        };

        if rel.as_os_str().is_empty() {
            return false;
        }

        for component in rel.components() {
            if let std::path::Component::Normal(name) = component {
                let name_str = name.to_string_lossy();
                if self.component_globs.is_match(name_str.as_ref()) {
                    return true;
                }
            }
        }

        let rel_normalized = rel.to_string_lossy().replace('\\', "/");
        self.path_globs.is_match(&rel_normalized)
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::ExclusionMatcher;

    #[test]
    fn matches_component_names_relative_subpaths_and_globs() {
        let patterns = vec![
            "node_modules".to_string(),
            ".git".to_string(),
            "dist".to_string(),
            "data/cache".to_string(),
            "*.tmp".to_string(),
        ];
        let matcher = ExclusionMatcher::new(&patterns).expect("valid matcher");
        let root = Path::new("/projects/demo");

        assert!(!matcher.is_excluded(root, root));
        assert!(matcher.is_excluded(root, Path::new("/projects/demo/node_modules")));
        assert!(matcher.is_excluded(root, Path::new("/projects/demo/packages/web/node_modules")));
        assert!(matcher.is_excluded(root, Path::new("/projects/demo/.git/objects")));
        assert!(matcher.is_excluded(root, Path::new("/projects/demo/dist/index.js")));
        assert!(matcher.is_excluded(root, Path::new("/projects/demo/data/cache/items.bin")));
        assert!(matcher.is_excluded(root, Path::new("/projects/demo/notes/draft.tmp")));
        assert!(!matcher.is_excluded(root, Path::new("/projects/demo/src/main.rs")));
        assert!(!matcher.is_excluded(root, Path::new("/projects/demo/data/train.csv")));
    }

    #[test]
    fn rejects_invalid_glob_syntax() {
        let err = ExclusionMatcher::new(&["[unclosed".to_string()]).expect_err("invalid glob");
        assert_eq!(err.code(), "INVALID_INPUT");
    }
}
