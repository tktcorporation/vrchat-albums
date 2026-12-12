# PR 作成前のセルフレビュー必須ルール

## 背景

Claude が作成した PR は、作成直後にセルフレビューを回すとほぼ確実に修正すべき問題が見つかる。1 回の指摘を直すと次のレビューで別の指摘が出ることが多く、回数を固定したレビューでは収束しない。指摘が出なくなるまで回す。

## 仕組み

PR の作成は、PR の head になるコミットにレビュー収束の証跡（attestation）があるときだけ通る。

証跡は記録用の CLI（`.claude/hooks/record-pr-review.ts`）が書く。ラウンドを記録した時点で、そのチェックアウトの記録が「2 ラウンド以上あり、最後のラウンドが codex review（codex が使えない環境では fallback のレビュー）・現在の HEAD に対するもの・かつ指摘 0 件かユーザーが受け入れた（`accepted`）」を満たせば、その HEAD の SHA・origin の owner/repo・ブランチ・記録したチェックアウトを台帳に追記する。最後を通常のラウンドにしても収束しない（それより前の codex ラウンドは古いコミットしか見ていない可能性があるため）。台帳は、プロジェクトディレクトリからスーパープロジェクトを辿りきったいちばん外側のリポジトリの git 共通ディレクトリ（`claude/pr-review/attestations.jsonl`）に 1 つだけあり、ルート・入れ子のサブモジュール・linked worktree のどこで記録しても同じファイルに書かれる。

PR 作成のゲート（`.claude/hooks/pr-review-gate.ts`）は、リモートの head ブランチが指す SHA を `git ls-remote` で引き、同じ owner/repo でその SHA の証跡があれば通す。収束の判定は記録の時点で済んでいるので、ゲートは対象のチェックアウトを推測しない。収束後に積んだコミットは別の SHA なので、その HEAD でレビューを回して記録し直すまで通らない。指摘が残って収束しなかったラウンドを記録すると、記録用の CLI は、指摘の対象になりうる HEAD とその祖先の証跡を取り消し、取り消したコミットはそのコミットで収束を記録し直すまでゲートを通らない（取り消す範囲は `.claude/hooks/record-pr-review.ts` のコメントを参照）。手順は、収束を記録してから push し、`gh pr create -R <host/owner/repo> --head <branch>` を実行する。

`gh pr create` は内部で GraphQL を使うので、GraphQL を拒否して REST だけを通す実行環境では PR を作れない。どの環境でも同じ手順で作れる入口として、PR の head にするブランチのチェックアウトで `bun "$CLAUDE_PROJECT_DIR"/.claude/hooks/create-pr.ts --title <題> --body-file <ファイル> [--draft]` を使う。この CLI は対象を実行時に確定させる（repo とホストは origin、head は現在のブランチ、base は `--base` のブランチで、省けば origin の default branch（origin の HEAD が指すブランチをリモートから読む）。head が default branch か base と同じブランチなら止める）。Bash の経路と同じ判定（`pr-review-gate.ts`。下の base と `insteadOf` の規則を含む）でリモートの head の SHA に証跡があることと base の条件を確かめてから REST で作成し、応答の head と base を確かめた値と照合する。同じ head の open な PR が既にあれば作らずにその URL を返す。作成の要求が曖昧に失敗したときは再試行せず、同じ head の PR を探し直して実在を確かめてから結果を返す。終了コードと出力の形は `.claude/hooks/create-pr.ts` の冒頭にある。どの経路が使える環境かは `bun "$CLAUDE_PROJECT_DIR"/.claude/hooks/github-doctor.ts` で確かめる。`gh api` で `repos/<owner>/<repo>/pulls` へ直接 POST する呼び出しと、`gh api graphql` で `createPullRequest` を送る呼び出しは、作成の対象を引数から確定できないので Bash のゲートが止めてこの CLI へ案内する（`.claude/hooks/pr-create-command.ts`）。止めるのは、エンドポイントや `createPullRequest` がコマンドの引数に文字どおり現れる呼び出しで、変数やファイル（`--input`・`-F query=@<ファイル>`）で渡すものは追わない。一覧の取得と、PR の作成でない書き込み（コメント・レビュー依頼など）は止めない。

Bash の `gh pr create`（別名の `gh pr new` も同じ）は、対象が実行前に確定する次の形だけを受け付け、それ以外で `gh pr create` か `gh pr new` を含むコマンドは止める（`.claude/hooks/pr-create-command.ts`）。`create`・`new` は `pr` の直後のサブコマンドの位置（`gh` と `pr` の間、`pr` とサブコマンドの間に挟めるのはオプションだけ）にあるときだけ数えるので、`gh pr checkout 5 && git switch -c new-x` や `gh pr list --search new` は対象にならない。ただし `gh` と `pr` の間・`pr` とサブコマンドの間に `-R <値>`・`--repo <値>`・`--repo=<値>` 以外のオプションがあると、gh がそれを値を取るフラグとして読むかでサブコマンドの位置が変わるので、同じコマンドの（改行や `;`・`&&`・`|` で区切られる前の）後ろの語に `pr` → `create`/`new` の並びがあれば PR 作成として扱う。また、引用符の中や heredoc の本文に書かれた並びも数えるので、`bash -c "gh pr create"` やコミットメッセージ中の `gh pr create` は止める。サブコマンドの位置が `gh pr $SUB` のように実行時まで決まらない書き方や、実行するコマンドが `"$GH" pr create`・`env "$GH" pr create` のように実行時まで決まる書き方も、PR 作成になりうるので止める（引数の文字列の中では、`bash -c`・`eval` のように実行される場合だけ数える）。`-R <host/owner/repo>`（`--repo`）と `--head <branch>`（`-H`）は必須で、`-R` は `gh` と `pr` の間に置いてもよい。`-R` はホストまで書いた `host/owner/repo` の形（例: `github.com/owner/repo`）で書き、ホストと owner/repo が origin の URL と一致しなければ止める。ホストを省くと gh は `GH_HOST` やログイン済みのホストから補い、ゲートの確かめるホストとずれうるため。origin のホストに SSH 設定（`~/.ssh/config`）の Host 別名を使うチェックアウトは、git の設定から実際のホストを決められず Bash の経路を通らないので、MCP の経路で作成するか、origin を実際のホスト名で設定する。origin の URL は `insteadOf` で書き換える前の値を見て、URL が複数あるときは止める。

```
[cd <リテラルのパス> && ]... gh pr create|new -R <host/owner/repo> --head <branch> [オプション]
```

両方の明示を求めるのは、省いたときに gh が選ぶ PR の対象リポジトリと head の ref が、リモートの構成・`gh repo set-default`・追跡設定・手元のリモート追跡ブランチで変わり、ゲートの側で再現しきれないため。ゲートは書かれた対象だけを確かめる。

ゲートは gh の引数解釈を真似ず、意味を確定できない書き方は止める。オプションは `gh pr create --help` の一覧にあるものだけを、`-H <値>`・`--head <値>`・`--head=<値>` のように 1 語ずつ書く。短いオプションの連結（`-dH`）や値の直結（`-Hfeat`・`-H=feat`）、一覧に無いオプション、位置引数、`-R`・`--head` の重複は止める。`gh` と `pr` の間、`pr` と `create` の間に置けるのは `-R`/`--repo` だけで、`gh` より前には何も置けない。

ラッパー（`timeout` など）、`bash -c`、サブシェル、コマンド置換、変数を含むパス、`;`・`||`・パイプでつないだ他のコマンド、同じ呼び出しでのブランチ切り替え、複数の `gh pr create` は受け付けない。コミットメッセージや本文に `gh pr create` と書くだけなら、その文章をファイルに書いて `-F <ファイル>` で渡す。`-R` の repo が実行ディレクトリ（`cd` の行き先）の origin と異なれば止めるので、その repo を origin に持つチェックアウトから実行する。`--head` の branch は、origin のその名前のブランチが指す SHA で判定する。`owner:branch` 形式は owner が origin の owner と一致する場合だけ受け付ける。

GitHub MCP サーバー経由の PR 作成（`mcp__github__create_pull_request` 等、matcher は `^mcp__.+__(?:github_)?create_pull_request$`。MCP ツールを `MCP:<ツール名>` で渡す Cursor では `^MCP:(?:github_)?create_pull_request$`）は、`.claude/hooks/require-pr-self-review-mcp.ts` が同じ証跡で判定する。ツール入力の owner/repo と head ブランチで台帳を引き、収束を記録したチェックアウトのうち、いまも残っていて記録どおりの origin（repo とホスト）を持つ最新のものからリモートの head を確かめる。origin にホストの無い（ローカルのパスや `file://` の）チェックアウトの記録は候補にしない。そのようなチェックアウトが 1 つも無ければ止める。`head` の `owner:branch` 形式は owner がベースリポジトリの owner と一致する場合だけ受け付け、owner の異なるフォーク間 PR は常に止める（`gh pr create` で作成する）。ツール入力の別名（`owner`/`repo` と `repository_full_name` など）が食い違う場合も止める。証跡は origin のホストごとに区別する。ツール入力にホストが無いので、同じ owner/repo とブランチの候補が複数のホストにあれば止める。候補が 1 つのホストだけなら、MCP サーバーが PR を作るホストもそのホストだとみなす（hook からは MCP サーバーの接続先が見えない）。

PR 作成ゲートは、判定の途中で落ちたときも PR を作らせない。PreToolUse の hook は、明示的な拒否以外の異常終了を非ブロッキングの失敗として扱い、ツールをそのまま実行させるため。MCP 経路の登録には、Claude Code では `onFailure: "block"`、Cursor では `failClosed: true` を付ける。Cursor と Codex のアダプター（`.cursor/run-shared-hook.ts`・`.codex/run-shared-hook.ts`）は、このゲートに限って、異常終了と読めない入力・出力を拒否に変える。Codex のアダプターは、Bash 経路のゲートを含む `pre-bash-guard.ts` についても、読めない入力や食い違うシェル入力（`tool_input.cmd` と `command` の不一致など）を拒否に変える（異常終了は下の理由で拒否に変えない）。Cursor は出力の無い成功も失敗として扱うので、アダプターはゲートが何も出さずに終わったときに許可を明示して返す。Bash 経路は `pre-bash-guard.ts` の中で判定し、判定中の例外を拒否として扱う。ただし `pre-bash-guard.ts` 自体を読み込めない（Bash の構文解析に使う依存を入れられない等）ときは、hook は拒否以外の終了コードで終わり、コマンドはゲートを通らずに実行される。Bash 経路が拒否に倒せるのは、hook が読み込まれて判定を始めた後の失敗に限る。登録の正本は `.claude/hooks/manifest.json` で、各ホストの設定は `pnpm agent-adapters:generate` が書き出す。

Claude Code 以外（Cursor・Codex）での自動発火はホストごとの確認が要る。共有 MCP ゲートは `owner/repo/head` と `repository_full_name/head`（および対応する別名）を受け付け、矛盾する指定は拒否する。`functions.exec` を使うクラウドでは `.claude/guides/tools/cloud-review.md` の作成ラッパーを使う。ラッパーは、リモートの head の SHA に台帳の証跡があり、レビューの証拠（`record-pr-review.ts` の `--evidence`）が同じ head・origin の default branch の先端・記録と一致し、PR の base が下の base の規則を満たすときだけコネクタへ進む。別経路の API まで禁止するものではない。

どちらの経路も、PR の base は origin の default branch（origin の HEAD が指すブランチ）か、積み重ねた PR の下のブランチでなければ止める。積み重ねた PR の下のブランチとは、origin のそのブランチの SHA が head の祖先であり、かつ default branch の先端の祖先ではない（default branch に無い自分のコミットを持つ）ブランチである。

head の祖先であることを求めるのは、証跡が保証する範囲に PR の差分を収めるためである。証跡が保証するのは、レビュー範囲 `<default-branch>...HEAD` を収束までレビューしたことで、最終ラウンドのレビューも常に default branch との差分に対して行う。PR の差分は head から辿れて base からは辿れないコミットなので、base が head の祖先なら、差分のコミットはこのレビュー範囲に入るか default branch に取り込み済みかのどちらかになり、収束した head のレビューが PR の追加分をすべて覆う。base が head の祖先でなければ、base 側にしか無いコミットとの関係をレビューが見ていないので止める（head を base にマージかリベースし、その HEAD で収束を記録し直す）。

default branch に無いコミットを持つことを求めるのは、default branch を経ずに変更を入れる経路を塞ぐためである。default branch より遅れたリリース用・配備用のブランチも head の祖先にはなりうるが、自分の作業を持たないので積み重ねた PR の下ではなく、そこへ向けた PR は default branch のレビューと CI を通らずにそのブランチへ変更を入れる。この判定が区別するのはコミットの有無だけなので、default branch に無いコミットを持つ保護すべきブランチ（版上げのコミットを積んだリリース用ブランチなど）は、積み重ねた PR の下のブランチと区別できない。そうしたブランチへの PR は、リポジトリのブランチ保護で止める。

判定はネットワークに出ない確認を先に行い、base が head のブランチと同じなら止める。その後、origin の HEAD と全ブランチの SHA を 1 回の `git ls-remote --symref origin HEAD 'refs/heads/*'` で読み、head の証跡と、default branch の名前と先端、すべての base の判定にその 1 回の読み取りを使う。PreToolUse の hook には実行時間の上限があり、Bash の経路は hook が時間切れで終わるとゲートを通らずにコマンドを実行するので、リモートへの問い合わせを 1 回分の上限時間に収める。default branch をリモートから読むのは、手元の `refs/remotes/origin/HEAD` が古いままのことも手元で書き換えられることもあり、別のブランチを default branch と取り違えると積み重ねた PR の base の判定を飛ばすためである。base を指定したとき、origin の HEAD がブランチを指していなければ default branch を決められないので止める。

祖先の判定は手元のオブジェクトで `git merge-base --is-ancestor` を使うので、base・head・default branch の SHA が手元に無ければ止める（`git fetch origin <ブランチ>` を実行する）。履歴の一部だけを持つ（shallow な）チェックアウトでは、履歴の境界で経路が切れて祖先でも「祖先でない」と判定されるので、base が head の祖先でない、または default branch の先端の祖先でないと判定したときは、shallow なら止めて `git fetch --unshallow origin` を案内する。origin に base のブランチが無いときも止める。Bash で `--base` を省いた場合は、gh が base に使うブランチ設定 `gh-merge-base` を、`--head` のブランチとチェックアウト中のブランチの両方について同じ条件で確かめる。base を省き、その設定も無ければ GitHub がリポジトリの default branch を使う。

どちらの経路も、origin の取得先の URL が `url.<base>.insteadOf` で別のリポジトリへ書き換えられていれば止める。PR を作るリポジトリは書き換える前の URL で決まる一方、リモートの SHA は書き換えた先から読むので、書き換え先が古いミラーだと未レビューの head を通しうるため。書き換えの前後の URL をホスト・ポート・owner/repo に分けて（大文字小文字を区別せずに）比べ、どれかが違うか、どちらかがホストを持たない（ローカルのパスや `file://`）ときに止める。`git@github.com:` を `https://github.com/` へ向けるような、scheme やユーザー名だけを変える書き換えは同じリポジトリへ問い合わせるので止めない。ポートは既定のもの（https の 443・ssh の 22）を省いたものと同じに扱い、それ以外のポートへの書き換えは別のサーバーでありうるので止める。`pushInsteadOf` だけの設定は取得先を変えないので止めない。

このゲートが防ぐのは、レビューの収束を記録し忘れたまま PR を作ることまでで、意図的な回避は防がない。証跡そのものが自己申告なので、回避しようとする側は偽の記録を書けば済み、ゲートの側でそれ以上を塞いでも守れる範囲は広がらないため。ゲートには次の限界がある。

- 証跡は記録するエージェント自身の申告で、hook はレビューが実際に行われたかを検証できない（`codex`・`fallback` タグと同じ。下の手順 1 を参照）
- ゲートは手元の git の設定を通してリモートの SHA を読む。`core.sshCommand`・`remote.origin.uploadpack`・プロキシなどの通信設定、origin を独自スキーム（`foo://` など。git は `git-remote-foo` に通信を任せる）にする設定、gh の設定を意図的に変えれば、ゲートが確かめる相手と gh が PR を作る相手を分けられる
- ゲートはリモートへ届く必要があり、`git ls-remote` が失敗・タイムアウトすれば止める
- rebase や squash でコミットの SHA が変わると、内容が同じでも証跡は無くなり、レビューのやり直しが要る
- base のブランチは判定の後にも進んだり force push されたりしうる。マージの時点では、レビューしていない base 側のコミットと組み合わさりうる。default branch を base にするときも同じだが、作業中のブランチを base にする積み重ねた PR では起きやすい
- close した PR の reopen や、`curl` など gh を経由しない API 呼び出しは対象外で、運用上の禁止事項として扱う

## 手順

PR を作成したいとき、以下を自動的に実行する:

### 0. plan / spec 消費チェック

変更が `docs/plans/` `docs/superpowers/plans/` `docs/superpowers/specs/` の設計を実装するものか確認し、消費してよいかを `doc-placement.md` の寿命の節の手順で判断する。このステップは hook による強制対象外なので、都度手動で確認する。フォローアップ TODO が残るという理由で plan / spec を残したまま PR を作成した場合、以後そのままの PR に追加コミットで残タスクを終わらせることがある。マージ前にこのチェックを再実行し、消費できる状態になっていないか確認する。

### 1. レビューと修正を収束まで繰り返す

`.claude/skills/pr-review-loop/SKILL.md` の手順で回す。1 ラウンドは「差分をレビューする → 指摘全体を根本原因でまとめる → 直す」。指摘が 0 件になったラウンドは収束、指摘の根本原因が前ラウンドから変わらなくなったラウンドは途中収束で、`gh pr create` を通すにはどちらも上の「仕組み」節の条件（`accepted` を含む）を満たす必要がある。

レビュアーはラウンドごとに選ぶ。`pr-deep-review` の手順で動くサブエージェントを基本にし、収束させる最後のラウンドは、codex が使える環境では `codex review --base <default-branch>`（`codex-pairing.md`）で行う（条件は上の「仕組み」節を参照）。codex が使えない環境では、codex の代わりに、通常のラウンドとはモデルか手順の違うレビュアー（code-reviewer 系のサブエージェント等）で最後のラウンドを行い、`fallback` を付けて記録する。代わりのレビューを `codex` と記録しない。同一モデル・同一手順で回した通常のラウンドには `fallback` も付けない。記録用の CLI は、`codex` が PATH にあって `codex login status` が成功する環境では `fallback` を拒否する（Codex 自身のネットワークを切ったサンドボックスの中は、使えない環境として扱う。`codex login status` が時間内に終わらない・起動できないときは、どちらとも判定できないので記録しない）。

`codex`・`fallback` タグは記録するエージェント自身の申告であり、hook はそれが実際にそのレビュアーによるものかを検証できない。虚偽の記録は `agent-work-discipline.md` が禁じるツール結果の捏造にあたる。

### 2. ラウンドごとに記録する

ラウンドの指摘に対応し終えるたびに、そのラウンドの指摘件数を添えて記録する。記録は実行したディレクトリのチェックアウトと現在のブランチに付くので、サブモジュールや worktree で作業しているときはそのディレクトリで実行する。`$CLAUDE_PROJECT_DIR` はルートプロジェクトのディレクトリで、設定されていない環境ではルートプロジェクトの絶対パスに置き換える。指摘が 0 件だったラウンドは 0 を渡す（それが収束の証拠になる）。そのラウンドが `codex review` によるものなら `codex`、codex が使えない環境で代わりのレビュアーが行った最後のラウンドなら `fallback` を渡す。途中収束をユーザーが受け入れたラウンドは `accepted` も渡す（このときも件数は実際のまま。0 だと偽らない）。

```bash
bun "$CLAUDE_PROJECT_DIR"/.claude/hooks/record-pr-review.ts <指摘件数> [codex|fallback] [accepted]
```

対応していない指摘があるラウンドは記録しない。件数は「レビュアーが挙げた件数」で、直さないと決めた指摘も含める。

一定のラウンドごとに振り返りが必要になり、済ませるまで、収束しないラウンドを記録できない。振り返りでは、指摘件数が下がっていても、指摘の中身を分類し、レビューが続く原因と別の解決策を確認して診断メモに記録する。停滞（件数が最良値を更新しない）と長期化では `continue` は通らず、`rethink-before-asking` の記録を `--deliberation` で渡し、結論が `proceed` なら `replan`、`ask` なら聞いてから `asked` を記録する。`asked` は常に記録を要し、他の振り返りは `continue` か `replan` を選べる。振り返りの間隔とレビューの長期化は、直近の収束（証跡を書いたラウンド）より後のラウンドだけで数えるので、PR 作成後の外部指摘への対応は数え直しから始まる。間隔と閾値は `.claude/hooks/review-policy.ts` が定め、手順は `pr-review-loop` の「振り返り」にある。

```bash
bun "$CLAUDE_PROJECT_DIR"/.claude/hooks/record-pr-review.ts checkpoint <continue|replan|asked> [--deliberation <見直しの記録>] "<診断メモ>"
```

`asked` も `codex`・`fallback` と同じく自己申告で、hook はユーザーへ確認したかを検証できない。

### 3. PR 作成

2 ラウンド以上・最後が codex review（codex が使えない環境では fallback のレビュー）で現在の HEAD に対して 0 件になれば、記録用の CLI がその HEAD の証跡を書く。その HEAD を push すれば `gh pr create`（GraphQL が使えない環境では `create-pr.ts`）が通る。途中収束（直しても指摘の根本原因が変わらない）は自分では閉じない。残る指摘と直さない理由をユーザーに示し、ユーザーが残りを受け入れたときだけ、その判断を PR 本文に書いて、現在の HEAD に対する codex review（codex が使えない環境では fallback のレビュー）のラウンドを実際の指摘件数のまま `accepted` を付けて記録する（0 件だったと偽らない）。

## レビュー指摘への対応方針

**見つけたものは全て報告する。「問題ありませんでした」で済ませない。**

レビューで完全に問題がないことはほぼありえない。軽微なものでも見つけた事実を報告し、修正するか・あえてしないかを判断と理由付きで伝える。

| 重要度           | 対応                                                                           |
| ---------------- | ------------------------------------------------------------------------------ |
| Critical / Major | 即座に修正                                                                     |
| Minor            | 積極的に修正する。あえて修正しない場合は理由を明記して報告                     |
| Suggestion       | 修正するか、「こういうのを見つけたが、〇〇の理由で今回は修正しなかった」と報告 |

### 報告フォーマット

修正した指摘だけでなく、あえて修正しなかったものも含めて報告する:

```
## レビュー結果
### 修正した指摘
- [内容と修正内容]

### 見つけたが修正しなかったもの
- [内容] — 修正しなかった理由: [理由]
```

### アンチパターン

- 「特に問題ありませんでした」とだけ報告する → 何を見て何を判断したか不明
- 軽微な指摘を黙って無視する → 見つけた事実自体を報告する
- 全部直して報告にだけ「問題なし」と書く → 何を直したかも書く

### 指摘が同じ根本原因を指して振動したら打ち切る

複数ラウンドのレビューでは、命名や共通化のような指摘が、ラウンドごとに違う解決策を提案しながら再発することがある。指す先が同じ根本原因（例:「薄い try-catch をヘルパーに切り出すべきか」）なら、往復のたびに採用・却下を繰り返さず、一度判断したら理由とともに固定し、以後の同種指摘は「検討済み」として打ち切る。

## 注意

- ラウンドの記録はブランチごとに、対象チェックアウトの git 共通ディレクトリの `claude/pr-review/<ブランチ名>.rounds` に置く（`.claude/hooks/review-count.ts`）。linked worktree から記録しても主チェックアウトと同じ場所になり、別ブランチの記録とはファイル名で分かれる。サブモジュールの記録は、そのサブモジュール自身の git 共通ディレクトリ（親リポジトリの `.git/modules/<名前>`）に置かれ、親リポジトリの記録とは混ざらない
- 収束と振り返りの判定は、記録のうちレビュー範囲 `<default-branch>...HEAD` に入るコミット（HEAD から辿れて、origin の default branch の先端からは辿れないもの）をレビューしたものだけを数える。default branch に取り込まれた前の作業（merge commit・fast-forward のどちらでも）、同じ名前で作り直したブランチ、rebase で履歴から外れたコミットへの記録は、ファイルに残っても数えない。新しいコミットの無いブランチでは何も数えない。`origin/HEAD` が設定されていないリポジトリでは、HEAD から辿れるかだけで絞る（`git remote set-head origin --auto` で設定できる）。外部指摘後の push ゲートも、指摘を観測した後のラウンドに同じ絞り込みをかける
- PR を作成しても記録は消えない。マージ後に同じ名前でブランチを作り直した場合も、上の範囲の絞り込みで前の作業の記録は数えない

## 既存 PR への追加コミットでは「指摘は外部レビューが見つけてくれる」に頼らない

このルールが強制されるのは `gh pr create` の瞬間だけだが、避けたい振る舞いは PR 作成後に積む追加コミットにもそのまま当てはまる。**push した変更に、外部のレビュー（`codex review` や CI）から指摘が来るだろうと自分で予測できているなら、その予測が立った時点で、push する前に自分のレビューループを回して収束させる。** 「とりあえず push すれば `codex review` が拾ってくれる」という考え方で、予測できている問題を外部レビューに投げない。

外部レビューへ先に push して指摘を待つと、レビューサービスの利用枠・CI の実行時間・往復の時間を同時に浪費する。

これは push のたびに機械的にレビューループを挟めという話ではない。自明に安全な変更（typo 修正、コメントの言い換え、既にレビュー済みの内容の再掲など）にまで律儀にループを回す必要は無い。判断が要るのは「この差分は指摘されそうか」という見立てで、見立てが立たない・自信が無いときは、外部レビューに委ねてよい。見立てが立っているのに投げるのをやめる、というのがこの節の対象。

`gh pr create` と違って、指摘を予測できているかは hook で判定できないので、都度自分で判断する。指摘を予測して自分のレビューループへ回すときの手順は、PR 作成前のループと同じ（各ラウンドはサブエージェントでレビューし、収束させる最後のラウンドは `codex review`、codex が使えない環境では fallback のレビューで行う）。push 後に届いた指摘が、予測できたはずなのに見送ったものだったら、次からはその種の変更を予測対象に加える。

**GitHub 上で実際にレビュー指摘が届いた場合は、予測の有無にかかわらずセルフレビューを回す。** 指摘 1 件だけを直して即 push せず、そのラウンドの指摘を根本原因でまとめ、差分全体をローカルで収束させてから push する。外部指摘が異なる HEAD に対して繰り返されたら、`.claude/rules/ci-workflow.md` の「push 後: レビューコメントに対応する」の閾値で止まり、ユーザーに相談する。
