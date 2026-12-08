//! 安装清单（basket）的数据模型与草稿持久化。
//!
//! 只负责「用户选了哪些工具、什么版本、什么范围」，不执行安装，也不决定 UI。
//! 规则来自 ADR-0004 / ADR-0005：
//! - 同一工具的同一版本 + 发行版只保留一项，重复加入时合并来源；
//! - 范围（全局 / 仅安装）逐项记录，写入前由 UI 展示；
//! - 草稿损坏时报错，不静默重置，避免用户误以为只装了一半。

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::Error;

/// 草稿结构版本；字段变化时递增，读取旧草稿时据此迁移。
pub const SCHEMA_VERSION: u32 = 1;

fn schema_version() -> u32 {
    SCHEMA_VERSION
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    /// `mise use --global`：写入全局配置。
    Global,
    /// `mise install`：只下载，不写配置。
    InstallOnly,
}

impl Default for Scope {
    fn default() -> Self {
        Self::Global
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BasketItem {
    pub tool: String,
    /// `None` 表示未指定版本（交给 mise 解析 latest）。
    #[serde(default)]
    pub version: Option<String>,
    /// JDK / Python 等发行版，例如 `temurin-25`。
    #[serde(default)]
    pub edition: Option<String>,
    #[serde(default)]
    pub scope: Scope,
    /// 来源入口，例如 `tools`、`preset:java`、`tray`；合并时去重保留。
    #[serde(default)]
    pub sources: Vec<String>,
}

impl BasketItem {
    pub fn new(tool: impl Into<String>, scope: Scope) -> Self {
        Self {
            tool: tool.into(),
            version: None,
            edition: None,
            scope,
            sources: Vec::new(),
        }
    }

    /// 判重键：同工具、同版本、同发行版视为同一项。
    fn key(&self) -> (String, Option<String>, Option<String>) {
        (
            self.tool.clone(),
            self.version.clone(),
            self.edition.clone(),
        )
    }

    fn normalized(mut self) -> Self {
        self.tool = self.tool.trim().to_string();
        self.version = trim_option(self.version);
        self.edition = trim_option(self.edition);
        let unique: BTreeSet<String> = self
            .sources
            .into_iter()
            .map(|source| source.trim().to_string())
            .filter(|source| !source.is_empty())
            .collect();
        self.sources = unique.into_iter().collect();
        self
    }
}

fn trim_option(value: Option<String>) -> Option<String> {
    value
        .map(|inner| inner.trim().to_string())
        .filter(|inner| !inner.is_empty())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Basket {
    #[serde(default = "schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub items: Vec<BasketItem>,
}

impl Default for Basket {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            items: Vec::new(),
        }
    }
}

impl Basket {
    /// 加入一项。同键已存在时合并来源，并以本次传入的范围为准（用户刚做的选择）。
    pub fn upsert(&mut self, item: BasketItem) -> Result<(), Error> {
        let item = item.normalized();
        if item.tool.is_empty() {
            return Err(Error::InvalidArgument {
                message: "basket item needs a tool name".to_string(),
            });
        }

        let key = item.key();
        if let Some(existing) = self.items.iter_mut().find(|entry| entry.key() == key) {
            existing.scope = item.scope;
            let merged: BTreeSet<String> = existing
                .sources
                .iter()
                .cloned()
                .chain(item.sources)
                .collect();
            existing.sources = merged.into_iter().collect();
        } else {
            self.items.push(item);
        }
        self.sort_items();
        Ok(())
    }

    pub fn remove(&mut self, tool: &str, version: Option<&str>, edition: Option<&str>) -> bool {
        let before = self.items.len();
        let target = (
            tool.trim().to_string(),
            version.map(str::to_string),
            edition.map(str::to_string),
        );
        self.items.retain(|item| item.key() != target);
        self.items.len() != before
    }

    /// 改范围；不是所有项都需要同一种范围，因此按键定位。
    pub fn set_scope(
        &mut self,
        tool: &str,
        version: Option<&str>,
        edition: Option<&str>,
        scope: Scope,
    ) -> bool {
        let target = (
            tool.trim().to_string(),
            version.map(str::to_string),
            edition.map(str::to_string),
        );
        match self.items.iter_mut().find(|item| item.key() == target) {
            Some(item) => {
                item.scope = scope;
                true
            }
            None => false,
        }
    }

    pub fn clear(&mut self) {
        self.items.clear();
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    /// 读取时做的防御性整理：去掉空工具名、合并重复项、统一排序。
    fn normalize(&mut self) {
        let items = std::mem::take(&mut self.items);
        for item in items {
            if item.tool.trim().is_empty() {
                continue;
            }
            // 忽略 upsert 的错误：空工具名已在上方过滤。
            let _ = self.upsert(item);
        }
        self.schema_version = SCHEMA_VERSION;
    }

    fn sort_items(&mut self) {
        self.items.sort_by(|a, b| {
            a.tool
                .to_lowercase()
                .cmp(&b.tool.to_lowercase())
                .then_with(|| a.version.cmp(&b.version))
                .then_with(|| a.edition.cmp(&b.edition))
        });
    }
}

/// 草稿路径由调用方决定（Tauri 层用应用数据目录），核心层不猜目录。
pub fn draft_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("basket.json")
}

/// 读取草稿。文件不存在视为首次使用，返回空清单；损坏则报错且不改动文件。
pub fn load_draft(path: &Path) -> Result<Basket, Error> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Basket::default()),
        Err(source) => {
            return Err(Error::Io {
                context: format!("could not read basket draft: {}", path.display()),
                source,
            })
        }
    };

    let mut basket: Basket = serde_json::from_str(&text).map_err(|error| Error::Json {
        context: format!("basket draft: {}", path.display()),
        message: error.to_string(),
    })?;
    basket.normalize();
    Ok(basket)
}

/// 原子写入：先写临时文件再替换，避免进程中断留下半个 JSON。
pub fn save_draft(path: &Path, basket: &Basket) -> Result<(), Error> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|source| Error::Io {
            context: format!("could not create basket directory: {}", parent.display()),
            source,
        })?;
    }

    let mut normalized = basket.clone();
    normalized.normalize();

    let text = serde_json::to_string_pretty(&normalized).map_err(|error| Error::Json {
        context: "basket draft".to_string(),
        message: error.to_string(),
    })?;

    let temp = path.with_extension("json.tmp");
    fs::write(&temp, text).map_err(|source| Error::Io {
        context: format!("could not write basket draft: {}", temp.display()),
        source,
    })?;
    fs::rename(&temp, path).map_err(|source| Error::Io {
        context: format!("could not replace basket draft: {}", path.display()),
        source,
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = env::temp_dir().join(format!(
            "mise-ui-basket-{tag}-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    fn item(tool: &str, version: Option<&str>) -> BasketItem {
        BasketItem {
            version: version.map(str::to_string),
            ..BasketItem::new(tool, Scope::Global)
        }
    }

    #[test]
    fn upsert_merges_same_tool_version_and_sources() {
        let mut basket = Basket::default();
        let mut first = item("node", Some("24.21.0"));
        first.sources = vec!["tools".to_string()];
        basket.upsert(first).expect("first");

        let mut second = item("node", Some("24.21.0"));
        second.sources = vec!["preset:web".to_string(), "tools".to_string()];
        basket.upsert(second).expect("second");

        assert_eq!(basket.len(), 1);
        assert_eq!(basket.items[0].sources, vec!["preset:web", "tools"]);
    }

    #[test]
    fn same_tool_with_different_edition_is_a_separate_item() {
        let mut basket = Basket::default();
        basket.upsert(item("java", Some("25"))).expect("first");

        let mut temurin = item("java", Some("25"));
        temurin.edition = Some("temurin.25".to_string());
        basket.upsert(temurin).expect("second");

        assert_eq!(basket.len(), 2);
    }

    #[test]
    fn upsert_updates_scope_to_the_latest_choice() {
        let mut basket = Basket::default();
        basket.upsert(item("node", None)).expect("first");

        let mut install_only = item("node", None);
        install_only.scope = Scope::InstallOnly;
        basket.upsert(install_only).expect("second");

        assert_eq!(basket.len(), 1);
        assert_eq!(basket.items[0].scope, Scope::InstallOnly);
    }

    #[test]
    fn upsert_rejects_blank_tool_names() {
        let mut basket = Basket::default();
        let result = basket.upsert(item("   ", None));

        assert!(matches!(result, Err(Error::InvalidArgument { .. })));
        assert!(basket.is_empty());
    }

    #[test]
    fn remove_and_set_scope_target_one_item() {
        let mut basket = Basket::default();
        basket.upsert(item("node", Some("24"))).expect("node 24");
        basket.upsert(item("node", Some("22"))).expect("node 22");

        assert!(basket.set_scope("node", Some("22"), None, Scope::InstallOnly));
        assert!(!basket.set_scope("node", Some("20"), None, Scope::InstallOnly));

        assert!(basket.remove("node", Some("22"), None));
        assert!(!basket.remove("node", Some("22"), None));
        assert_eq!(basket.len(), 1);
        assert_eq!(basket.items[0].version.as_deref(), Some("24"));
    }

    #[test]
    fn items_are_sorted_case_insensitively() {
        let mut basket = Basket::default();
        basket.upsert(item("Rust", None)).expect("rust");
        basket.upsert(item("bun", None)).expect("bun");
        basket.upsert(item("Node", None)).expect("node");

        let names: Vec<&str> = basket.items.iter().map(|it| it.tool.as_str()).collect();
        assert_eq!(names, vec!["bun", "Node", "Rust"]);
    }

    #[test]
    fn draft_roundtrips_through_disk() {
        let dir = temp_dir("roundtrip");
        let path = draft_path(&dir);

        let mut basket = Basket::default();
        let mut node = item("node", Some("24.21.0"));
        node.edition = Some("core".to_string());
        node.scope = Scope::InstallOnly;
        node.sources = vec!["tools".to_string()];
        basket.upsert(node).expect("node");

        save_draft(&path, &basket).expect("save");
        let loaded = load_draft(&path).expect("load");

        assert_eq!(loaded, basket);
        let text = fs::read_to_string(&path).expect("read");
        assert!(text.contains("\"schemaVersion\": 1"), "{text}");
        assert!(text.contains("\"installOnly\""), "{text}");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn missing_draft_is_an_empty_basket() {
        let dir = temp_dir("missing");
        let basket = load_draft(&dir.join("basket.json")).expect("missing draft");
        assert!(basket.is_empty());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn corrupt_draft_is_reported_and_left_untouched() {
        let dir = temp_dir("corrupt");
        let path = draft_path(&dir);
        fs::write(&path, "{ not json").expect("write");

        let result = load_draft(&path);
        assert!(matches!(result, Err(Error::Json { .. })), "{result:?}");
        assert_eq!(fs::read_to_string(&path).expect("read"), "{ not json");

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn loading_normalizes_foreign_drafts() {
        let dir = temp_dir("normalize");
        let path = draft_path(&dir);
        fs::write(
            &path,
            r#"{
              "items": [
                { "tool": "  node  ", "version": " 24 ", "sources": ["tools", "tools", " "], "scope": "global" },
                { "tool": "", "version": "1" },
                { "tool": "node", "version": "24", "sources": ["preset:web"], "scope": "global" }
              ]
            }"#,
        )
        .expect("write");

        let basket = load_draft(&path).expect("load");

        assert_eq!(basket.len(), 1);
        assert_eq!(basket.items[0].tool, "node");
        assert_eq!(basket.items[0].version.as_deref(), Some("24"));
        assert_eq!(basket.items[0].sources, vec!["preset:web", "tools"]);
        assert_eq!(basket.schema_version, SCHEMA_VERSION);

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn save_creates_missing_parent_directories() {
        let dir = temp_dir("nested");
        let path = dir.join("nested").join("deeper").join("basket.json");

        save_draft(&path, &Basket::default()).expect("save into new dir");
        assert!(path.is_file());

        fs::remove_dir_all(&dir).ok();
    }
}
