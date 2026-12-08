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
/// 规则：按 `-` 切段，从前往后累积「不像版本号」的段，直到遇到第一个版本段（数字开头，
/// 或 `v` + 数字）；剩余部分才是版本号。累积为空、或没有剩余版本号，都返回 `None`。
///
/// 之所以按段累积而不是「取第一个 `-` 之前」：java 的真实版本形如
/// `graalvm-community-innovation-25.0.3`，只取第一段会把多个不同发行版塌缩成 `graalvm`，
/// 导致清单判重把不同实现当成同一项（ADR-0016）。
pub fn from_version(version: &str) -> Option<String> {
    let version = version.trim();
    let mut segments = version.split('-');
    let mut taken: Vec<&str> = Vec::new();

    for segment in segments.by_ref() {
        if segment.is_empty() || starts_like_version(segment) {
            break;
        }
        taken.push(segment);
    }

    if taken.is_empty() {
        return None;
    }

    // 全部段落都被当成发行版、没有留下版本号，说明这本身就是一个单词型版本，不算发行版。
    if taken.len() == version.split('-').count() {
        return None;
    }

    Some(taken.join("-"))
}

/// 版本字符串里「版本号」部分的起点，即去掉发行版前缀后的剩余部分。
///
/// 预检需要比较版本高低（`25.0.4+101.0.LTS` 与 `graalvm-community-17.0.7` 的核心都是数字段），
/// 但发行版前缀本身也含数字（`pypy3.7-7.3.4`），不能直接对整串取数字。这里复用与
/// [`from_version`] 相同的分段规则，保证「发行版」与「版本号」的切分只有一套事实。
pub fn version_part(version: &str) -> &str {
    let mut offset = 0;
    for segment in version.split('-') {
        if segment.is_empty() || starts_like_version(segment) {
            break;
        }
        offset += segment.len() + 1;
    }
    version.get(offset..).unwrap_or("")
}

/// 段落是否像版本号：数字开头，或 `v` / `V` 紧跟数字（`v1.2.3`）。
fn starts_like_version(segment: &str) -> bool {
    let mut chars = segment.chars();
    match chars.next() {
        None => true,
        Some(first) if first.is_ascii_digit() => true,
        Some(first) if matches!(first, 'v' | 'V') => chars
            .next()
            .map(|next| next.is_ascii_digit())
            .unwrap_or(true),
        Some(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::{from_version, version_part};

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

    /// java 的发行版名可能有多段，不能只取第一个 `-` 之前的部分。
    #[test]
    fn keeps_multi_segment_edition_names_intact() {
        assert_eq!(
            from_version("graalvm-community-innovation-25.0.3").as_deref(),
            Some("graalvm-community-innovation")
        );
        assert_eq!(
            from_version("graalvm-community-17.0.7").as_deref(),
            Some("graalvm-community")
        );
        assert_eq!(from_version("liberica-21.0.1").as_deref(), Some("liberica"));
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

    /// `version_part` 必须与发行版解析同源：前缀切掉之后剩下的才是版本号。
    #[test]
    fn version_part_drops_the_edition_prefix() {
        assert_eq!(version_part("temurin-21.0.1+12"), "21.0.1+12");
        assert_eq!(version_part("pypy3.7-7.3.4"), "7.3.4");
        assert_eq!(
            version_part("graalvm-community-innovation-25.0.3"),
            "25.0.3"
        );
        assert_eq!(version_part("24.21.0"), "24.21.0");
        assert_eq!(version_part("20.11.0-rc1"), "20.11.0-rc1");
        // 纯单词型版本没有版本段，剩余为空，交给调用方降级处理。
        assert_eq!(version_part("nightly"), "");
    }
}
