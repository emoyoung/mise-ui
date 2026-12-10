; 卸载时的个人配置清理（M10-03）。
;
; 只删本应用自己的数据目录，不碰 mise 本体与工具：
;   - mise 本体在 %LOCALAPPDATA%\mise（或用户在设置里指定的位置）
;   - 工具在 MISE_DATA_DIR
; 那些属于用户的 mise，卸载一个界面不应该带走它们。
;
; 目录与 Rust 侧一致：Tauri 的 app_data_dir 在 Windows 上是 %APPDATA%\<identifier>。

!macro NSIS_HOOK_PREUNINSTALL
  IfFileExists "$APPDATA\dev.miseui.app\*.*" 0 mise_ui_uninstall_done

  MessageBox MB_YESNO|MB_ICONQUESTION \
    "是否同时删除 mise ui 的设置、安装清单与操作历史？$\r$\n$\r$\n选择「是」会删除：$\r$\n$APPDATA\dev.miseui.app$\r$\n$\r$\n选择「否」会保留，重新安装后可继续使用。$\r$\n$\r$\n无论选哪个，都不会删除 mise 本体或已安装的工具。" \
    IDNO mise_ui_uninstall_done

  ; /r 递归、/REBOOTOK 不强制重启；失败时残留目录不影响系统。
  RMDir /r "$APPDATA\dev.miseui.app"

  mise_ui_uninstall_done:
!macroend
