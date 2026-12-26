; electron-builder のインストーラ（NSIS）に足す処理。electron-builder.cjs の nsis.include から読み込む。
;
; 0.36.1 までの版は、アプリを閉じたときに窓を出さずに新しい版のインストーラを動かす。
; 入れ替えの間に開き直されたアプリは、インストーラか、古い版のアンインストーラが終わらせ、終わっても開かない。
; 開き直したアプリが消えたままにならないよう、開き直されたかを見張り、入れ替えた後に開く。
; 閉じたときに入れ替える版から直接上がる利用者がいなくなれば、このファイルと nsis.include は消せる。
!ifndef BUILD_UNINSTALLER
  ; customCheckAppRunning を定義すると、_CHECK_APP_RUNNING が使うこの 2 つをテンプレートが用意しなくなる
  !include "getProcessInfo.nsh"
  Var pid

  !macro customCheckAppRunning
    ${if} ${isUpdated}
    ${andIf} ${Silent}
    ${andIfNot} ${isForceRun}
      ; 終わらせる側は 2 つあり時機も違うので、終わらせる直前に調べるのでなく、入れ替えの間ずっと別のプロセスで見張る。
      ; インストーラを始めた親プロセスは閉じた側のアプリで、まだ終わりきっていないことがあるので、それとその子は数えない。
      ; 別の利用者のセッションで動いているアプリも数えない
      System::Call 'kernel32::GetCurrentProcessId() i.r0'
      ; 利用者名に ' があってもコマンドが壊れないよう、パスは環境変数で渡す
      System::Call 'kernel32::SetEnvironmentVariable(t "REOPENED_MARKER", t "$PLUGINSDIR\reopened")'
      ExecShell "open" "$PowerShellPath" `-NoProfile -NonInteractive -Command "$$installer = Get-Process -Id $0; $$closing = (Get-CimInstance Win32_Process -Filter ProcessId=$0).ParentProcessId; while ($$installer -and -not $$installer.HasExited) { if (Get-CimInstance Win32_Process -Filter 'Name=''${APP_EXECUTABLE_FILENAME}''' | Where-Object { $$_.SessionId -eq $$installer.SessionId -and $$closing -notin $$_.ProcessId, $$_.ParentProcessId }) { New-Item $$env:REOPENED_MARKER -ItemType File | Out-Null; break }; Start-Sleep -Milliseconds 100 }"` SW_HIDE
    ${endIf}
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro _CHECK_APP_RUNNING
  !macroend

  !macro customInstall
    ${if} ${FileExists} "$PLUGINSDIR\reopened"
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
    ${endIf}
  !macroend

  !macro customInit
    ${StdUtils.TestParameter} $R9 "stage-update"
    ${if} $R9 == "true"
      RMDir /r "$INSTDIR.next"
      InitPluginsDir
      !ifdef COMPRESS
        SetCompress off
      !endif
      File /oname=$PLUGINSDIR\next.7z "${APP_64}"
      !ifdef COMPRESS
        SetCompress "${COMPRESS}"
      !endif
      SetOutPath "$INSTDIR.next"
      Nsis7z::Extract "$PLUGINSDIR\next.7z"
      File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
      SetOutPath "$TEMP"
      SetErrorLevel 0
      Quit
    ${endIf}
    ${StdUtils.TestParameter} $R9 "commit-update"
    ${if} $R9 == "true"
      SetOutPath "$TEMP"
      ${StdUtils.GetParameter} $R8 "wait-pid" "0"
      System::Call 'kernel32::OpenProcess(i 0x100000, i 0, i R8) p.r1'
      ${if} $1 P<> 0
        System::Call 'kernel32::WaitForSingleObject(p r1, i 15000)'
        System::Call 'kernel32::CloseHandle(p r1)'
      ${endIf}
      RMDir /r "$INSTDIR.old"
      StrCpy $R7 0
      ${do}
        ClearErrors
        Rename "$INSTDIR" "$INSTDIR.old"
        ${ifNot} ${Errors}
          ${exitDo}
        ${endIf}
        IntOp $R7 $R7 + 1
        Sleep 50
      ${loopUntil} $R7 > 100
      ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        SetErrorLevel 3
        Quit
      ${endIf}
      Rename "$INSTDIR.next" "$INSTDIR"
      WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "${VERSION}"
      ${StdUtils.TestParameter} $R9 "relaunch"
      ${if} $R9 == "true"
        ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--updated"
      ${endIf}
      RMDir /r "$INSTDIR.old"
      SetErrorLevel 0
      Quit
    ${endIf}
  !macroend
!endif
