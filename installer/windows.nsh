; electron-builder のインストーラ（NSIS）に足す処理。electron-builder.cjs の nsis.include から読み込む。
;
; 1. 更新を裏で用意し、アプリが閉じている間に切り替える（customInit）
; 2. 1 を持たない版から上がるとき、開き直されたアプリを開き直す（customCheckAppRunning）
;
; ## 1. 用意と切り替え
;
; 通常のインストールは、全ファイルを消して書き直す間（20 秒ほど）アプリを開けない。アプリは更新をダウンロードすると、
; 次の 2 つの引数でこのインストーラを動かす（electron/lib/host/stagedUpdate.ts）。
; - --stage-update: アプリが動いている間に、新しい版をインストール先の隣（<インストール先>.next）へ展開する
; - --switch-update --wait-pid=<PID> [--relaunch]: アプリが終わるのを待ち、フォルダの名前を替えて入れ替える。
;   アプリが開いていれば終わらせず、何もしないで終わる。待ち始めたら印（.next\switching-<PID>）を書く。
;   アプリはこれを見てから終わるので、インストーラが動かないのにアプリだけが消えることは無い
;
; 配布済みの版は、これから出る版のインストーラをこの引数で動かす。引数の処理を消すと、動いているアプリを
; 終わらせる通常のインストールになるので、消すときは先に、アプリの側が引数を渡さない版を行き渡らせる。
; 入れ替えるのはファイルとアンインストールの一覧に出る版だけで、ショートカットなどは前の版のものを使い続ける。
;
; ## 2. 開き直し
;
; 0.36.1 までの版は、アプリを閉じたときに窓を出さずに新しい版のインストーラを動かす。
; 入れ替えの間に開き直されたアプリは、インストーラか、古い版のアンインストーラが終わらせ、終わっても開かない。
; 開き直したアプリが消えたままにならないよう、開き直されたかを見張り、入れ替えた後に開く。
; この動きをする版から直接上がる利用者がいなくなれば、customCheckAppRunning と customInstall の開き直しは消せる。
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
    ; 通常のインストールで入った版より古い用意が、次の起動で切り替わらないようにする
    RMDir /r "$INSTDIR.next"
    RMDir /r "$INSTDIR.old"
    ${if} ${FileExists} "$PLUGINSDIR\reopened"
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
    ${endIf}
  !macroend

  !macro customInit
    ${StdUtils.TestParameter} $R9 "stage-update"
    ${if} $R9 == "true"
      ; 3 は展開の失敗。空き容量が無いと、この先の命令の途中で終わることがあるので、先に決めておく。
      ; NSIS が自分で終わるときの 1 と 2 は使わない。別のインストーラが動いていて始められないときと区別する
      SetErrorLevel 3
      InitPluginsDir
      RMDir /r "$INSTDIR.next"
      ${if} ${FileExists} "$INSTDIR.next\*.*"
        ; 使われていて消せない古いファイルに、新しい版を混ぜない
        Quit
      ${endIf}
      !ifdef COMPRESS
        SetCompress off
      !endif
      File /oname=$PLUGINSDIR\next.7z "${APP_64}"
      !ifdef COMPRESS
        SetCompress "${COMPRESS}"
      !endif
      SetOutPath "$INSTDIR.next"
      Nsis7z::Extract "$PLUGINSDIR\next.7z"
      ; 空き容量の不足などで途中までしか展開できなくても、展開の命令は失敗を返さないので、大きさで確かめる。
      ; KB にするとき、定義は切り上げ、GetSize は切り捨てる
      ${GetSize} "$INSTDIR.next" "/S=0K" $R0 $R1 $R2
      IntOp $R0 $R0 + 1
      ClearErrors
      File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
      ${if} ${Errors}
      ${orIf} $R0 < ${APP_64_UNPACKED_SIZE}
        StrCpy $R3 3
      ${else}
        StrCpy $R3 0
      ${endIf}
      SetOutPath "$PLUGINSDIR"
      ${if} $R3 != 0
        RMDir /r "$INSTDIR.next"
      ${endIf}
      SetErrorLevel $R3
      Quit
    ${endIf}

    ${StdUtils.TestParameter} $R9 "switch-update"
    ${if} $R9 == "true"
      ; インストール先を現在のフォルダにしていると、名前を替えられない
      SetOutPath "$TEMP"
      ${StdUtils.GetParameter} $R0 "wait-pid" "0"
      ${if} ${FileExists} "$INSTDIR.next\*.*"
        FileOpen $R1 "$INSTDIR.next\switching-$R0" w
        FileClose $R1
      ${endIf}
      System::Call 'kernel32::OpenProcess(i 0x100000, i 0, i R0) p.R1'
      ${if} $R1 P<> 0
        System::Call 'kernel32::WaitForSingleObject(p R1, i 15000)'
        System::Call 'kernel32::CloseHandle(p R1)'
      ${endIf}

      StrCpy $R3 1 ; 終了コード。0 は入れ替えた
      ; update-ready.json は、アプリが展開を確かめて書いた印。用意をやり直すときは先に消す
      ${if} ${FileExists} "$INSTDIR.next\update-ready.json"
      ${andIf} ${FileExists} "$INSTDIR.next\${APP_EXECUTABLE_FILENAME}"
      ${andIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        RMDir /r "$INSTDIR.old"
        ; 中のファイルが 1 つでも使われていれば、名前を替えられない。アプリの子プロセスが終わりきるのや、
        ; ウイルス対策の検査が済むのを 5 秒まで待つ。その間に開き直されていれば諦める
        StrCpy $R2 0
        ${do}
          ClearErrors
          Rename "$INSTDIR" "$INSTDIR.old"
          ${ifNot} ${Errors}
            ; 起動した直後のアプリは、まだ中のファイルを開いていないので、名前の変更を止めない。そのまま入れ替えると、
            ; 古い本体が新しいファイルを読み込む。動いている本体は書き込みで開けないので、それで確かめる。
            ; 名前を替えた後は新しく起動できないので、確かめた後に起動されることは無い。
            ; 閉じたアプリの、まだ終わりきっていないプロセス（クラッシュの記録係など）のこともあるので、戻して試し直す。
            ; 開き直されたアプリなら、次に試すときには中のファイルを開いていて、名前を替えられない
            FileOpen $R5 "$INSTDIR.old\${APP_EXECUTABLE_FILENAME}" a
            ${ifNot} ${Errors}
              FileClose $R5
              Rename "$INSTDIR.next" "$INSTDIR"
              ${ifNot} ${Errors}
                StrCpy $R3 0
                ${exitDo}
              ${endIf}
            ${endIf}
            ; 戻さずに終わると、アプリがどこからも開けなくなるので、1 分まで試す。戻せなければ新しい版でもよい。
            ; 終わらないと、入れ直すためのインストーラも動かせない
            StrCpy $R4 0
            ${do}
              ClearErrors
              Rename "$INSTDIR.old" "$INSTDIR"
              ${ifNot} ${Errors}
                ${exitDo}
              ${endIf}
              Sleep 50
              ClearErrors
              Rename "$INSTDIR.next" "$INSTDIR"
              ${ifNot} ${Errors}
                StrCpy $R3 0
                ${exitDo}
              ${endIf}
              IntOp $R4 $R4 + 1
            ${loopUntil} $R4 >= 1200
            ${if} $R3 == 0
              ${exitDo}
            ${endIf}
            ; アプリの無い瞬間を、続けて何度も作らない
            Sleep 200
            IntOp $R2 $R2 + 4
          ${endIf}
          Sleep 50
          IntOp $R2 $R2 + 1
        ${loopUntil} $R2 >= 100
      ${endIf}

      ${if} $R3 == 0
        WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayName" "${UNINSTALL_DISPLAY_NAME}"
        WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "${VERSION}"
      ${endIf}
      ${StdUtils.TestParameter} $R9 "relaunch"
      ${if} $R9 == "true"
        ${StdUtils.ExecShellAsUser} $R9 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--updated"
        ; エクスプローラーを通して開くので、エクスプローラーが動いていないと失敗する
        ${if} $R9 != "ok"
        ${andIf} $R9 != "fallback"
          Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --updated'
        ${endIf}
      ${endIf}
      ${if} $R3 == 0
        Delete "$INSTDIR\update-ready.json"
        Delete "$INSTDIR\switching-*"
        RMDir /r "$INSTDIR.old"
        ; electron-updater は、次の更新で変わった部分だけをダウンロードするために、今の版のインストーラを使う
        CopyFiles /SILENT "$EXEPATH" "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
      ${endIf}
      SetErrorLevel $R3
      Quit
    ${endIf}
  !macroend
!endif

!macro customUnInstall
  RMDir /r "$INSTDIR.next"
  RMDir /r "$INSTDIR.old"
!macroend
