//! 推荐组合：数据驱动的模板，不是页面。
//!
//! 三条产品约束（PRODUCT.md「从推荐组合挑选」）落在这里：
//! 1. 组合是**数据**：正文随 `presets.json` 走，界面只负责展示与筛选；
//! 2. 组合**不直接安装**：这里只产出清单项，执行仍走统一清单（ADR-0004）；
//! 3. 组合可以被**逐项取消**，所以模型允许任意子集，没有「必须装完」的字段。
//!
//! 校验为什么不在这里查网络：`mise ls-remote` 会联网，而分类列表必须离线可开
//! （ADR-0011）。因此 `validate` 接受一个可选的已知工具集合：调用方有 registry
//! 快照时传入，就能报出「工具不存在」；没有快照时只做结构校验，并在结果里如实反映。

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::{BasketItem, Error, Scope};

/// 组合数据的结构版本；字段变化时递增。
pub const SCHEMA_VERSION: u32 = 1;

/// 编译期内嵌：组合数据随二进制发布，不依赖安装目录或用户文件。
const CATALOG_JSON: &str = include_str!("presets.json");

/// 分类。`Other` 兜住未来新增分类，避免旧版本界面把新数据整条丢掉。
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PresetCategory {
    Web,
    Java,
    Python,
    Rust,
    Other,
}

impl PresetCategory {
    /// 未知分类按 `Other` 处理，不静默丢弃。
    fn normalize(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "web" => Self::Web,
            "java" => Self::Java,
            "python" => Self::Python,
            "rust" => Self::Rust,
            _ => Self::Other,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetItem {
    pub tool: String,
    /// `None` 表示不指定版本，交给 mise 解析 latest。
    #[serde(default)]
    pub version: Option<String>,
    /// 发行版，例如 `temurin`、`cpython`；与清单判重键同源（ADR-0016）。
    #[serde(default)]
    pub edition: Option<String>,
}

impl PresetItem {
    fn normalized(mut self) -> Self {
        self.tool = self.tool.trim().to_string();
        self.version = trim_option(self.version);
        self.edition = trim_option(self.edition);
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: String,
    pub name: String,
    /// 用字符串接收再归一，未知分类归入 `Other` 而不是解析失败。
    #[serde(deserialize_with = "deserialize_category")]
    pub category: PresetCategory,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub items: Vec<PresetItem>,
}

impl Preset {
    fn normalized(mut self) -> Self {
        self.id = self.id.trim().to_string();
        self.name = self.name.trim().to_string();
        self.summary = self.summary.trim().to_string();
        self.items = self.items.into_iter().map(PresetItem::normalized).collect();
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetCatalog {
    #[serde(default = "schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub presets: Vec<Preset>,
}

fn schema_version() -> u32 {
    SCHEMA_VERSION
}

fn deserialize_category<'de, D>(deserializer: D) -> Result<PresetCategory, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let raw = String::deserialize(deserializer)?;
    Ok(PresetCategory::normalize(&raw))
}

fn trim_option(value: Option<String>) -> Option<String> {
    value
        .map(|inner| inner.trim().to_string())
        .filter(|inner| !inner.is_empty())
}

/// 内嵌组合数据。解析失败属于打包错误，不是用户数据错误。
pub fn catalog() -> Result<PresetCatalog, Error> {
    parse_catalog(CATALOG_JSON)
}

/// 解析任意组合 JSON，供夹具与被测数据复用。
pub fn parse_catalog(json: &str) -> Result<PresetCatalog, Error> {
    let catalog: PresetCatalog = serde_json::from_str(json).map_err(|error| Error::Json {
        context: "presets".to_string(),
        message: error.to_string(),
    })?;
    Ok(PresetCatalog {
        schema_version: SCHEMA_VERSION,
        presets: catalog
            .presets
            .into_iter()
            .map(Preset::normalized)
            .collect(),
    })
}

/// 校验问题类型。前端按这些码组中文，不在这里写文案。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PresetIssueKind {
    /// 同一份数据里出现重复 id，界面按下标定位会出错。
    DuplicateId,
    /// 组合没有任何可选项；与「全部已装」不是一回事。
    EmptyPreset,
    /// 工具名为空。
    EmptyTool,
    /// 版本里含空白，拼出来的 spec 一定失败。
    VersionHasSpace,
    /// 指定了发行版却没有版本：`mise use java@temurin-latest` 不是合法目标。
    EditionWithoutVersion,
    /// 同一组合内出现重复项（工具 + 版本 + 发行版相同）。
    DuplicateItem,
    /// 工具不在已知 registry 快照里（仅在调用方提供快照时产生）。
    UnknownTool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetIssue {
    pub preset_id: String,
    /// `None` 表示问题在组合级别，不在某一项上。
    pub item_index: Option<usize>,
    pub kind: PresetIssueKind,
    /// 人可读的上下文（哪个工具、哪个值），不含建议动作。
    pub detail: String,
}

/// 结构 + 可选的存在性校验。
///
/// `known_tools` 为 `None` 表示调用方没有 registry 快照，此时**不**产出
/// `UnknownTool`；界面必须把这种状态说成「未校验」，不能说成「全部存在」。
pub fn validate(
    catalog: &PresetCatalog,
    known_tools: Option<&BTreeSet<String>>,
) -> Vec<PresetIssue> {
    let mut issues = Vec::new();
    let mut seen_ids: BTreeSet<String> = BTreeSet::new();

    for preset in &catalog.presets {
        if !seen_ids.insert(preset.id.clone()) {
            issues.push(PresetIssue {
                preset_id: preset.id.clone(),
                item_index: None,
                kind: PresetIssueKind::DuplicateId,
                detail: format!("组合 id 重复：{}", preset.id),
            });
        }

        if preset.items.is_empty() {
            issues.push(PresetIssue {
                preset_id: preset.id.clone(),
                item_index: None,
                kind: PresetIssueKind::EmptyPreset,
                detail: "组合没有任何可选项".to_string(),
            });
        }

        let mut seen_items: BTreeSet<(String, Option<String>, Option<String>)> = BTreeSet::new();

        for (index, item) in preset.items.iter().enumerate() {
            if item.tool.is_empty() {
                issues.push(PresetIssue {
                    preset_id: preset.id.clone(),
                    item_index: Some(index),
                    kind: PresetIssueKind::EmptyTool,
                    detail: "工具名为空".to_string(),
                });
                continue;
            }

            if let Some(version) = &item.version {
                if version.chars().any(char::is_whitespace) {
                    issues.push(PresetIssue {
                        preset_id: preset.id.clone(),
                        item_index: Some(index),
                        kind: PresetIssueKind::VersionHasSpace,
                        detail: format!("{} 的版本含空白：{}", item.tool, version),
                    });
                }
            }

            if item.edition.is_some() && item.version.is_none() {
                issues.push(PresetIssue {
                    preset_id: preset.id.clone(),
                    item_index: Some(index),
                    kind: PresetIssueKind::EditionWithoutVersion,
                    detail: format!("{} 指定了发行版但未指定版本", item.tool),
                });
            }

            let key = (
                item.tool.clone(),
                item.version.clone(),
                item.edition.clone(),
            );
            if !seen_items.insert(key) {
                issues.push(PresetIssue {
                    preset_id: preset.id.clone(),
                    item_index: Some(index),
                    kind: PresetIssueKind::DuplicateItem,
                    detail: format!("{} 在同一组合里重复出现", item.tool),
                });
            }

            if let Some(known) = known_tools {
                if !known.contains(&item.tool) {
                    issues.push(PresetIssue {
                        preset_id: preset.id.clone(),
                        item_index: Some(index),
                        kind: PresetIssueKind::UnknownTool,
                        detail: format!("{} 不在 mise registry 快照里", item.tool),
                    });
                }
            }
        }
    }

    issues
}

/// 组合 → 清单项。来源记为 `preset:<id>`，便于清单展示「从哪来」（ADR-0004）。
///
/// 只做转换，不去重、不合并：与已有清单的合并规则属于 M3-04，必须只有一处实现。
pub fn to_basket_items(preset: &Preset) -> Vec<BasketItem> {
    let source = format!("preset:{}", preset.id);
    preset
        .items
        .iter()
        .filter(|item| !item.tool.is_empty())
        .map(|item| BasketItem {
            tool: item.tool.clone(),
            version: item.version.clone(),
            edition: item.edition.clone(),
            scope: Scope::Global,
            sources: vec![source.clone()],
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(json: &str) -> PresetCatalog {
        parse_catalog(json).expect("catalog parses")
    }

    #[test]
    fn embedded_catalog_is_valid_and_unique() {
        let catalog = catalog().expect("embedded catalog parses");

        assert_eq!(catalog.schema_version, SCHEMA_VERSION);
        assert!(
            catalog.presets.len() >= 4,
            "组合太少：{}",
            catalog.presets.len()
        );

        let ids: BTreeSet<&str> = catalog.presets.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids.len(), catalog.presets.len(), "内置组合 id 必须唯一");

        assert!(
            validate(&catalog, None).is_empty(),
            "内置组合不应有结构问题：{:?}",
            validate(&catalog, None)
        );
    }

    #[test]
    fn embedded_catalog_covers_planned_categories() {
        let catalog = catalog().expect("catalog parses");
        let categories: BTreeSet<PresetCategory> =
            catalog.presets.iter().map(|p| p.category).collect();

        for expected in [
            PresetCategory::Web,
            PresetCategory::Java,
            PresetCategory::Python,
            PresetCategory::Rust,
        ] {
            assert!(categories.contains(&expected), "缺少分类 {expected:?}");
        }
    }

    #[test]
    fn duplicate_preset_id_is_reported() {
        let catalog = parse(
            r#"{"presets":[
                {"id":"dup","name":"A","category":"web","items":[{"tool":"node"}]},
                {"id":"dup","name":"B","category":"web","items":[{"tool":"bun"}]}
            ]}"#,
        );

        let issues = validate(&catalog, None);
        assert!(issues
            .iter()
            .any(|issue| issue.kind == PresetIssueKind::DuplicateId));
    }

    #[test]
    fn empty_preset_is_reported() {
        let catalog =
            parse(r#"{"presets":[{"id":"empty","name":"空","category":"web","items":[]}]}"#);

        let issues = validate(&catalog, None);
        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].kind, PresetIssueKind::EmptyPreset);
        assert!(issues[0].item_index.is_none());
    }

    #[test]
    fn blank_tool_is_reported_and_skipped_elsewhere() {
        let catalog = parse(
            r#"{"presets":[{"id":"p","name":"P","category":"web","items":[{"tool":"  "},{"tool":"node"}]}]}"#,
        );

        let issues = validate(&catalog, None);
        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].kind, PresetIssueKind::EmptyTool);
        assert_eq!(issues[0].item_index, Some(0));

        let items = to_basket_items(&catalog.presets[0]);
        assert_eq!(items.len(), 1, "空工具名不应产出清单项");
    }

    #[test]
    fn version_with_space_is_reported() {
        let catalog = parse(
            r#"{"presets":[{"id":"p","name":"P","category":"web","items":[{"tool":"node","version":"24.21.0 "}]}]}"#,
        );

        // 归一化会先裁掉尾部空白，所以这个用例应在解析后无问题。
        assert!(validate(&catalog, None).is_empty());

        let catalog = parse(
            r#"{"presets":[{"id":"p","name":"P","category":"python","items":[{"tool":"python","version":"3.12 .0"}]}]}"#,
        );
        let issues = validate(&catalog, None);
        assert!(issues
            .iter()
            .any(|issue| issue.kind == PresetIssueKind::VersionHasSpace));
    }

    #[test]
    fn edition_without_version_is_reported() {
        let catalog = parse(
            r#"{"presets":[{"id":"p","name":"P","category":"java","items":[{"tool":"java","edition":"temurin"}]}]}"#,
        );

        let issues = validate(&catalog, None);
        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].kind, PresetIssueKind::EditionWithoutVersion);
    }

    #[test]
    fn duplicate_item_is_reported_but_different_edition_is_not() {
        let catalog = parse(
            r#"{"presets":[{"id":"p","name":"P","category":"python","items":[
                {"tool":"python","version":"3.12.0","edition":"cpython"},
                {"tool":"python","version":"3.12.0","edition":"pypy"},
                {"tool":"node","version":"24.21.0"},
                {"tool":"node","version":"24.21.0"}
            ]}]}"#,
        );

        let issues = validate(&catalog, None);
        assert_eq!(issues.len(), 1, "{issues:?}");
        assert_eq!(issues[0].kind, PresetIssueKind::DuplicateItem);
        assert_eq!(issues[0].item_index, Some(3));
    }

    #[test]
    fn unknown_tool_is_only_reported_when_snapshot_is_provided() {
        let catalog = parse(
            r#"{"presets":[{"id":"p","name":"P","category":"web","items":[{"tool":"node"},{"tool":"nope-not-a-tool"}]}]}"#,
        );

        assert!(validate(&catalog, None).is_empty());

        let known: BTreeSet<String> = ["node".to_string()].into_iter().collect();
        let issues = validate(&catalog, Some(&known));
        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].kind, PresetIssueKind::UnknownTool);
        assert_eq!(issues[0].item_index, Some(1));
    }

    #[test]
    fn items_carry_preset_source_and_keep_order() {
        let catalog = catalog().expect("catalog parses");
        let java = catalog
            .presets
            .iter()
            .find(|preset| preset.id == "java-backend")
            .expect("java preset exists");

        let items = to_basket_items(java);
        assert_eq!(items.len(), java.items.len());
        assert_eq!(items[0].tool, "java");
        assert_eq!(items[0].edition.as_deref(), Some("temurin"));
        assert_eq!(items[0].sources, vec!["preset:java-backend".to_string()]);
        assert_eq!(items[0].scope, Scope::Global);
    }

    #[test]
    fn unknown_category_falls_back_to_other() {
        let catalog = parse(
            r#"{"presets":[{"id":"p","name":"P","category":"gis","items":[{"tool":"node"}]}]}"#,
        );
        assert_eq!(catalog.presets[0].category, PresetCategory::Other);
    }

    #[test]
    fn broken_json_is_a_json_error() {
        let error = parse_catalog("{ not json").expect_err("broken json must fail");
        assert!(matches!(error, Error::Json { .. }), "{error:?}");
    }
}
