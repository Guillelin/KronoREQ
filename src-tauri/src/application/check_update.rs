use serde::{Deserialize, Serialize};

/// Lo que devuelve la API de releases de GitHub (solo los campos que usamos).
#[derive(Debug, Deserialize)]
pub struct Release {
    pub tag_name: String,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub body: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub url: String,
    pub notes: String,
}

fn parts(version: &str) -> [u64; 3] {
    let mut out = [0; 3];
    for (slot, n) in out.iter_mut().zip(version.trim_start_matches('v').split(['.', '-'])) {
        *slot = n.parse().unwrap_or(0);
    }
    out
}

/// `a` es posterior a `b`, comparando mayor.menor.parche.
pub fn is_newer(a: &str, b: &str) -> bool {
    parts(a) > parts(b)
}

/// La release publicada más alta si supera a `current`; borradores y pre-releases no cuentan.
pub fn newest_release(releases: &[Release], current: &str) -> Option<UpdateInfo> {
    releases
        .iter()
        .filter(|r| !r.draft && !r.prerelease)
        .max_by_key(|r| parts(&r.tag_name))
        .filter(|r| is_newer(&r.tag_name, current))
        .map(|r| UpdateInfo {
            version: r.tag_name.trim_start_matches('v').to_string(),
            url: r.html_url.clone(),
            notes: r.body.clone().unwrap_or_default(),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, draft: bool, prerelease: bool) -> Release {
        Release { tag_name: tag.into(), draft, prerelease, html_url: format!("https://x/{tag}"), body: None }
    }

    #[test]
    fn compares_semver_numerically() {
        assert!(is_newer("v0.10.0", "0.9.9"));
        assert!(!is_newer("v0.1.0", "0.1.0"));
        assert!(!is_newer("0.1.0", "0.2.0"));
    }

    #[test]
    fn picks_highest_published_release_only_if_newer() {
        let releases = [release("v0.3.0", true, false), release("v0.2.1", false, false), release("v0.2.5", false, true), release("v0.1.0", false, false)];
        let update = newest_release(&releases, "0.1.0").unwrap();
        assert_eq!((update.version.as_str(), update.url.as_str()), ("0.2.1", "https://x/v0.2.1"));
        assert!(newest_release(&releases, "0.2.1").is_none());
        assert!(newest_release(&[], "0.1.0").is_none());
    }
}
