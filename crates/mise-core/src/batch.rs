//! 批量安装（M2-05）：串行队列、逐项事件、取消后剩余项标记「未执行」。
//!
//! 设计与边界（ADR-0019）：
//! - **串行**：一次只跑一个 `mise` 进程，日志与退出码归属清晰；并行留到以后且默认关闭；
//! - **取消是结果，不是错误**：当前项标 `cancelled`，剩余项 `skipped`，不报失败；
//! - **事件出口是 trait**（[`BatchSink`]）：生产用它推 Tauri 事件，测试用记录器，规则本身不依赖 IPC；
//! - 每个「项」仍复用 M2-04 的 [`InstallPlan`]：批量不重新定义范围与命令。

use std::path::Path;

use serde::Serialize;

use crate::basket::{Basket, BasketItem, Scope};
use crate::install::{self, InstallOutcome, InstallPlan, InstallStatus};
use crate::model::{MiseInfo, ToolInstall};
use crate::preflight::{self, PreflightKind, PreflightSummary};
use crate::stream::{self, CancelFlag, Runner, StreamKind};
use crate::Error;

/// 一批计划 + 汇总：界面在确认前展示「几项、会写几次配置、几项需确认」。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchPlan {
    pub plans: Vec<InstallPlan>,
    pub summary: PreflightSummary,
    /// 需要显式确认的项数（预检为「需确认」）。
    pub requires_confirmation: usize,
    /// 会真正下载的项数（新装 + 升级）。
    pub downloads: usize,
    /// 会写全局配置的项数。
    pub config_writes: usize,
}

pub fn plan(items: &[BasketItem], tools: &[ToolInstall], info: &MiseInfo) -> BatchPlan {
    let plans: Vec<InstallPlan> = items
        .iter()
        .map(|item| install::plan(item, tools, info))
        .collect();

    let basket = Basket {
        schema_version: 1,
        items: items.to_vec(),
    };
    let summary = preflight::classify(&basket, tools).summary;
    let requires_confirmation = plans
        .iter()
        .filter(|plan| plan.requires_confirmation)
        .count();
    let downloads = plans
        .iter()
        .filter(|plan| {
            matches!(
                plan.preflight.kind,
                PreflightKind::New | PreflightKind::Upgrade
            )
        })
        .count();

    BatchPlan {
        config_writes: summary.config_writes,
        summary,
        downloads,
        requires_confirmation,
        plans,
    }
}

/// 推给界面的事件。`kind` 区分阶段，其余字段按阶段填充。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BatchEvent {
    /// 开始某一项。
    Started {
        index: usize,
        total: usize,
        spec: String,
        command: String,
    },
    /// 一行输出（已按 `\r` 拆分、合并同一进度帧）。
    Line {
        index: usize,
        stream: String,
        line: String,
        /// 进度行：界面应替换同任务的上一条，而不是追加。
        transient: bool,
    },
    /// 某项结束。
    Finished {
        index: usize,
        spec: String,
        status: InstallStatus,
        exit_code: Option<i32>,
        duration_ms: u64,
    },
    /// 整批无法开始或中途崩溃：不是单项失败，界面不应显示「0 项完成」的假汇总。
    Failed { message: String },
    /// 整批结束。
    Done {
        cancelled: bool,
        succeeded: usize,
        failed: usize,
        cancelled_items: usize,
        skipped: usize,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BatchItemResult {
    pub index: usize,
    pub spec: String,
    pub scope: Scope,
    pub status: InstallStatus,
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
    pub stderr_tail: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BatchResult {
    pub items: Vec<BatchItemResult>,
    pub total: usize,
    pub cancelled: bool,
    pub succeeded: usize,
    pub failed: usize,
    pub cancelled_items: usize,
    pub skipped: usize,
}

/// 批量执行的事件出口与执行器：分开是为了让编排逻辑可单测。
pub trait BatchSink {
    fn event(&mut self, event: BatchEvent);
    fn execute(&mut self, index: usize, plan: &InstallPlan) -> InstallOutcome;
}

/// 串行执行一批计划。
///
/// 取消检查点有两处：每一项**开始前**（避免白跑）与**结束后**（正被取消的项不再继续下一项）。
pub fn run<S: BatchSink>(plans: &[InstallPlan], cancel: &CancelFlag, sink: &mut S) -> BatchResult {
    let total = plans.len();
    let mut items = Vec::new();
    let mut succeeded = 0;
    let mut failed = 0;
    let mut cancelled_items = 0;
    let mut cancelled = false;

    for (index, plan) in plans.iter().enumerate() {
        if cancel.is_cancelled() {
            cancelled = true;
            break;
        }

        sink.event(BatchEvent::Started {
            index,
            total,
            spec: plan.spec.clone(),
            command: plan.display.clone(),
        });
        let outcome = sink.execute(index, plan);
        let status = outcome.status;

        match status {
            InstallStatus::Succeeded => succeeded += 1,
            InstallStatus::Failed => failed += 1,
            InstallStatus::Cancelled => cancelled_items += 1,
        }

        sink.event(BatchEvent::Finished {
            index,
            spec: plan.spec.clone(),
            status,
            exit_code: outcome.exit_code,
            duration_ms: outcome.duration_ms,
        });
        items.push(BatchItemResult {
            index,
            spec: plan.spec.clone(),
            scope: plan.scope,
            status,
            exit_code: outcome.exit_code,
            duration_ms: outcome.duration_ms,
            stderr_tail: outcome.stderr,
        });

        if status == InstallStatus::Cancelled {
            cancelled = true;
            break;
        }
    }

    let skipped = total - items.len();
    sink.event(BatchEvent::Done {
        cancelled,
        succeeded,
        failed,
        cancelled_items,
        skipped,
    });

    BatchResult {
        items,
        total,
        cancelled,
        succeeded,
        failed,
        cancelled_items,
        skipped,
    }
}

/// 生产用出口：把事件转给 Tauri，把项的执行交给流式 runner。
pub struct StreamSink<'a> {
    pub runner: &'a Runner,
    pub binary: &'a Path,
    pub emit: &'a mut dyn FnMut(BatchEvent),
}

impl BatchSink for StreamSink<'_> {
    fn event(&mut self, event: BatchEvent) {
        (self.emit)(event);
    }

    fn execute(&mut self, index: usize, plan: &InstallPlan) -> InstallOutcome {
        let emit = &mut *self.emit;
        let runner = self.runner;
        let binary = self.binary;

        let mut run = |args: &[String]| match stream::run_streaming(
            runner,
            binary,
            args,
            &mut |kind: StreamKind, line, transient| {
                emit(BatchEvent::Line {
                    index,
                    stream: kind.as_str().to_string(),
                    line,
                    transient,
                })
            },
        ) {
            Ok(outcome) => install::outcome_from_stream(outcome),
            // 取消是结果而不是失败（ADR-0019）：run_streaming 返回 Cancelled 时保持 Cancel 语义。
            Err(Error::Cancelled { .. }) => InstallOutcome {
                status: InstallStatus::Cancelled,
                exit_code: None,
                stdout: String::new(),
                stderr: String::new(),
                duration_ms: 0,
            },
            // 连进程都起不来时才走到这里：把它当作该项失败，交给界面重试。
            Err(error) => InstallOutcome {
                status: InstallStatus::Failed,
                exit_code: None,
                stdout: String::new(),
                stderr: error.to_string(),
                duration_ms: 0,
            },
        };

        if !plan.prepare_args.is_empty() {
            let prepared = run(&plan.prepare_args);
            if prepared.status != InstallStatus::Succeeded {
                return prepared;
            }
        }
        run(&plan.args)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{InstallMethod, ToolVersion};

    struct Recorder {
        events: Vec<BatchEvent>,
        results: Vec<InstallStatus>,
        cancel_after: Option<usize>,
        cancel: CancelFlag,
    }

    impl BatchSink for Recorder {
        fn event(&mut self, event: BatchEvent) {
            self.events.push(event);
        }

        fn execute(&mut self, index: usize, _plan: &InstallPlan) -> InstallOutcome {
            let status = self.results[index];
            if self.cancel_after == Some(index) {
                self.cancel.cancel();
            }
            InstallOutcome {
                status,
                exit_code: Some(0),
                stdout: String::new(),
                stderr: String::new(),
                duration_ms: 10,
            }
        }
    }

    fn info() -> MiseInfo {
        MiseInfo {
            binary_path: r"C:\mise\bin\mise.exe".to_string(),
            version: "2026.12.4".to_string(),
            platform: Some("windows-x64".to_string()),
            install_method: InstallMethod::Standalone,
            self_update_available: true,
            data_dir: None,
            config_dir: Some(r"C:\mise\config".to_string()),
            cache_dir: None,
            shims_dir: None,
            shell: None,
            shims_on_path: true,
            activated: false,
            config_files: vec![r"C:\mise\config\config.toml".to_string()],
            ignored_config_files: Vec::new(),
            warnings: Vec::new(),
        }
    }

    fn tools() -> Vec<ToolInstall> {
        vec![ToolInstall {
            name: "node".to_string(),
            versions: vec![ToolVersion {
                version: "24.21.0".to_string(),
                edition: None,
                requested_version: Some("24.21.0".to_string()),
                install_path: Some(r"C:\mise\installs\node\24.21.0".to_string()),
                source: None,
                installed: true,
                active: true,
            }],
        }]
    }

    fn item(tool: &str, version: &str, scope: Scope) -> BasketItem {
        BasketItem {
            tool: tool.to_string(),
            version: Some(version.to_string()),
            edition: None,
            scope,
            sources: vec!["tools".to_string()],
        }
    }

    fn plans() -> Vec<InstallPlan> {
        let items = vec![
            item("node", "24.21.0", Scope::Global),
            item("node", "24.30.0", Scope::Global),
            item("bun", "1.4.5", Scope::InstallOnly),
        ];
        plan(&items, &tools(), &info()).plans
    }

    #[test]
    fn plan_reports_counts_before_running_anything() {
        let items = vec![
            item("node", "24.21.0", Scope::Global),
            item("bun", "1.4.5", Scope::InstallOnly),
        ];
        let batch = plan(&items, &tools(), &info());

        assert_eq!(batch.plans.len(), 2);
        assert_eq!(batch.summary.reuse, 1);
        assert_eq!(batch.summary.new, 1);
        assert_eq!(batch.downloads, 1);
        assert_eq!(batch.config_writes, 1);
        assert_eq!(batch.requires_confirmation, 0);
    }

    #[test]
    fn verify_items_are_counted_for_the_confirmation_prompt() {
        let items = vec![item("node", "22.5.0", Scope::Global)];
        let batch = plan(&items, &tools(), &info());

        assert_eq!(batch.requires_confirmation, 1);
        assert!(batch.plans[0].requires_confirmation);
    }

    #[test]
    fn run_succeeds_serially_and_reports_counts() {
        let plans = plans();
        let cancel = CancelFlag::new();
        let mut sink = Recorder {
            events: Vec::new(),
            results: vec![
                InstallStatus::Failed,
                InstallStatus::Succeeded,
                InstallStatus::Succeeded,
            ],
            cancel_after: None,
            cancel: cancel.clone(),
        };

        let result = run(&plans, &cancel, &mut sink);

        assert_eq!(result.total, 3);
        assert_eq!(result.succeeded, 2);
        assert_eq!(result.failed, 1);
        assert_eq!(result.skipped, 0);
        assert!(!result.cancelled);
        let started = sink
            .events
            .iter()
            .filter(|event| matches!(event, BatchEvent::Started { .. }))
            .count();
        assert_eq!(started, 3, "每一项都要有 Started 事件");
        assert!(matches!(
            sink.events.last(),
            Some(BatchEvent::Done {
                cancelled: false,
                ..
            })
        ));
    }

    #[test]
    fn cancelling_stops_before_the_next_item_and_marks_it_skipped() {
        let plans = plans();
        let cancel = CancelFlag::new();
        let mut sink = Recorder {
            events: Vec::new(),
            results: vec![
                InstallStatus::Succeeded,
                InstallStatus::Succeeded,
                InstallStatus::Succeeded,
            ],
            cancel_after: Some(0),
            cancel: cancel.clone(),
        };

        let result = run(&plans, &cancel, &mut sink);

        assert_eq!(result.items.len(), 1);
        assert!(result.cancelled);
        assert_eq!(result.skipped, 2);
        assert_eq!(result.failed, 0, "取消不能被算成失败");
        assert_eq!(result.succeeded, 1);
        assert!(matches!(
            sink.events.last(),
            Some(BatchEvent::Done {
                cancelled: true,
                skipped: 2,
                ..
            })
        ));
    }

    #[test]
    fn a_cancelled_item_is_reported_as_cancelled_not_failed() {
        let plans = plans();
        let cancel = CancelFlag::new();
        let mut sink = Recorder {
            events: Vec::new(),
            results: vec![
                InstallStatus::Cancelled,
                InstallStatus::Succeeded,
                InstallStatus::Succeeded,
            ],
            cancel_after: None,
            cancel: cancel.clone(),
        };

        let result = run(&plans, &cancel, &mut sink);

        assert_eq!(result.cancelled_items, 1);
        assert_eq!(result.failed, 0);
        assert!(result.cancelled);
        assert_eq!(result.skipped, 2);
    }

    #[test]
    fn an_already_cancelled_flag_never_starts_work() {
        let plans = plans();
        let cancel = CancelFlag::new();
        cancel.cancel();
        let mut sink = Recorder {
            events: Vec::new(),
            results: vec![InstallStatus::Succeeded; 3],
            cancel_after: None,
            cancel: cancel.clone(),
        };

        let result = run(&plans, &cancel, &mut sink);

        assert_eq!(result.items.len(), 0);
        assert!(result.cancelled);
        assert_eq!(result.skipped, 3);
        assert!(!sink
            .events
            .iter()
            .any(|event| matches!(event, BatchEvent::Started { .. })));
    }
}
