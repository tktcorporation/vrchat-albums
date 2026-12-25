; electron-builder のインストーラ（NSIS）に足す処理。electron-builder.cjs の nsis.include から読み込む。
;
; 0.36.1 までの版は、アプリを閉じたときに窓を出さずに新しい版のインストーラを動かす。
; 入れ替えの間に開き直されたアプリは、インストーラか、古い版のアンインストーラが終わらせ、終わっても開かない。
; 開き直したアプリが消えたままにならないよう、開き直されたかを見張り、入れ替えた後に開く。
!ifndef BUILD_UNINSTALLER
  ; customCheckAppRunning を定義すると、_CHECK_APP_RUNNING が使うこの 2 つをテンプレートが用意しなくなる
  !include "getProcessInfo.nsh"
  Var pid

  !macro customCheckAppRunning
    ${if} ${isUpdated}
    ${andIf} ${Silent}
    ${andIfNot} ${isForceRun}
      ; 終わらせる側は 2 つあり時機も違うので、終わらせる直前に調べるのでなく、入れ替えの間ずっと別のプロセスで見張る。
      ; 閉じた側のアプリはまだ終わりきっていないことがあるので、インストーラより後に始まったものだけを数える
      System::Call 'kernel32::GetCurrentProcessId() i.r0'
      ExecShell "open" "$PowerShellPath" `-NoProfile -NonInteractive -Command "$$installer = Get-Process -Id $0; while ($$installer -and -not $$installer.HasExited) { if (Get-Process '${PRODUCT_FILENAME}' -ErrorAction SilentlyContinue | Where-Object { $$_.StartTime -gt $$installer.StartTime }) { New-Item '$PLUGINSDIR\reopened' -ItemType File | Out-Null; break }; Start-Sleep -Milliseconds 100 }"` SW_HIDE
    ${endIf}
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro _CHECK_APP_RUNNING
  !macroend

  !macro customInstall
    ${if} ${FileExists} "$PLUGINSDIR\reopened"
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
    ${endIf}
  !macroend
!endif
