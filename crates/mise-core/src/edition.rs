//! 发行版（edition）解析。
//!
//! 背景：`mise ls-remote --json` 只返回 `version` 与 `created_at`，**没有发行版字段**；
//! 发行版编码在版本字符串的前缀里（`cpython-3.12.0`、`pypy3.7-7.3.4`、`temurin-21.0.1`）。
//! 因此这一层只能做前缀解析，规则见 ADR-0016。
//!
//! 刻意不维护白名单：新发行版出现时不需要改代码。代价是启发式，
//! 必须用代表性字符串锁住测试，避免把版本号误判成发行版。

/// 从版本字符串解析发行版前缀；无法判定时返回 `None`（视为该工具的默认发行版）。
///
/// 规则：
/// 1. 取第一个 `-` 之前的片段；
/// 2. 片段必须以 ASCII 字母开头——以数字开头的是版本号（`20.11.0-rc1`）；
/// 3. `v` / `V` 紧跟数字的同样视为版本号（`v1.2.3-rc1`）。
///
/// 空字符串、无 `-`、前缀为空都返回 `None`。
pub fn from_version(version: &str) -> Option<String> {
    let version = version.trim();
    let (prefix, _) = version.split_once('-')?;
    if prefix.is_empty() {
        return None;
    }

    let mut chars = prefix.chars();
    let first = chars.next()?;
    if !first.is_ascii_alphabetic() {
        return None;
    }

    let rest = chars.as_str();
    if matches!(first, 'v' | 'V') && rest.starts_with(|c: char| c.is_ascii_digit()) {
        return None;
    }

    Some(prefix.to_string())
}

#[cfg(test)]
mod tests {
    use super::from_version;

    #[test]
    fn reads_common_edition_prefixes() {
        assert_eq!(from_version("cpython-3.12.0").as_deref(), Some("cpython"));
        assert_eq!(from_version("pypy3.7-7.3.4").as_deref(), Some("pypy3.7"));
        assert_eq!(
            from_version("temurin-21.0.1+12").as_deref(),
            Some("temurin")
        );
        assert_eq!(from_version("graalpy-24.1.0").as_deref(), Some("graalpy"));
    }

    #[test]
    fn leaves_plain_versions_without_edition() {
        assert_eq!(from_version("20.11.0"), None);
        assert_eq!(from_version("3.13.0a1"), None);
        assert_eq!(from_version("2026.12.4"), None);
        assert_eq!(from_version(""), None);
        assert_eq!(from_version("   "), None);
        assert_eq!(from_version("-3.0"), None);
    }

    #[test]
    fn does_not_mistake_pre_release_suffixes_for_editions() {
        assert_eq!(from_version("20.11.0-rc1"), None);
        assert_eq!(from_version("1.0.0-beta.2"), None);
        assert_eq!(from_version("v1.2.3-rc1"), None);
        assert_eq!(from_version("V2.0.0-alpha"), None);
    }
}
