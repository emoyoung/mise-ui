//! 真实环境验证：需要本机已安装 mise。
//!
//! 默认忽略，避免 CI 因缺少 mise 失败；在有 mise 的机器上显式运行：
//! `cargo test -p mise-core --test live -- --ignored --nocapture`
//!
//! 这组测试的意义是证明「适配层对真实 CLI 输出成立」，而不只是对夹具成立。

#[test]
#[ignore = "requires a real mise installation on PATH or MISE_UI_MISE_BIN"]
fn detects_real_mise_installation() {
    let info = mise_core::detect_mise().expect("detect_mise should succeed against real mise");

    println!("binary   : {}", info.binary_path);
    println!("version  : {}", info.version);
    println!("platform : {:?}", info.platform);
    println!("method   : {:?}", info.install_method);
    println!("shell    : {:?}", info.shell);
    println!("data dir : {:?}", info.data_dir);
    println!("warnings : {}", info.warnings.len());

    assert!(!info.binary_path.is_empty());
    assert!(!info.version.is_empty());
    assert!(
        info.version.contains("20"),
        "unexpected version: {}",
        info.version
    );
}

#[test]
#[ignore = "requires a real mise installation on PATH or MISE_UI_MISE_BIN"]
fn reads_real_installed_tools() {
    let tools = mise_core::list_tools().expect("list_tools should succeed against real mise");

    println!("tools: {}", tools.len());
    for tool in &tools {
        for version in &tool.versions {
            println!(
                "  {:<24} {:<32} requested={:?} source={:?} active={}",
                tool.name,
                version.version,
                version.requested_version,
                version.source,
                version.active
            );
        }
    }

    assert!(!tools.is_empty(), "expected at least one installed tool");

    // 真实环境里至少应有一个条目带 install_path；否则说明契约又被改坏了。
    let with_install_path = tools
        .iter()
        .flat_map(|tool| tool.versions.iter())
        .filter(|version| version.install_path.is_some())
        .count();
    assert!(
        with_install_path > 0,
        "no install_path parsed from real mise ls --json"
    );
}

#[test]
#[ignore = "requires a real mise installation on PATH or MISE_UI_MISE_BIN, network, and a global config"]
fn checks_real_global_updates_and_plans_without_modifying_config() {
    let report = mise_core::check_tool_updates().expect("check_tool_updates should succeed");
    println!("items: {}", report.items.len());
    for item in &report.items {
        println!(
            "  item {} {} -> {} requested={} policy={:?} line={:?}",
            item.tool, item.current, item.target, item.requested, item.policy, item.line_request
        );
    }
    for candidate in &report.line_candidates {
        println!(
            "  line {} {} -> {} ({} -> {})",
            candidate.tool,
            candidate.current,
            candidate.target,
            candidate.current_line,
            candidate.target_line
        );
    }
    for warning in &report.warnings {
        println!("  warning: {warning}");
    }

    if let Some(item) = report
        .items
        .iter()
        .find(|item| item.policy != mise_core::UpdatePolicy::Exact)
    {
        let plan = mise_core::plan_upgrade(vec![mise_core::UpgradeSelection {
            tool: item.tool.clone(),
            mode: mise_core::UpgradeMode::Request,
            line_request: None,
            current: Some(item.current.clone()),
            expected_target: Some(item.target.clone()),
        }])
        .expect("request-mode plan should succeed");
        assert_eq!(plan.items[0].target, item.target);
        assert!(!plan.items[0].writes_config);
        assert!(!plan.items[0].args.iter().any(|arg| arg == "--bump"));
    }

    if let Some(item) = report
        .items
        .iter()
        .find(|item| item.policy == mise_core::UpdatePolicy::Exact && item.line_request.is_some())
    {
        let line = item.line_request.clone().expect("line request");
        let plan = mise_core::plan_upgrade(vec![mise_core::UpgradeSelection {
            tool: item.tool.clone(),
            mode: mise_core::UpgradeMode::Line,
            line_request: Some(line),
            current: Some(item.current.clone()),
            expected_target: Some(item.target.clone()),
        }])
        .expect("line-mode plan should succeed");
        assert_eq!(plan.items[0].target, item.target);
        assert!(plan.items[0].writes_config);
        assert!(plan.items[0].display.contains("@"));
        assert!(!plan.items[0].args.iter().any(|arg| arg == "--bump"));

        let exact_plan = mise_core::plan_upgrade(vec![mise_core::UpgradeSelection {
            tool: item.tool.clone(),
            mode: mise_core::UpgradeMode::Exact,
            line_request: item.line_request.clone(),
            current: Some(item.current.clone()),
            expected_target: Some(item.target.clone()),
        }])
        .expect("exact-lock plan should succeed");
        assert_eq!(exact_plan.items[0].target, item.target);
        assert!(exact_plan.items[0].args.iter().any(|arg| arg == "--pin"));
        assert!(exact_plan.items[0].writes_config);
    }

    if let Some(candidate) = report.line_candidates.first() {
        let plan = mise_core::plan_upgrade(vec![mise_core::UpgradeSelection {
            tool: candidate.tool.clone(),
            mode: mise_core::UpgradeMode::Line,
            line_request: Some(candidate.target_line.clone()),
            current: Some(candidate.current.clone()),
            expected_target: Some(candidate.target.clone()),
        }])
        .expect("cross-line plan should succeed");
        assert_eq!(plan.items[0].target, candidate.target);
        assert!(plan.items[0].writes_config);
        assert!(!plan.items[0].args.iter().any(|arg| arg == "--bump"));
    }
}

#[test]
#[ignore = "requires a real mise installation on PATH or MISE_UI_MISE_BIN"]
fn reads_real_registry_entries() {
    let entries = mise_core::list_registry().expect("list_registry should succeed");

    println!("registry entries: {}", entries.len());
    assert!(!entries.is_empty());
}

/// M4-01：证据链检测必须与 `detect_mise` 的结论一致，且每条证据都非空。
#[test]
#[ignore = "requires a real mise installation on PATH or MISE_UI_MISE_BIN"]
fn detects_real_install_method_with_evidence() {
    let info = mise_core::detect_mise().expect("detect_mise should succeed");
    let report = mise_core::detect_install_method().expect("detect_install_method should succeed");

    println!("kind     : {:?}", report.kind);
    for item in &report.evidence {
        println!("  [{:?}] {}", item.kind, item.detail);
    }

    assert_eq!(
        report.kind.as_install_method(),
        info.install_method,
        "证据链结论与 MiseInfo.install_method 必须一致"
    );
    assert!(!report.evidence.is_empty());
    assert!(report.evidence.iter().all(|item| !item.detail.is_empty()));
}
