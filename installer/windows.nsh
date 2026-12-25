; electron-builder のインストーラ（NSIS）に足す処理。electron-builder.cjs の nsis.include から読み込む。
;
; 0.36.1 までの版は、アプリを閉じたときに窓を出さずに新しい版のインストーラを動かす。
; インストーラは、その間に開き直されたアプリを終わらせてからファイルを入れ替え、終わってもアプリを開かない。
; 開き直したアプリが消えたままにならないよう、終わらせたときは入れ替えた後に開く。
!ifndef BUILD_UNINSTALLER
  !include "getProcessInfo.nsh"
  Var pid
  Var reopensApp

  ; 動いているアプリを終わらせる既定の処理の前に、開き直されているかを確かめる
  !macro customCheckAppRunning
    !insertmacro IS_POWERSHELL_AVAILABLE
    ${if} ${isUpdated}
    ${andIf} ${Silent}
    ${andIfNot} ${isForceRun}
      ; 閉じた側のアプリが終わりきるのを待つ
      Sleep 1000
      !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
      ${if} $R0 == 0
        StrCpy $reopensApp "1"
      ${endIf}
    ${endIf}
    !insertmacro _CHECK_APP_RUNNING
  !macroend

  !macro customInstall
    ${if} $reopensApp == "1"
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
    ${endIf}
  !macroend
!endif
