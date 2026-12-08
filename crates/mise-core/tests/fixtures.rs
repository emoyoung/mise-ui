//! 夹具驱动的解析契约测试。
//!
//! 夹具来自真实 `mise` 输出（2026.12.4，Windows），已做路径脱敏：
//! 用户目录统一替换为 `C:\Users\dev`。更新夹具时保持同样的脱敏规则。
//! 这些测试锁定两件事：字段命名与可选性（snake_case 输入），以及未知字段的容错。

use mise_core::contract;
use mise_core::{Basket, BasketItem, PreflightKind, PreflightReason, Scope};

const LS: &str = include_str!("fixtures/ls.json");
const DOCTOR: &str = include_str!("fixtures/doctor.json");
const REGISTRY: &str = include_str!("fixtures/registry.json");
const LS_REMOTE_NODE: &str = include_str!("fixtures/ls-remote-node.json");
const OUTDATED: &str = include_str!("fixtures/outdated.json");

#[test]
fn ls_fixture_exposes_requested_version_install_path_and_source() {
    let tools = contract::tools(LS).expect("ls fixture should parse");
    let bun = tools
        .iter()
        .find(|tool| tool.name == "bun")
        .expect("bun should be present");

    let version = &bun.versions[0];
    assert_eq!(version.version, "1.4.5");
    assert_eq!(version.requested_version.as_deref(), Some("1.4.5"));
    assert_eq!(
        version.install_path.as_deref(),
        Some(r"C:\Users\dev\AppData\Local\mise\data\installs\bun\1.4.5")
    );
    let source = version.source.as_ref().expect("source should be parsed");
    assert_eq!(source.source_type, "mise.toml");
    assert_eq!(
        source.path,
        r"C:\Users\dev\AppData\Local\mise\config\config.toml"
    );
}

#[test]
fn ls_fixture_keeps_optional_fields_optional() {
    let tools = contract::tools(LS).expect("ls fixture should parse");
    let java = tools
        .iter()
        .find(|tool| tool.name == "java")
        .expect("java should be present");

    let pinned = java
        .versions
        .iter()
        .find(|version| version.version.starts_with("temurin-17"))
        .expect("temurin 17 entry");

    assert_eq!(pinned.requested_version, None);
    assert_eq!(pinned.source, None);
    assert!(pinned.install_path.is_some());
    assert!(pinned.installed);
    assert!(!pinned.active);
}

#[test]
fn ls_fixture_ignores_unknown_fields() {
    let payload = r#"{
      "node": [
        {
          "version": "24.21.0",
          "requested_version": "24",
          "install_path": "C:\\tools\\node\\24.21.0",
          "installed": true,
          "active": true,
          "backend": "core",
          "future_flag": { "nested": [1, 2, 3] }
        }
      ],
      "future_tool_shape": []
    }"#;

    let tools = contract::tools(payload).expect("unknown fields must not break parsing");
    assert_eq!(tools.len(), 2);
    let node = tools.iter().find(|tool| tool.name == "node").expect("node");
    assert_eq!(node.versions[0].requested_version.as_deref(), Some("24"));
}

#[test]
fn ls_fixture_rejects_contract_drift_loudly() {
    let payload = r#"{ "node": [ { "reqested_version": "24" } ] }"#;
    assert!(
        contract::tools(payload).is_err(),
        "missing required field must fail instead of silently producing an empty row"
    );
}

#[test]
fn doctor_fixture_reports_installation_and_shell_state() {
    let doctor: serde_json::Value =
        serde_json::from_str(DOCTOR).expect("doctor fixture should be valid json");

    assert_eq!(doctor["self_update_available"], true);
    assert_eq!(doctor["shims_on_path"], true);
    assert_eq!(doctor["activated"], false);
    assert_eq!(doctor["build_info"]["target"], "x86_64-pc-windows-msvc");
    assert_eq!(
        doctor["config_files"][0],
        r"C:\Users\dev\AppData\Local\mise\config\config.toml"
    );
    assert!(doctor["warnings"].is_array());
}

#[test]
fn registry_fixture_parses_search_entries() {
    let entries = contract::registry(REGISTRY).expect("registry fixture should parse");
    assert!(!entries.is_empty());

    let first = &entries[0];
    assert!(!first.short.is_empty());
    assert!(!first.backends.is_empty());
    assert!(first.aliases.contains(&first.short) || !first.aliases.is_empty());
}

#[test]
fn ls_remote_fixture_parses_versions_with_timestamps() {
    let versions = contract::remote_versions(LS_REMOTE_NODE).expect("ls-remote fixture");
    assert_eq!(versions.len(), 4);
    assert_eq!(versions[0].version, "0.1.14");
    assert!(versions[0].created_at.is_some());
}

#[test]
fn outdated_fixture_treats_missing_bump_as_none() {
    let entries = contract::outdated(OUTDATED).expect("outdated fixture");
    assert_eq!(entries.len(), 2);

    let pnpm = entries
        .iter()
        .find(|tool| tool.name == "pnpm")
        .expect("pnpm");
    assert_eq!(pnpm.requested.as_deref(), Some("12"));
    assert_eq!(pnpm.current.as_deref(), Some("12.7.0"));
    assert_eq!(pnpm.latest.as_deref(), Some("12.27.0"));
    assert_eq!(pnpm.bump, None);
    assert!(pnpm.release_url.is_some());
}

#[test]
fn models_serialize_to_camel_case_for_the_frontend() {
    let tools = contract::tools(LS).expect("ls fixture should parse");
    let value = serde_json::to_value(&tools[0]).expect("serialize tool");

    let version = &value["versions"][0];
    assert!(version.get("requestedVersion").is_some());
    assert!(version.get("installPath").is_some());
    assert!(version.get("requested_version").is_none());
}

/// 预检直接吃真实 `mise ls` 快照：已装版本必须判为复用，未装版本不能冒充。
#[test]
fn preflight_classifies_the_real_ls_snapshot() {
    let tools = contract::tools(LS).expect("ls fixture should parse");

    let basket = Basket {
        schema_version: 1,
        items: vec![
            basket_item("node", Some("24.21.0"), None, Scope::Global),
            basket_item("node", Some("24.30.0"), None, Scope::Global),
            basket_item(
                "java",
                Some("temurin-17.0.20+101"),
                Some("temurin"),
                Scope::InstallOnly,
            ),
            basket_item("python", Some("3.13.0"), None, Scope::InstallOnly),
        ],
    };

    let report = mise_core::preflight::classify(&basket, &tools);
    assert_eq!(report.items.len(), 4);

    let node_current = &report.items[0];
    assert_eq!(node_current.kind, PreflightKind::Reuse);
    assert_eq!(node_current.reason, PreflightReason::AlreadyInstalled);
    assert_eq!(node_current.command, "mise use --global node@24.21.0");

    let node_newer = &report.items[1];
    assert_eq!(node_newer.kind, PreflightKind::Upgrade);
    assert_eq!(node_newer.related_version.as_deref(), Some("24.21.0"));

    // 发行版写明且已装 → 复用；范围是「仅安装」，命令不能写配置。
    let java = &report.items[2];
    assert_eq!(java.kind, PreflightKind::Reuse);
    assert_eq!(java.command, "mise install java@temurin-17.0.20+101");

    // 夹具里没有 python → 新装。
    let python = &report.items[3];
    assert_eq!(python.kind, PreflightKind::New);
    assert_eq!(python.reason, PreflightReason::ToolNotInstalled);

    assert_eq!(report.summary.reuse, 2);
    assert_eq!(report.summary.new, 1);
    assert_eq!(report.summary.upgrade, 1);
    assert_eq!(report.summary.config_writes, 2);
}

fn basket_item(
    tool: &str,
    version: Option<&str>,
    edition: Option<&str>,
    scope: Scope,
) -> BasketItem {
    BasketItem {
        tool: tool.to_string(),
        version: version.map(str::to_string),
        edition: edition.map(str::to_string),
        scope,
        sources: vec!["tools".to_string()],
    }
}
