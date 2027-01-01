# Changelog

## 0.39.0

### Minor Changes

- [#968](https://github.com/tktcorporation/vrchat-albums/pull/968) [`cc6f524`](https://github.com/tktcorporation/vrchat-albums/commit/cc6f5244c533de4e3692a330a6bc8c17d376c6e0) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 訪問したワールドのページとインスタンスのページを、どちらも開いてコピーできるようにしました。ワールドを押すと開くカードと、写真のウィンドウの情報で、ワールド名を押すとワールド、公開範囲（Invite+ など）を押すとインスタンスのページが開き、隣のボタンで URL をコピーします。

### Patch Changes

- [#972](https://github.com/tktcorporation/vrchat-albums/pull/972) [`47cd480`](https://github.com/tktcorporation/vrchat-albums/commit/47cd480e7931fbd482541f1593d9ed5b0c73b71f) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 依存ライブラリをまとめて更新しました。アプリの自動更新で使う js-yaml は、脆弱性を修正した 4.3.3 になります。

## 0.38.0

### Minor Changes

- [#966](https://github.com/tktcorporation/vrchat-albums/pull/966) [`1f26471`](https://github.com/tktcorporation/vrchat-albums/commit/1f264716fca0e99ec6c511f6e91ff8fcc68e8c7f) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真をつかんで、ブラウザのアップロード欄や Discord、フォルダへそのまま落とせるようにしました。渡るのは元の写真ファイルで、複数選んでからつかむと、選んだ分をまとめて渡せます。拡大して見ている写真は、下の写真の列からつかめます。

## 0.37.0

### Minor Changes

- [#963](https://github.com/tktcorporation/vrchat-albums/pull/963) [`b6df61b`](https://github.com/tktcorporation/vrchat-albums/commit/b6df61b47cce53df95ad505c79f9d3b01334f6fe) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Windows で、ボタンを押さなくても新しい版になるようにしました。アプリを使っている間に裏で用意し、閉じると切り替わり、次に開いたときには新しい版になっています。「再起動して更新」を押したときも、2 秒ほどで開き直します。

## 0.36.2

### Patch Changes

- [#957](https://github.com/tktcorporation/vrchat-albums/pull/957) [`328d91a`](https://github.com/tktcorporation/vrchat-albums/commit/328d91a4ea9a4cf209509aa2069eafc80fc48fd8) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 取り込みの履歴が 1 件壊れていても、新しい取り込みができるようにしました。履歴のフォルダの名前を変えたときに、それより古い取り込みを先に戻せてしまい、記録が余分に消えることがあったのも直しました。

- [#959](https://github.com/tktcorporation/vrchat-albums/pull/959) [`b7357a3`](https://github.com/tktcorporation/vrchat-albums/commit/b7357a3035f2d2176db4303862f519378a9e82d4) Thanks [@tktcorporation](https://github.com/tktcorporation)! - VRChat の新しいログを保存できなければ（ディスクの空きが無い、フォルダに書き込めないなど）、起動したときにも画面で知らせ、ログのフォルダを開くボタンを出すようにしました。これまで起動時は何も出ず、VRChat が元のログを消すと、その間の記録が戻せなくなることがありました。

- [#961](https://github.com/tktcorporation/vrchat-albums/pull/961) [`66b994f`](https://github.com/tktcorporation/vrchat-albums/commit/66b994f1fadff5753b356ca7ee9fdafe587cf275) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Windows で、更新のボタンが出ているときにアプリを閉じてすぐ開き直すと、開いたアプリが突然終わり、そのまま開かないことがある不具合を直しました。アプリを閉じただけでは更新が始まらなくなり、「再起動して更新」を押したときだけ新しい版に入れ替わります。

- [#958](https://github.com/tktcorporation/vrchat-albums/pull/958) [`381531d`](https://github.com/tktcorporation/vrchat-albums/commit/381531d7a76427d88953729dd8333043b07fa846) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 保存したログを読み込むとき（初めて起動したときや「訪問の記録を作り直す」など）に、壊れて読めないものがあれば、どの月かと、ログのフォルダを開くボタンを出すようにしました。
  保存したログを 1 つも読めないときも、VRChat のログの保存さえできれば、写真は読み込むようにしました。

- [#956](https://github.com/tktcorporation/vrchat-albums/pull/956) [`f448fc9`](https://github.com/tktcorporation/vrchat-albums/commit/f448fc9cad1be7052056fe8c62b18bc3438c8cca) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 保存したログに壊れて読めない月があるとき、その前の月の最後の訪問が、別のワールドの名前で登録されないようにしました。保存したログをテキストエディタで保存し直して改行の書き方が変わっていても、同じ記録を二重に保存しないようにしました。

## 0.36.1

### Patch Changes

- [#950](https://github.com/tktcorporation/vrchat-albums/pull/950) [`7299cd8`](https://github.com/tktcorporation/vrchat-albums/commit/7299cd87146a55c59a8a082c18689b5b1fd4a8f4) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 更新のために「再起動して更新」を押したとき、アプリが急に消えて落ちたように見えることがなくなりました。閉じるまでの間は更新中の画面が出て、Windows ではそのままインストーラの窓につながります。使っていないファイルを配布物から外したので、ダウンロードも、入れ替えにかかる時間も短くなりました。

- [#952](https://github.com/tktcorporation/vrchat-albums/pull/952) [`fe53b2e`](https://github.com/tktcorporation/vrchat-albums/commit/fe53b2e266de18a4c4c3751cae5171029f328076) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ダークモードの写真一覧を暗くしました。Windows では、ウィンドウの後ろが黒いときに白っぽく見えなくなります。

- [#946](https://github.com/tktcorporation/vrchat-albums/pull/946) [`ec87071`](https://github.com/tktcorporation/vrchat-albums/commit/ec870710d1a75920fa31c3b23ed403402ef0db8a) Thanks [@tktcorporation](https://github.com/tktcorporation)! - VRChat のログが多いときに、新しい訪問の記録が保存されなかったり、過去のログの取り込みに失敗したりすることがある問題を直しました。

- [#949](https://github.com/tktcorporation/vrchat-albums/pull/949) [`77d49cc`](https://github.com/tktcorporation/vrchat-albums/commit/77d49ccd7402e635ed200e3e6a2f98111cf7cc1d) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ウィンドウの上のバーにあるボタン（閉じる・最大化・最小化・検索・設定など）が押せない不具合を直しました。

## 0.36.0

### Minor Changes

- [#927](https://github.com/tktcorporation/vrchat-albums/pull/927) [`f93ce22`](https://github.com/tktcorporation/vrchat-albums/commit/f93ce226ebab4aa2e8b1ca9e8c5346bb1c701d1b) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Windows 11 と macOS で、一覧のウィンドウを使っている間、後ろの壁紙がすりガラスのようにぼけて透けるようになりました。角も、ほかのアプリと同じように丸くなります。
  
  ウィンドウの輪郭が、黒い背景の上でも分かるようになりました。
  
  Windows では、一覧のウィンドウを画面の端へ寄せて並べたり、Windows キーと矢印キーで動かしたりできます。
  
  最大化して閉じると、次も最大化して開きます。

### Patch Changes

- [#927](https://github.com/tktcorporation/vrchat-albums/pull/927) [`f93ce22`](https://github.com/tktcorporation/vrchat-albums/commit/f93ce226ebab4aa2e8b1ca9e8c5346bb1c701d1b) Thanks [@tktcorporation](https://github.com/tktcorporation)! - macOS で、左上の閉じる・最小化・拡大のボタンが月の見出しに重ならないようにしました。右上の同じボタンは macOS では出しません。写真のウィンドウも同じ形にしました。

## 0.35.0

### Minor Changes

- [#933](https://github.com/tktcorporation/vrchat-albums/pull/933) [`930dc18`](https://github.com/tktcorporation/vrchat-albums/commit/930dc183fba3624a20ee661ecafb82a5af6cc413) Thanks [@tktcorporation](https://github.com/tktcorporation)! - アプリの更新が、いまどこまで進んでいるか分かるようになりました。ダウンロード中は上の操作バーと設定に進み具合が出て、終わるとそのまま「再起動して更新」のボタンに変わります。ダウンロードや確認に失敗したときも画面に出て、やり直せます。

### Patch Changes

- [#934](https://github.com/tktcorporation/vrchat-albums/pull/934) [`888c549`](https://github.com/tktcorporation/vrchat-albums/commit/888c5495f823c3a5ecbdbfe07939fd36240b0262) Thanks [@tktcorporation](https://github.com/tktcorporation)! - VRChatのログから書き写した記録が、量の多い月やアプリが途中で終わった後に失われることがある問題を直しました。

- [#937](https://github.com/tktcorporation/vrchat-albums/pull/937) [`4a37575`](https://github.com/tktcorporation/vrchat-albums/commit/4a375756d0306af4c613e334d39ecd035771eea8) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 書き出しに、保存しているログの行がすべて入るようになりました。別の PC に取り込むと、同じ記録が戻ります。期間を選んだときに、最初の秒の記録が抜けることもなくなりました。
  
  選んだものの中に、読めないものやログの無いものがあるのに、取り込みが成功と表示されることもなくなりました。
  
  参加に失敗したワールドの記録に、次に入ったワールドの名前を付けないようにしました。
  
  名前が変わる前のアプリからログを引き継ぐのに失敗したとき、次の起動でもう一度案内するようにしました。

- [#936](https://github.com/tktcorporation/vrchat-albums/pull/936) [`66e9d4d`](https://github.com/tktcorporation/vrchat-albums/commit/66e9d4d03460a8a5606a09e40071a488012fdb09) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 取り込みを「元に戻す」と、その取り込みで増えた分だけが消えるようになりました。取り込みの後に貯まった記録は残り、途中でアプリが落ちても記録を失いません。続けて取り込んだときは、新しい方から順に戻せます。前の版での取り込みは、この版では元に戻せません。
  
  今より古い記録を取り込んでも画面に出ない問題も直しました。

- [#935](https://github.com/tktcorporation/vrchat-albums/pull/935) [`d9d9afe`](https://github.com/tktcorporation/vrchat-albums/commit/d9d9afe613627e8771345f32b920d1dc9e141a32) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 同じ秒に何人も入ってきたときに、一部の人が記録に出ないことがある問題を直しました。記録を作り直すたびに退出の記録が重複して増える問題も直しました。すでに抜けている人は、設定の「訪問の記録を作り直す」で記録に入ります（VRChatのログがアプリに残っている分）。

- [#939](https://github.com/tktcorporation/vrchat-albums/pull/939) [`7db42e0`](https://github.com/tktcorporation/vrchat-albums/commit/7db42e0d2ab627bb255e8be075fc83afe4d8c753) Thanks [@tktcorporation](https://github.com/tktcorporation)! - VRChat のログやそのフォルダが見つからずに同期が失敗したとき、何を確かめればよいかを表示するようにしました。

- [#942](https://github.com/tktcorporation/vrchat-albums/pull/942) [`d5734b5`](https://github.com/tktcorporation/vrchat-albums/commit/d5734b57b876948e343bf00607700f1e18f81f97) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 別の PC の新しい記録を取り込んだ後に、もう一度取り込んで「元に戻す」と、この PC の VRChat のログにある記録まで消えることがある問題を直しました。

## 0.34.0

### Minor Changes

- [#923](https://github.com/tktcorporation/vrchat-albums/pull/923) [`28b4e03`](https://github.com/tktcorporation/vrchat-albums/commit/28b4e039bdcf1d323c3fb25656238c2aa5cb236d) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 一覧の右端の日付バーを見やすくしました。年・月・日の目盛りが重ならず、写真の上でも文字が読め、指している日付に年も出ます。画面全体の角丸を小さくそろえ、選択した写真や設定の切り替えの見た目も整えました。

- [#928](https://github.com/tktcorporation/vrchat-albums/pull/928) [`d6ff25b`](https://github.com/tktcorporation/vrchat-albums/commit/d6ff25bea1ae53df7fc96b98ec76149652790908) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 一覧の写真の上に、ワールドの絵と名前の見出しを出しました。写真にカーソルを載せると、左の一覧でそのワールドの行が光ります。

- [#924](https://github.com/tktcorporation/vrchat-albums/pull/924) [`6d5c74a`](https://github.com/tktcorporation/vrchat-albums/commit/6d5c74a435dc760b9ea9d64c960e04bcee5338ab) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真の右クリックに「ワールド情報」を足しました。押すと左の一覧でその写真のワールドが選ばれ、時刻やいた人などの情報が開きます。
  
  一覧の見せ方は「左右に分ける」に統一し、設定から並べ方の選択をなくしました。

### Patch Changes

- [#930](https://github.com/tktcorporation/vrchat-albums/pull/930) [`c902ed8`](https://github.com/tktcorporation/vrchat-albums/commit/c902ed85d2f3bc9746cb2c0b4453dd0f5ae2e396) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真一覧を速くスクロールした後に、パソコンが長い間重くなる問題を直しました。通り過ぎた写真のサムネイルは作らず、見えている写真を先に作ります。

- [#931](https://github.com/tktcorporation/vrchat-albums/pull/931) [`039f3c5`](https://github.com/tktcorporation/vrchat-albums/commit/039f3c5ad9253aa82ed08c04bbd0c973ffda7601) Thanks [@tktcorporation](https://github.com/tktcorporation)! - しばらくぶりに起動したときに、写真一覧のサムネイルを作り直して重くなる問題を直しました。保存したサムネイルを、7 日を過ぎても使い続けます。
  外付けドライブを外している間に、その写真が一覧から消えることがある問題も直しました。

- [#932](https://github.com/tktcorporation/vrchat-albums/pull/932) [`05ad758`](https://github.com/tktcorporation/vrchat-albums/commit/05ad7584ca0f5169229ff0c351173d36f424c73f) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真一覧のサムネイルを作る処理を軽くしました。初めて見る写真が続くときの、パソコンの負荷が下がります。

## 0.33.0

### Minor Changes

- [#921](https://github.com/tktcorporation/vrchat-albums/pull/921) [`4995503`](https://github.com/tktcorporation/vrchat-albums/commit/4995503460d09c5db40a0a8061f11977e6cf0264) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真一覧を 1 日ごとにまとめる画面に作り直しました。その日に訪れたワールドと写真を一緒に見返せ、写真を撮らなかった訪問も並びます。朝 5 時までの訪問は、前の日の夜の続きになります。
  
  並べ方は「左右に分ける」と「帯に載せる」の 2 つから、設定の「表示」で選べます。
  
  - ワールドを押すと、時刻・インスタンスの種別・いた人の名前が開きます。
  - インスタンスの種別は、Invite+・Group+・Group Public も見分けます。
  - 入力欄・ダイアログ・設定など全体の見た目を揃えました。
  - 窓の幅や並べ方を変えても、見ていた日の位置が保たれます。
  - 記録の取り込みで、ファイルのドロップが動くようになりました。
  - オフラインで起動しても、つながった後にワールドの絵を取り直します。
  - ワールドの対応機種（PC・Android・iOS）の印と、写真に重ねると出るファイル名の表示は無くしました。

- [#922](https://github.com/tktcorporation/vrchat-albums/pull/922) [`2c33386`](https://github.com/tktcorporation/vrchat-albums/commit/2c33386c00bb9ab6415bb93582b128e6b15ba1e6) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真を押すと、別のウィンドウで大きく開くようになりました。拡大・回転・全画面・スライドショー・情報の表示・ゴミ箱への移動ができ、矢印キーで前後の写真へ移れます。
  
  標準の写真アプリでも開けます。押したときにどちらで開くかは設定の「表示」で選べ、写真の右クリックからはいつでも両方を選べます。

### Patch Changes

- [#915](https://github.com/tktcorporation/vrchat-albums/pull/915) [`263da57`](https://github.com/tktcorporation/vrchat-albums/commit/263da573d40bb56dcea78dbb402bd2dfa4bb6d4c) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 初期設定で保存通知が続行ボタンを隠す問題を修正しました。検索結果がないときはその場で検索を解除でき、共有画面でワールド画像を取得できなかったときは再読み込みできます。

- [#920](https://github.com/tktcorporation/vrchat-albums/pull/920) [`b663716`](https://github.com/tktcorporation/vrchat-albums/commit/b6637169da1830a11d95d694f93af8f5658b0203) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Electron を 45.8.2 に更新し、内蔵 Chromium 156.0.8078.159 のセキュリティ修正を取り込みました。

- [#918](https://github.com/tktcorporation/vrchat-albums/pull/918) [`eb85c99`](https://github.com/tktcorporation/vrchat-albums/commit/eb85c9945442df26f51c95a29f33fe534779c805) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真一覧の操作バーと検索候補に背景の色がほんのり透けるようにし、日時や参加者の区切り線を減らしました。
  
  設定や初期セットアップ、共有画面の枠線を減らし、入力欄や補足を背景色で見分けられるようにしました。
  
  テーマ・言語・書き出し期間の選択方法を揃え、チェックで現在の選択が分かるようにしました。

- [#917](https://github.com/tktcorporation/vrchat-albums/pull/917) [`c876d2b`](https://github.com/tktcorporation/vrchat-albums/commit/c876d2bfd9128e22516d7303615974109a70bfc3) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ワールド画像と名前を手がかりに写真を見返せるよう、参加者と訪問日時の配置を整理しました。名前を押すと参加者全員を確認できます。

## 0.32.0

### Minor Changes

- [#911](https://github.com/tktcorporation/vrchat-albums/pull/911) [`eed5727`](https://github.com/tktcorporation/vrchat-albums/commit/eed57275a026564cd855ce54711e0237bd7fbce2) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Electron を 45 系へ上げます。内蔵の Chromium と Node.js が新しくなります。

- [#911](https://github.com/tktcorporation/vrchat-albums/pull/911) [`eed5727`](https://github.com/tktcorporation/vrchat-albums/commit/eed57275a026564cd855ce54711e0237bd7fbce2) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 設定の保存に使う electron-store を 12 系へ上げます。保存先・ファイル名・項目は変わらず、これまでの設定はそのまま読み込まれます。

### Patch Changes

- [#908](https://github.com/tktcorporation/vrchat-albums/pull/908) [`40f0838`](https://github.com/tktcorporation/vrchat-albums/commit/40f08380d5a65c6da6746154ad3d4571c1e64c5f) Thanks [@tktcorporation](https://github.com/tktcorporation)! - DB の読み書きを Drizzle ORM と Node 組み込みの SQLite に移す。既存の DB は初回の起動時に `backups` フォルダへ複製してから引き継ぐ。引き継げない DB は `backups` フォルダへ退避し、空の DB を作り直して VRChat のログと写真から読み込み直す（その旨をトーストで知らせる）。バックグラウンド同期の通知は、新しく記録した件数だけを数える（すでに記録済みのワールド参加・プレイヤー参加は数えない）。

- [#911](https://github.com/tktcorporation/vrchat-albums/pull/911) [`eed5727`](https://github.com/tktcorporation/vrchat-albums/commit/eed57275a026564cd855ce54711e0237bd7fbce2) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 依存パッケージをパッチ・マイナーの範囲で更新します（Radix UI、Sentry、TanStack Query/Virtual、tRPC、Effect、electron-updater など）。設定ストアが間接的に使う fast-uri を修正版へ上げ、URI の解釈に関する脆弱性を解消します。

- [#911](https://github.com/tktcorporation/vrchat-albums/pull/911) [`eed5727`](https://github.com/tktcorporation/vrchat-albums/commit/eed57275a026564cd855ce54711e0237bd7fbce2) Thanks [@tktcorporation](https://github.com/tktcorporation)! - データベースへの書き込みを順番に並べるキュー（p-queue）を 10 系へ上げます。書き込みが上限時間を超えたときに、これまでと同じくタイムアウトとして扱われることをテストで確かめています。

- [#911](https://github.com/tktcorporation/vrchat-albums/pull/911) [`eed5727`](https://github.com/tktcorporation/vrchat-albums/commit/eed57275a026564cd855ce54711e0237bd7fbce2) Thanks [@tktcorporation](https://github.com/tktcorporation)! - プレイヤー名の表示幅を測るライブラリ（@chenglou/pretext）を 1.0 へ上げます。絵文字などの幅の測り方が改善されます。

## 0.31.6

### Patch Changes

- [#905](https://github.com/tktcorporation/vrchat-albums/pull/905) [`a415f40`](https://github.com/tktcorporation/vrchat-albums/commit/a415f40ba53d889515fa1048b02c8cdbf5dd51db) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真の読み込みや DB の処理を別プロセスで動かし、重い処理の間もウィンドウの操作と描画が止まらないようにする。

- [#907](https://github.com/tktcorporation/vrchat-albums/pull/907) [`d2a5eaf`](https://github.com/tktcorporation/vrchat-albums/commit/d2a5eafa700a2970353dc91db4d7a1af3293ba29) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 設定画面のアップデート確認が、配布元の版が動いている版より古いときに「アップデートあり」と表示していた不具合を直す。

## 0.31.5

### Patch Changes

- [#891](https://github.com/tktcorporation/vrchat-albums/pull/891) [`fedf6c6`](https://github.com/tktcorporation/vrchat-albums/commit/fedf6c658211ba562ac82e3b247bff6a01733720) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真の EXIF を読むネイティブモジュールが使う並列処理ライブラリ（crossbeam-epoch）を、脆弱性を修正した版へ更新した。アプリの動作は変わらない。

- [#893](https://github.com/tktcorporation/vrchat-albums/pull/893) [`880e02d`](https://github.com/tktcorporation/vrchat-albums/commit/880e02dd4865907858efeedb769702b649d4119a) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Electron を修正版の 44.9.1 に更新し、eMudhra の侵害された中間証明書を Chromium と Node.js の TLS 通信でブロックする。

## 0.31.4

### Patch Changes

- [#888](https://github.com/tktcorporation/vrchat-albums/pull/888) [`6eb7623`](https://github.com/tktcorporation/vrchat-albums/commit/6eb7623b97b1efbb8386309add3687e324604c8d) Thanks [@tktcorporation](https://github.com/tktcorporation)! - アプリ更新後の初回起動で「データベースを準備中」が長く続く問題を改善

- [#890](https://github.com/tktcorporation/vrchat-albums/pull/890) [`cd4d9aa`](https://github.com/tktcorporation/vrchat-albums/commit/cd4d9aab192cb6f3484361248c95f2c80d343d53) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 依存パッケージを範囲内で更新した。React・TanStack Query・lucide-react などの patch / minor 更新と、不要になった pnpm の override 8 件の削除を含む。

## 0.31.3

### Patch Changes

- [#882](https://github.com/tktcorporation/vrchat-albums/pull/882) [`931bbf9`](https://github.com/tktcorporation/vrchat-albums/commit/931bbf9b8026d08afd54892e9a8ff02f543dfada) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ログ同期で、保存されずに捨てていたワールド退出の解析をやめる。全件読み込み時の進捗件数に、保存しない項目が数えられなくなる。

- [#887](https://github.com/tktcorporation/vrchat-albums/pull/887) [`e926ab1`](https://github.com/tktcorporation/vrchat-albums/commit/e926ab1a0709db59fee9a36d87e07af9d84be818) Thanks [@tktcorporation](https://github.com/tktcorporation)! - エラー処理の土台にしている Effect TS を 4 系（4.0.5）へ更新した。アプリの動作は変わらない。

- [#886](https://github.com/tktcorporation/vrchat-albums/pull/886) [`76d517c`](https://github.com/tktcorporation/vrchat-albums/commit/76d517ca2ad04ee8d33d44e7eab4d568012d7846) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 起動時とログ同期で写真フォルダを辿るのが 1 回で済むようになり、写真が多いほど同期の待ち時間が短くなる。

- [#883](https://github.com/tktcorporation/vrchat-albums/pull/883) [`f6a7225`](https://github.com/tktcorporation/vrchat-albums/commit/f6a7225886643a36bce138bfcd4688765872acea) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 起動画面の進捗表示を、まとめて届いた進捗は数え上げて滑らかに進め、進捗が届かない間も処理中と分かる動きを出すようにする。OS で動きを減らす設定にしている場合は静止した表示にする。

- [#884](https://github.com/tktcorporation/vrchat-albums/pull/884) [`82ce1a9`](https://github.com/tktcorporation/vrchat-albums/commit/82ce1a9f63aab64e78aea90846b6728ac44b7404) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真フォルダの確認中は確認したフォルダ数を表示しながら進み、統計の集計を待たずに次の処理へ進むようにしました。写真情報は保存が終わってから完了と表示します。写真フォルダの一覧を探している間も進捗バーが進みます。

## 0.31.2

### Patch Changes

- [#880](https://github.com/tktcorporation/vrchat-albums/pull/880) [`7b9ef28`](https://github.com/tktcorporation/vrchat-albums/commit/7b9ef28c7ce9953642a477631266c3e3a40630b1) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 開発・CI で使う Node と、メインプロセス・preload のビルド対象を、Electron 44 に同梱される Node 24 系に揃える。ビルド対象が実行環境と一致するため、Node 24 で使える構文を古い形へ書き換えずに出力する。

- [#877](https://github.com/tktcorporation/vrchat-albums/pull/877) [`96e3245`](https://github.com/tktcorporation/vrchat-albums/commit/96e3245ed2d09216d14a583569ae657cc1235f89) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ファイルやフォルダに権限がなく読めないとき、「存在しない」として処理を進めずにエラーとして扱うようにした。インポート履歴が読めないときは空の履歴ではなく読み込み失敗のメッセージを表示し、旧アプリからの移行でログの読み取りに失敗したときは移行を完了扱いにせず次回に再試行する。

- [#879](https://github.com/tktcorporation/vrchat-albums/pull/879) [`b5f6ea7`](https://github.com/tktcorporation/vrchat-albums/commit/b5f6ea76cee839d5a8ac2115a6eafef3b99fce1d) Thanks [@tktcorporation](https://github.com/tktcorporation)! - サムネイルのキャッシュが上限なく増え続けないよう、古いものと期限切れのものを起動後と 1 日ごとに自動で削除するようにしました

## 0.31.1

### Patch Changes

- [#856](https://github.com/tktcorporation/vrchat-albums/pull/856) [`e1da9ec`](https://github.com/tktcorporation/vrchat-albums/commit/e1da9ece92c060c5b8fd9e587a20e5ebf7899097) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 起動の流れ（利用規約の同意 → 読み込み → 初期設定またはエラー → ギャラリー）を 1 つの状態で管理するようにした。利用規約に同意するまでは、ログと写真の読み込み、ログイン時の自動起動の登録、エラー監視、アップデート確認を始めない。読み込みの再試行はすぐに始まり、同意状況を読めなかったときは再試行できる画面を出す。

- [#858](https://github.com/tktcorporation/vrchat-albums/pull/858) [`9f60082`](https://github.com/tktcorporation/vrchat-albums/commit/9f60082ce7074f429e11860d3f39e4fffefa3ac0) Thanks [@tktcorporation](https://github.com/tktcorporation)! - バックグラウンド常駐中の定期的なログ同期が、ウィンドウを閉じた回数だけ重なって走り、同じ通知が何度も出ることがある問題を直す。定期同期のタイマーはアプリ全体で 1 つだけにする。

- [#862](https://github.com/tktcorporation/vrchat-albums/pull/862) [`3ad5efc`](https://github.com/tktcorporation/vrchat-albums/commit/3ad5efcf7ce7212bae400ef1f9a2853505fa1216) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ログの同期・取り込み・ロールバックを、現在の版の利用規約に同意するまでメインプロセス側でも拒むようにした

- [#865](https://github.com/tktcorporation/vrchat-albums/pull/865) [`84cb2ef`](https://github.com/tktcorporation/vrchat-albums/commit/84cb2ef74d9a3710906a4f97e11e3c7d50cd1460) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Electron を 44.7.2、Sentry を 8.2.0、zod を 4.6.7、electron-log を 5.4.4 にパッチ・マイナー更新し、使っていない依存（autoprefixer・postcss・minimatch）を外した。Sentry のビルド用ツールは開発用の依存に移し、配布物のライセンス一覧から外れる。

- [#851](https://github.com/tktcorporation/vrchat-albums/pull/851) [`1e61cfd`](https://github.com/tktcorporation/vrchat-albums/commit/1e61cfd5a3da4e43bb046a91ae499a8f7e38d560) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 配布するアプリのバイナリで、環境変数や起動引数による Node.js としての起動・デバッガの接続・同梱外のコードの読み込みを無効にする。アプリの見た目や操作は変わらない。

- [#867](https://github.com/tktcorporation/vrchat-albums/pull/867) [`5941745`](https://github.com/tktcorporation/vrchat-albums/commit/594174554742aa1d241366f3a29c356e7be7b9e2) Thanks [@tktcorporation](https://github.com/tktcorporation)! - macOS で新しいバージョンがあるとき、自動ダウンロードを試みる代わりに、ヘッダーと設定画面の「ダウンロードページを開く」ボタンから最新リリースの配布ページを開けるようにしました。

- [#849](https://github.com/tktcorporation/vrchat-albums/pull/849) [`63f0cd5`](https://github.com/tktcorporation/vrchat-albums/commit/63f0cd5e064d4c716fb51abbdebe1d297c968da3) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 画面の見た目や操作は変わらないまま、アプリ画面側から任意の内部メッセージをメインプロセスへ送れないようにする。tRPC の通信路のほかに画面へ公開する操作は、ウィンドウの最小化・最大化・閉じるだけになる。

- [#848](https://github.com/tktcorporation/vrchat-albums/pull/848) [`01a3c26`](https://github.com/tktcorporation/vrchat-albums/commit/01a3c26a329301883a3d143cf55ddfb2265c9d19) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 共有画像の描画用に同梱していた、フォントとして読めない Inter のファイル 4 つを取り除く。共有画像はこれまでどおり Noto Sans JP で描かれ、見た目は変わらない。インストール後のアプリ容量が約 1.2 MB 小さくなる。

- [#853](https://github.com/tktcorporation/vrchat-albums/pull/853) [`a187b11`](https://github.com/tktcorporation/vrchat-albums/commit/a187b1105be4488937143491917e242f13870333) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ギャラリーの選択状態を管理する jotai をメジャー更新する。写真メタデータのテストでだけ使う exiftool-vendored もメジャー更新し、開発用の依存へ移して配布物に含めないようにする。アプリの見た目や操作は変わらない。

- [#855](https://github.com/tktcorporation/vrchat-albums/pull/855) [`1954124`](https://github.com/tktcorporation/vrchat-albums/commit/195412471050b5e5c35fa693991d796c08b65a82) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 起動画面を刷新し、撮影月ごとの写真を年ごとの輪（1 周が 1 年、1 区画が 1 か月）に並べた図と、写真の枚数・訪れたワールドの数・ログに記録されたプレイヤーの数（同じ名前は 1 人として数える）で、読み込みの進み具合が分かるようにする。進み具合は正確な件数で表示され、途中で戻らない。起動時のウィンドウは最初の描画が済んでから表示するので、通常は透明なウィンドウや何も描かれていないウィンドウが先に出ない（描画に 5 秒以上かかったときは、ウィンドウが見つからなくならないよう描画の完了を待たずに表示する）。
  
  写真の読み込み中に VRChat が保存した写真が、その後の差分読み込みで取り込まれずに残ることがあった問題を修正する。

- [#857](https://github.com/tktcorporation/vrchat-albums/pull/857) [`e92f08e`](https://github.com/tktcorporation/vrchat-albums/commit/e92f08e97f0ca9c4e443709e153a2011c2aa37c3) Thanks [@tktcorporation](https://github.com/tktcorporation)! - アプリ内の通知と起動時の読み込みの進み具合が届かず、表示されない問題を直す。Electron 44 に入っている Node では非同期ジェネレーターが標準で `Symbol.asyncDispose` を持つため、通信ライブラリ（trpc-electron）がメインプロセスから画面への購読を始めるたびにエラーになっていた。

- [#850](https://github.com/tktcorporation/vrchat-albums/pull/850) [`9939081`](https://github.com/tktcorporation/vrchat-albums/commit/9939081de5e79664996a9f03ad135773d10e5262) Thanks [@tktcorporation](https://github.com/tktcorporation)! - アプリ内のリンク（GitHub の Issue ページやライセンス表記のリポジトリなど）を、アプリ内の新しいウィンドウではなく既定のブラウザで開くようにする。あわせて、アプリのウィンドウがアプリ外のページへ遷移したり、https 以外のリンク（ファイルや OS の設定画面など）を開いたりしないようにする。

## 0.31.0

### Minor Changes

- [#842](https://github.com/tktcorporation/vrchat-albums/pull/842) [`7846576`](https://github.com/tktcorporation/vrchat-albums/commit/78465766f30ac136074f5626e25437eb4338bfb7) Thanks [@tktcorporation](https://github.com/tktcorporation)! - アプリに同梱する Electron を 44 系へ更新し、Chromium 152・Node.js 24 で動作するようにした。旧版の Electron に残っていた既知の脆弱性が解消される。エラー監視（Sentry）の SDK も新しい版へ更新し、IP アドレス等のユーザー情報を送らない設定を明示した。Electron 44 は macOS 13 以降が必要で、macOS 12 以前では起動できなくなる。

### Patch Changes

- [#839](https://github.com/tktcorporation/vrchat-albums/pull/839) [`e223fb0`](https://github.com/tktcorporation/vrchat-albums/commit/e223fb0139e84267293167a2c089a5128d4f2e7a) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 依存パッケージを semver 互換の範囲で更新し、既知の脆弱性を解消した。アプリに同梱される依存では、自動更新が読む YAML のパーサー（js-yaml）と、設定ファイル検証が使う URI パーサー（fast-uri）の脆弱性を解消した。開発・ビルド用の依存では、shell-quote・brace-expansion・@xmldom/xmldom・browserslist などの脆弱性を解消した。

- [#844](https://github.com/tktcorporation/vrchat-albums/pull/844) [`f1d2626`](https://github.com/tktcorporation/vrchat-albums/commit/f1d26266dc8cf0c10dde76ba8d19caf962647ea1) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真のワールドグループに表示されるプレイヤー一覧とプレイヤー検索の結果が、ギャラリーのワールドの区切りと一致するようになりました。参加時刻が近い別ワールドのプレイヤーが混ざったり、写真から推定したワールド参加で区切られたグループが検索に出なかったりする問題を解消します。

## 0.30.4

### Patch Changes

- [#837](https://github.com/tktcorporation/vrchat-albums/pull/837) [`f39c350`](https://github.com/tktcorporation/vrchat-albums/commit/f39c3509f1c767d7af4ac98c01c55237f2bec4ea) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 依存パッケージを脆弱性対応中心に更新しました（tar の Critical DoS、electron-builder / electron-updater 系の複数 High 脆弱性など）。electron-updater・@sentry/electron・@sentry/cli をパッチ更新しています。

- [#835](https://github.com/tktcorporation/vrchat-albums/pull/835) [`824281c`](https://github.com/tktcorporation/vrchat-albums/commit/824281cf71745436f9f220ee88c0d584c9b7f706) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真一覧のグループヘッダーからシェアダイアログを開くとアプリ全体がフリーズして応答しなくなる不具合を修正しました。

## 0.30.3

### Patch Changes

- [#831](https://github.com/tktcorporation/vrchat-albums/pull/831) [`7837e6d`](https://github.com/tktcorporation/vrchat-albums/commit/7837e6de54919116e055b6e6437adb173c1a6a22) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ログ同期・ワールド参加ログのパース・VRChat API 呼び出しの堅牢性を改善。定期バックグラウンド同期とユーザー操作の同時実行によるデータ不整合、空白ワールド名など不正なログ行によるバッチ全体のパース中断、API リクエストキューの永久ハングを解消。

## 0.30.2

### Patch Changes

- [#820](https://github.com/tktcorporation/vrchat-albums/pull/820) [`ddc78be`](https://github.com/tktcorporation/vrchat-albums/commit/ddc78be13e2b0bf0c46400d406eb9d75456319cf) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 依存パッケージのアップグレード（ランタイム検証可能な範囲）

  - React 19.2.6 / `@trpc/*` 11.17 / `@tanstack/react-query` 5.100 / effect 3.21.2 /
    vite 8.0.14 / vitest 4.1.7 など、レンジ内の更新
  - TypeScript 6.0、lucide-react 1.16、`@sequelize` alpha.48、
    knip 6、`@sentry/vite-plugin` 5、oxfmt 0.52、oxlint 1.67 など
  - tRPC 11.17 で必須化された `ProcedureCallOptions.batchIndex` をテストに追加
  - oxlint 1.67 / tsgo で必要となった `electron/tsconfig.json` の `rootDir` 明示
  - oxlint 1.67 の新ルール対応（存在しなくなったルール削除・新規 correctness ルールの warn 化）
  - 冗長になった `undici` の pnpm.overrides を削除（@sentry/cli の宣言どおり undici 6.26.0
    に自然解決され、セキュリティ下限 6.24.0 を満たす）

  electron 本体 / electron-store / electron-unhandled / jsdom / `@types/node` は
  ランタイム・ABI・ESM・engines 制約の検証が必要なため別 PR に分離。

- [#813](https://github.com/tktcorporation/vrchat-albums/pull/813) [`3847685`](https://github.com/tktcorporation/vrchat-albums/commit/384768517df2e51235f524c1482c3d3a9c00ddd6) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix(electron): 初期化が `unknown timed out` で失敗する問題を解消

  Sequelize の `retry: { max: 10, timeout: 10000 }` 設定が `retry-as-promised` に渡り、クエリ実行全体に 10 秒の壁を作っていたため、PC スリープ復帰直後・SQLite 初回アクセスのスピンアップなど正常に処理可能なクエリでも `TimeoutError: unknown timed out` で初期化が失敗するケースがあった。`retry.timeout` を撤廃し、`retry.max` を 3 に削減、`retry.name` を `'sequelize-query'` に明示。タイムアウト制御は SQLite の `busy_timeout=5000` PRAGMA と DBQueue の `timeout=60000` で代替済み。判断記録は `docs/adr/004-no-sequelize-retry-timeout.md`。

- [#817](https://github.com/tktcorporation/vrchat-albums/pull/817) [`e5be3bf`](https://github.com/tktcorporation/vrchat-albums/commit/e5be3bf27ae41cf49466ebe31904c89f21f13459) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix(deps): macOS ビルドが plist パース失敗で落ちる問題を解消

  `electron-builder --mac` の `createMacApp` → `parsePlistFile` で `DOMParser.parseFromString: the provided mimeType "undefined" is not valid` が発生し macOS ビルドが必ず失敗していた問題を修正。

  原因は PR [#815](https://github.com/tktcorporation/vrchat-albums/issues/815) で追加した `@xmldom/xmldom: ">=0.8.13"` override が upper bound を持たず `0.9.10` まで解決されていたこと。`@xmldom/xmldom@0.9.0` で DOMParser が仕様準拠化されて mimeType 引数が必須化された一方、`plist@3.1.0` は `parseFromString(xml)` のままで追従していないため、xmldom 0.9 系を引き込むと plist のパースが必ず失敗する。

  修正: `pnpm.overrides` の `@xmldom/xmldom` エントリを削除。これにより `plist@3.1.0` 自身の制約 `^0.8.8` が効き、`@xmldom/xmldom@0.8.13`（GHSA-9pgh-qqpf-7wqj 修正済み）に自然解決される。0.8 系の DOMParser は `parseFromString(xml)`（mimeType なし）呼び出しを許容するためプラットフォーム互換性が回復し、セキュリティ後退も発生しない。

- [#815](https://github.com/tktcorporation/vrchat-albums/pull/815) [`b6a2e30`](https://github.com/tktcorporation/vrchat-albums/commit/b6a2e30b527c41b38a431397b2d74526ffda4d54) Thanks [@tktcorporation](https://github.com/tktcorporation)! - セキュリティ強化: Dependabot で報告された脆弱性を解消する依存関係アップデート

  - vite: `^8.0.3` → `^8.0.5` (root) / `^7.1.11` → `^7.3.2` (pages)
    - GHSA-v2wj-q39q-566r (server.fs.deny bypass)
    - GHSA-p9ff-h696-f583 (WebSocket arbitrary file read)
    - GHSA-4w7w-66w2-5vf9 (Optimized Deps `.map` path traversal)
  - postcss: `8.5.6` → `8.5.10` (GHSA-qx2v-qp2m-jg93 XSS)
  - pnpm.overrides 追加:
    - `@xmldom/xmldom: ">=0.8.13"` (GHSA-2v35-w6hq-6mfw / GHSA-f6ww-3ggp-fr8h / GHSA-x6wf-f3px-wcqx / GHSA-j759-j44w-7fr8)

- [#823](https://github.com/tktcorporation/vrchat-albums/pull/823) [`81b9a8d`](https://github.com/tktcorporation/vrchat-albums/commit/81b9a8d9243d33de4969df5a3abeae70156a4d7b) Thanks [@tktcorporation](https://github.com/tktcorporation)! - セキュリティ修正: 脆弱性のある依存を更新

  - `exiftool-vendored`: `^34.3.0` → `^36.0.0`
    - GHSA-cw26-7653-2rp5 (タグ名経由の引数インジェクション, high)
    - 同梱 ExifTool バイナリ (exiftool-vendored.pl 13.59.0) 側の修正を取り込む。EXIF 読み取りで runtime に乗るため対応
  - `tar` override: `>=7.5.11` → `>=7.5.16`
    - node-sqlite3 経由の node-tar 脆弱性 (PAX size override, moderate) を解消。既存 override の追従更新

## 0.30.1

### Patch Changes

- [#790](https://github.com/tktcorporation/vrchat-albums/pull/790) [`d7db9bd`](https://github.com/tktcorporation/vrchat-albums/commit/d7db9bdc00d12726123b3e2b0a93d337fc85be3c) Thanks [@tktcorporation](https://github.com/tktcorporation)! - perf: XMP メタデータ抽出を部分読み込み + バッチ一発呼びで高速化

  従来はファイル全体を `fs::read` で読み込み、1 ファイルずつ N-API 経由で呼んでいたが、
  Rust 側で部分読み込み（JPEG: APP1 マーカースキャン、PNG: iTXt チャンクヘッダー走査）+
  Rayon 全コア並列のバッチ関数に切り替え。

  - 新規: `packages/exif-native/src/xmp/streaming_reader.rs` (Rust テスト 10 件含む)
  - 変更: `read_vrc_xmp` / `read_vrc_xmp_batch` を部分読み込み版に置き換え
  - 変更: `service.ts` を `readXmpTagsBatch` 一発呼びに簡略化
  - 削除: `parsePhotoMetadataBatch` のループ処理（Rust バッチで不要に）

- [#811](https://github.com/tktcorporation/vrchat-albums/pull/811) [`1d867be`](https://github.com/tktcorporation/vrchat-albums/commit/1d867beb84eca9fa9c81e95cf147425b6a2ca267) Thanks [@tktcorporation](https://github.com/tktcorporation)! - feat(lint-contrast): 非テキスト UI コンポーネントとグラデ背景の擬陽性を自動で吸収

  `@vrchat-albums/lint-contrast` に以下を追加:

  - **WCAG 1.4.11 non-text contrast**: `<svg>` / `<circle>` などの SVG primitives と `lucide-react` からインポートしたアイコンコンポーネントは 3:1 基準で評価
  - **グラデーション背景の skip**: `bg-gradient-*` / `bg-linear-*` / `bg-radial-*` / `bg-conic-*` を持つ要素とその配下は単色解釈できないため skip
  - **inline disable directive**: `{/* lint-contrast-disable-next-line */}` / `// lint-contrast-disable` で個別抑制も可能（通常はルール側で解決する escape hatch）

  これにより MigrationDialog / App / PhotoCard 等の装飾アイコンやグラデ上の白文字がコード側に抑制コメントを書かずに擬陽性扱いされなくなる。ユーザー向けの機能変更はなし (内部 lint ツールのみ)。

- [#806](https://github.com/tktcorporation/vrchat-albums/pull/806) [`281fa08`](https://github.com/tktcorporation/vrchat-albums/commit/281fa0834153caf783dc847bf405f83591e6d077) Thanks [@tktcorporation](https://github.com/tktcorporation)! - build: デザインシステム・コントラスト静的検証ツール `@vrchat-albums/lint-contrast` を packages/ 配下に独立パッケージとして追加

  新規の内部開発ツール。`pnpm lint:contrast` でライト/ダーク両モードの WCAG AA コントラストを JSX AST 走査により静的検証する。ユーザー向けの機能変更はなく、本体パッケージの devDependencies 整理 (`oxc-parser` / `culori` 等を新パッケージ側へ移動) とルート scripts への委譲コマンド追加のみ。

- [#791](https://github.com/tktcorporation/vrchat-albums/pull/791) [`625325f`](https://github.com/tktcorporation/vrchat-albums/commit/625325f9c476d3e24814e491b7bd7ee6a0fdf12f) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix: syncRDBClient のマイグレーションスキップが機能していなかったバグを修正

  match() の結果を await していなかったため、同一バージョンでの再起動時も
  毎回 7 テーブルの ALTER TABLE スキーマ比較が実行されていた。

- [#811](https://github.com/tktcorporation/vrchat-albums/pull/811) [`1d867be`](https://github.com/tktcorporation/vrchat-albums/commit/1d867beb84eca9fa9c81e95cf147425b6a2ca267) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix(ui): ライトモードの色トークンを WCAG AA に適合するよう調整

  `--destructive` / `--info` / `--success` / `--warning` / `--muted-foreground` の light mode L 値を下げ、`text-*` / `bg-*` 両用途でコントラスト比 4.5:1 以上を満たすように変更。`--primary` はビビッドオレンジ (52% L) を維持し、`--primary-foreground` を黒 (0% L) に変更することで `bg-primary + text-primary-foreground` ペアの AA を担保。アイコン用途の `text-primary` (App.tsx の progress circle、MigrationDialog のアクセントアイコン) は `text-accent-foreground` (やや濃いめのオレンジ) に置換し非テキスト 3:1 基準をクリア。併せて ErrorBoundary / SearchOverlay / SqliteConsole / MigrationDialog の `text-*/opacity` 付き文言と `text-warning` 本文を、セマンティックトークンの本来の役割に合わせて書き直し。

- [#795](https://github.com/tktcorporation/vrchat-albums/pull/795) [`5f89df7`](https://github.com/tktcorporation/vrchat-albums/commit/5f89df7a525d0f9ae0d9a4846a5163b5846a5188) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix: Rust バッチ関数を AsyncTask 化してローディング中の UI フリーズを解消

  readVrcXmpBatch と readImageDimensionsBatch が同期的な N-API 呼び出しだったため、
  Rayon 並列処理中にメインスレッドがブロックされ UI がフリーズしていた問題を修正。

  - napi-rs の AsyncTask で libuv スレッドプール上で処理を実行し、メインスレッドを非ブロック化
  - XMP ストリーミングリーダーに BufReader(64KB) を追加して syscall 数を大幅削減

- [#794](https://github.com/tktcorporation/vrchat-albums/pull/794) [`e843bfc`](https://github.com/tktcorporation/vrchat-albums/commit/e843bfc2af1f3ae2ad93478c5a5c15bf7c3d9e0b) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix: 初期化前に PhotoGallery が表示される問題を修正

  - Contents コンポーネントが idle 状態で PhotoGallery をレンダリングし、
    DB 未作成の段階でクエリが発火する問題を修正
  - tRPC subscription 未接続時に初期化が永久に開始されない問題を
    3 秒タイムアウトフォールバックで修正

- [#801](https://github.com/tktcorporation/vrchat-albums/pull/801) [`8c66060`](https://github.com/tktcorporation/vrchat-albums/commit/8c660603cb6d655cc3989dc152fab7a12e15198e) Thanks [@tktcorporation](https://github.com/tktcorporation)! - perf: フルロード時の DB バッチ書き込みを高速化（findAll 除去・PRAGMA 最適化・進捗バー対応）

- [#802](https://github.com/tktcorporation/vrchat-albums/pull/802) [`f13184b`](https://github.com/tktcorporation/vrchat-albums/commit/f13184b721cbd5fa612238d255f11b5e2aeb3976) Thanks [@tktcorporation](https://github.com/tktcorporation)! - FULL ロード時のパフォーマンス改善: ワールド名検索の O(n^2)解消と DB バッチ挿入のトランザクション化

- [#800](https://github.com/tktcorporation/vrchat-albums/pull/800) [`285722c`](https://github.com/tktcorporation/vrchat-albums/commit/285722ca23fae371a9b80c34dce5d322b1d4ae39) Thanks [@tktcorporation](https://github.com/tktcorporation)! - perf: PNG XMP 抽出で IDAT 到達時に走査を打ち切り、フルロードを高速化

  VRChat 写真 (16MB, ~1975 IDAT チャンク) のメタデータ抽出で IDAT 以降を
  全走査していた問題を修正。IDAT 到達で打ち切ることで膨大な I/O を回避。

- [#808](https://github.com/tktcorporation/vrchat-albums/pull/808) [`77000b4`](https://github.com/tktcorporation/vrchat-albums/commit/77000b42a5625239bab7fb713b4e3e11d849ba03) Thanks [@tktcorporation](https://github.com/tktcorporation)! - refactor(ui): 設定画面を「余白で語る」デザインにリデザイン

  区切り線・背景色・アイコン装飾・カード枠を大幅に削減し、タイポグラフィと余白だけで階層を表現する設計に統一。サイドバーの罫線、セクションヘッダーのアイコン、`bg-muted` カードラッパー、`border-t` セパレーターを撤去し、Theme/Language/期間プリセットの `border-2` 選択 UI をフラットなトーン差で表現。機能変更なし。

- [#812](https://github.com/tktcorporation/vrchat-albums/pull/812) [`bd4927b`](https://github.com/tktcorporation/vrchat-albums/commit/bd4927b255c97ed722a3652c27c67224f1cf6ba3) Thanks [@tktcorporation](https://github.com/tktcorporation)! - refactor(electron): Effect TS の重複ボイラープレートを SSOT 化

  各 tRPC コントローラーで重複していた `Effect.mapError(e => UserFacingError.withStructuredInfo({...}))`
  パターンを `electron/lib/errorMapping.ts` の `toUserFacing` / `mapByTag` /
  プリセットマッパー (`mapToFileOperationError` / `mapToOpenPathError` / `mapToUnknownError`)
  に集約。Electron 環境検出パターンも `withElectronApp(fallback, fn)` に統一。

  ユーザー向け挙動の変更はなし。エラーメッセージの内容と表示タイミングは旧コードと等価。

  - 新規: `electron/lib/errorMapping.ts`, `errorMapping.test.ts`
  - 追加: `electron/lib/electronModules.ts` に `withElectronApp` ヘルパー
  - 削除: `electron/lib/dbHelper.ts` の未使用コメントアウト 150 行と未使用エラー型
  - ast-grep ルール 3 本追加/更新で将来の再発を防止

- [#809](https://github.com/tktcorporation/vrchat-albums/pull/809) [`a4556e7`](https://github.com/tktcorporation/vrchat-albums/commit/a4556e7fe1c28bda1260b8d0c95b35ccef370b69) Thanks [@tktcorporation](https://github.com/tktcorporation)! - refactor(ui): 設定画面の input 余白と枠を整えた

  - Input の過度な装飾 (border + shadow + backdrop-blur) を撤廃し、`bg-muted/40` のフラットな窪み表現に
  - SettingsField を新設して label→input→error を gap-3 で統一、label と input の距離を 16px→12px に圧縮
  - パス設定セクションのフィールド間余白を 24px→40px に広げ、視覚的階層を明確化

- [#810](https://github.com/tktcorporation/vrchat-albums/pull/810) [`9220432`](https://github.com/tktcorporation/vrchat-albums/commit/922043237cdc7620c4d3c7baf576929232c842da) Thanks [@tktcorporation](https://github.com/tktcorporation)! - refactor(ui): 初期セットアップ画面の冗長な案内とステップ番号を削除

  - ステップ 1「フォルダを設定」・ステップ 2「設定を確認」の番号付き UI を削除し、見出し+`PathSettings`+続けるボタンのフラット構成に
  - 外側の「VRChat のログと写真のフォルダを設定してください。」を削除（`PathSettings` 内部の「パス設定」セクション説明と重複していたため）
  - `PathSettings` を囲っていたカードラッパーを削除し、`SettingsSection` の見出し・余白に一本化

## 0.30.0

### Minor Changes

- [#788](https://github.com/tktcorporation/vrchat-albums/pull/788) [`fea539d`](https://github.com/tktcorporation/vrchat-albums/commit/fea539d97ae77cd7546b99d4514bb06f6e7ec571) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Replace exiftool-vendored with Rust napi-rs native module for faster EXIF/XMP handling

### Patch Changes

- [#780](https://github.com/tktcorporation/vrchat-albums/pull/780) [`af3c895`](https://github.com/tktcorporation/vrchat-albums/commit/af3c895070b1e149328eafa0f86ff228afb38eb3) Thanks [@tktcorporation](https://github.com/tktcorporation)! - feat: インデックス再構築時に進捗バーとメッセージを表示

  設定画面の「更新」ボタンでインデックスを再構築する際、
  ログファイル読み込みや DB 保存の進捗がリアルタイムで表示されるようになりました。

- [#789](https://github.com/tktcorporation/vrchat-albums/pull/789) [`2d6dd10`](https://github.com/tktcorporation/vrchat-albums/commit/2d6dd106cd6439df80832b13c7f386b722b5faa0) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真インデックスの画像サイズ取得を高速化: Rust 部分読み込み + Rayon 並列化で Transformer.metadata() を置き換え

- [#784](https://github.com/tktcorporation/vrchat-albums/pull/784) [`df7b9a3`](https://github.com/tktcorporation/vrchat-albums/commit/df7b9a3babbcd814058df93832b7c7edf9f586af) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ローカルワールドのログエラーノイズを修正

  - ローカルワールド参加時（wrld_xxx:wrld_xxx 形式）の INVALID_INSTANCE_ID を Sentry エラーから warn に降格
  - [Behaviour] OnPlayerJoinComplete と [Behaviour] RPC を既知ノイズパターンに追加し、未知パターン検出の誤報を抑制

- [#785](https://github.com/tktcorporation/vrchat-albums/pull/785) [`080ea9a`](https://github.com/tktcorporation/vrchat-albums/commit/080ea9aa9fa19209089285f8ecfb7e6806f6ffe5) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真メタデータ抽出の連鎖ハング問題を修正: Promise.race のタイムアウト後も instance.read() がキューに残る問題に対処するため、タイムアウト時に exiftool インスタンスを強制リセットするリカバリロジックを追加

- [#782](https://github.com/tktcorporation/vrchat-albums/pull/782) [`70eeeaa`](https://github.com/tktcorporation/vrchat-albums/commit/70eeeaaef2d10196add17081045f5c209e8e1bd8) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真メタデータ抽出のハング問題を修正: EXIF 読み取りに 60 秒タイムアウトを追加し、バッチ処理に進捗ログとエラーカウントを追加

## 0.29.4

### Patch Changes

- [#778](https://github.com/tktcorporation/vrchat-albums/pull/778) [`34f98d3`](https://github.com/tktcorporation/vrchat-albums/commit/34f98d3cd946ffd446805f5371fe023f9af7dd54) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix: アップデート後に自動起動フラグがオフになる問題を修正

  ユーザーの自動起動設定の意図を settingStore に永続化し、アプリ起動時に
  OS のログインアイテム登録と照合して不一致があれば再登録するようにした。

## 0.29.3

### Patch Changes

- [#777](https://github.com/tktcorporation/vrchat-albums/pull/777) [`0134441`](https://github.com/tktcorporation/vrchat-albums/commit/01344419277d752e759e8287daa4aa6adcccd9a4) Thanks [@tktcorporation](https://github.com/tktcorporation)! - feat: ネイティブモジュールの asarUnpack/hoist 整合性チェック lint を追加

  napi-rs 系ネイティブモジュールの asarUnpack 入れ忘れや public-hoist-pattern の
  設定漏れを CI で自動検知するスクリプトを追加。

- [#774](https://github.com/tktcorporation/vrchat-albums/pull/774) [`0f7c99f`](https://github.com/tktcorporation/vrchat-albums/commit/0f7c99f830963fd9b2bf72d8cef4b80b66efe950) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix: clip-filepaths のプラットフォーム固有バイナリを asarUnpack に含める

  electron-builder の asarUnpack パターンで clip-filepaths のプラットフォーム固有パッケージ
  （clip-filepaths-win32-x64-msvc 等）が含まれていなかったため、Windows でアプリ起動時に
  「Cannot find module 'clip-filepaths-win32-x64-msvc'」エラーが発生していた問題を修正。

- [#776](https://github.com/tktcorporation/vrchat-albums/pull/776) [`2eafec4`](https://github.com/tktcorporation/vrchat-albums/commit/2eafec4ad366ab7f7899212e835c1149d7c5f3c1) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix: clip-filepaths のプラットフォーム固有パッケージを pnpm でホイストする

  .npmrc の public-hoist-pattern に clip-filepaths のみが指定されており、
  プラットフォーム固有パッケージ（clip-filepaths-win32-x64-msvc 等）がホイストされて
  いなかった。pnpm の isolated モードではこれらが node_modules/.pnpm/ 内に配置される
  ため、electron-builder の asarUnpack パターンに一致せず、asar 内に閉じ込められて
  ランタイムで "Cannot find module" エラーが発生していた。

- [#772](https://github.com/tktcorporation/vrchat-albums/pull/772) [`a5e1162`](https://github.com/tktcorporation/vrchat-albums/commit/a5e11628e6338819919eb2c1e38537138250a5a9) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix: ネイティブバインディングが見つからないエラーを修正

  pnpm の isolated node_modules 構造で、@napi-rs/image 等のプラットフォーム固有の
  オプショナル依存パッケージが electron-builder のパッケージングに含まれない問題を修正。
  .npmrc に public-hoist-pattern を追加し、ネイティブモジュールをホイストするようにした。

## 0.29.2

### Patch Changes

- [#770](https://github.com/tktcorporation/vrchat-albums/pull/770) [`11a7072`](https://github.com/tktcorporation/vrchat-albums/commit/11a707236abee8569a7ad300fe64447418844706) Thanks [@tktcorporation](https://github.com/tktcorporation)! - oxlint でカバー済みの lint-floating-promises と不要な lint-neverthrow を削除

## 0.29.1

### Patch Changes

- [#767](https://github.com/tktcorporation/vrchat-albums/pull/767) [`0fe6df6`](https://github.com/tktcorporation/vrchat-albums/commit/0fe6df6a8331a628716e8b7753350c21b0f0a15b) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 未知ログパターン検知の Sentry 大量送信を抑制

## 0.29.0

### Minor Changes

- [#765](https://github.com/tktcorporation/vrchat-albums/pull/765) [`3ad0ec6`](https://github.com/tktcorporation/vrchat-albums/commit/3ad0ec60360956605bf37a12cd02f5b6675e8e6e) Thanks [@tktcorporation](https://github.com/tktcorporation)! - アプリ情報画面にアップデート確認・インストール機能を追加

- [#763](https://github.com/tktcorporation/vrchat-albums/pull/763) [`307cfcf`](https://github.com/tktcorporation/vrchat-albums/commit/307cfcfea8185761bcb63e84cbbc209f88b2f2c0) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Vite 8 + Rolldown へのアップグレード。バンドラーが Rolldown（Rust 製）に統一され、ビルド速度が向上。

## 0.28.2

### Patch Changes

- [#761](https://github.com/tktcorporation/vrchat-albums/pull/761) [`39a88b3`](https://github.com/tktcorporation/vrchat-albums/commit/39a88b3a499126d55c5b681aa746dd3b3e2cb854) Thanks [@tktcorporation](https://github.com/tktcorporation)! - セキュリティ修正: electron, electron-builder, tar 等の依存パッケージを更新し、23 件の脆弱性を 1 件(low)に削減。サプライチェーン攻撃対策として .npmrc に min-released-date=3d を追加。

## 0.28.1

### Patch Changes

- [#758](https://github.com/tktcorporation/vrchat-albums/pull/758) [`b0fcb81`](https://github.com/tktcorporation/vrchat-albums/commit/b0fcb8193c35ce672aa57c43981f782ae9098c18) Thanks [@tktcorporation](https://github.com/tktcorporation)! - セキュリティ強化: 脆弱な依存パッケージのオーバーライド追加、ts-prune 削除、.npmrc 設定追加

## 0.28.0

### Minor Changes

- [#751](https://github.com/tktcorporation/vrchat-albums/pull/751) [`de1efd7`](https://github.com/tktcorporation/vrchat-albums/commit/de1efd74119d465d0e2cfb8db3b0a0caa5623e68) Thanks [@tktcorporation](https://github.com/tktcorporation)! - World Join 画像に EXIF メタデータ（サムネイル、撮影日時、説明）を埋め込む機能を追加

- [#736](https://github.com/tktcorporation/vrchat-albums/pull/736) [`ac7393e`](https://github.com/tktcorporation/vrchat-albums/commit/ac7393e2436bd03462439d83f5c8d4c410f23f95) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Effect TS エラーハンドリング改善: try-catch を Effect パターンに変換し、no-try-catch lint ルールを追加

- [#734](https://github.com/tktcorporation/vrchat-albums/pull/734) [`d302147`](https://github.com/tktcorporation/vrchat-albums/commit/d30214741353f5a7d2ff32ad04e1d98673bcb182) Thanks [@tktcorporation](https://github.com/tktcorporation)! - neverthrow を Effect TS に全面移行。サービス層・コントローラー層・テストの全 73 ファイルを Effect パターンに変換し、型安全なエラーハンドリングと遅延評価の恩恵を得られるようにした。

- [#756](https://github.com/tktcorporation/vrchat-albums/pull/756) [`6e43ffb`](https://github.com/tktcorporation/vrchat-albums/commit/6e43ffbe96a680e66c9067c23401165a34d43c61) Thanks [@tktcorporation](https://github.com/tktcorporation)! - oxlint の style/pedantic カテゴリを有効化し、より厳格な lint 設定に移行

- [#731](https://github.com/tktcorporation/vrchat-albums/pull/731) [`3a38917`](https://github.com/tktcorporation/vrchat-albums/commit/3a389171ba14a7808856b07b9ee8cce144c31a38) Thanks [@tktcorporation](https://github.com/tktcorporation)! - World Join 画像自動生成機能を追加。ワールド参加時にワールド情報とプレイヤー一覧を含む画像を自動生成し、VRChat 写真フォルダに保存します。resvg-js による画像生成パイプラインの統一も含みます。

### Patch Changes

- [#749](https://github.com/tktcorporation/vrchat-albums/pull/749) [`2e2e511`](https://github.com/tktcorporation/vrchat-albums/commit/2e2e511c6274f6821e6ec9ee8d9320d95897ad58) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Electron モジュールの遅延取得ヘルパーを集約し、リンタールールを追加

- [#757](https://github.com/tktcorporation/vrchat-albums/pull/757) [`106bf48`](https://github.com/tktcorporation/vrchat-albums/commit/106bf484b6ccefa3428d5ff40e96e50258bb2967) Thanks [@tktcorporation](https://github.com/tktcorporation)! - oxlint の重要なルールを厳格化: no-floating-promises と no-misused-promises を error に昇格し、新たに react/no-array-index-key, jsdoc/check-tag-names, jsx-a11y/no-static-element-interactions, no-anonymous-default-export を warn で有効化

- [#754](https://github.com/tktcorporation/vrchat-albums/pull/754) [`b8a9b0d`](https://github.com/tktcorporation/vrchat-albums/commit/b8a9b0db3f8cc8cc57679c47541c395ed4817a4b) Thanks [@tktcorporation](https://github.com/tktcorporation)! - World Join 画像の EXIF 書き込み失敗を修正。JPEG バッファに対して .png 拡張子の一時ファイルを使用していたため exiftool がフォーマット不一致エラーを返していた問題を、マジックバイトから拡張子を自動判定するように修正。

- [#748](https://github.com/tktcorporation/vrchat-albums/pull/748) [`a810f30`](https://github.com/tktcorporation/vrchat-albums/commit/a810f3012d3abe72de0bf17b2330d513726b4485) Thanks [@tktcorporation](https://github.com/tktcorporation)! - fix: PR [#744](https://github.com/tktcorporation/vrchat-albums/issues/744) (oxlint 移行) で巻き戻った logSync の修正を再適用

  - [#742](https://github.com/tktcorporation/vrchat-albums/issues/742): World Join 画像生成で写真ディレクトリのデフォルトフォールバックを復元
  - [#738](https://github.com/tktcorporation/vrchat-albums/issues/738): INCREMENTAL モードでの preLoadedLogLines 最適化を復元

- [#752](https://github.com/tktcorporation/vrchat-albums/pull/752) [`9322492`](https://github.com/tktcorporation/vrchat-albums/commit/9322492e318b873ae6b5294aab2938ee114d6cad) Thanks [@tktcorporation](https://github.com/tktcorporation)! - CHANGELOG.md を oxfmt の ignorePatterns に追加し、changeset-release ワークフローの失敗を修正

- [#755](https://github.com/tktcorporation/vrchat-albums/pull/755) [`a3769c8`](https://github.com/tktcorporation/vrchat-albums/commit/a3769c81b9c56f874056892c7082ac2624d075e0) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Fix all 167 oxlint warnings across 57 files (no-shadow, no-nested-ternary, consistent-function-scoping, no-floating-promises, no-misused-promises, unbound-method, no-unsafe-\*)

- [#741](https://github.com/tktcorporation/vrchat-albums/pull/741) [`94c7ca2`](https://github.com/tktcorporation/vrchat-albums/commit/94c7ca2c446cd1be5f136d126f6ab7aa6273a600) Thanks [@tktcorporation](https://github.com/tktcorporation)! - getSessionInfoBatchEffect のエラー型を never に修正し、tRPC 側の不要な mapError を削除

- [#745](https://github.com/tktcorporation/vrchat-albums/pull/745) [`e50ff87`](https://github.com/tktcorporation/vrchat-albums/commit/e50ff87625c29759f9a82d26cdafec94f557983e) Thanks [@tktcorporation](https://github.com/tktcorporation)! - World Join 画像ダウンロード時に User-Agent ヘッダーを追加し、VRChat CDN からの取得失敗を修正

- [#742](https://github.com/tktcorporation/vrchat-albums/pull/742) [`0a064bd`](https://github.com/tktcorporation/vrchat-albums/commit/0a064bdf091397d6214c60dd53cfdad0dae6bd8f) Thanks [@tktcorporation](https://github.com/tktcorporation)! - World Join 画像生成で写真ディレクトリ未設定時にデフォルトパスへのフォールバックが効かないバグを修正

- [#750](https://github.com/tktcorporation/vrchat-albums/pull/750) [`44cd063`](https://github.com/tktcorporation/vrchat-albums/commit/44cd0631d173fab6e11b5dd6e919208665032011) Thanks [@tktcorporation](https://github.com/tktcorporation)! - push 前の検証を強制する hookify ルールを追加

- [#744](https://github.com/tktcorporation/vrchat-albums/pull/744) [`64dfe3d`](https://github.com/tktcorporation/vrchat-albums/commit/64dfe3d34676bcce54f558d4e261d36c071a8fbb) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Biome から oxlint + oxfmt へ移行

- [#738](https://github.com/tktcorporation/vrchat-albums/pull/738) [`f798b1f`](https://github.com/tktcorporation/vrchat-albums/commit/f798b1f132c19efab765f2bd5f36605a7644e306) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ログ同期の起動時パフォーマンスを最適化: 重複判定キャッシュ導入、ホットパスの Zod オーバーヘッド除去、INCREMENTAL モードでのファイル二重読み込み回避

- [#743](https://github.com/tktcorporation/vrchat-albums/pull/743) [`401d494`](https://github.com/tktcorporation/vrchat-albums/commit/401d4942b211d58ae393c3b6d697917c14492741) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 未知の [Behaviour] ログパターン検出を専用モジュールへ分離し、重複集約により不要な Sentry ノイズを削減

- [#747](https://github.com/tktcorporation/vrchat-albums/pull/747) [`f70aec8`](https://github.com/tktcorporation/vrchat-albums/commit/f70aec89c7c9513cb65a55d13980be6c0d644904) Thanks [@tktcorporation](https://github.com/tktcorporation)! - oxlint ルールの強化: 移行時にオフにされたルールを再有効化し、堅牢性に寄与するルールを error に昇格

- [#737](https://github.com/tktcorporation/vrchat-albums/pull/737) [`77edd71`](https://github.com/tktcorporation/vrchat-albums/commit/77edd71d5a263ba4512d74d2dba9bf0c4ca41e1c) Thanks [@tktcorporation](https://github.com/tktcorporation)! - knip で検出された未使用コードを削除し、CI でエラーとして検出するように変更

## 0.27.0

### Minor Changes

- [#727](https://github.com/tktcorporation/vrchat-albums/pull/727) [`31062b1`](https://github.com/tktcorporation/vrchat-albums/commit/31062b16510f63eae4ab9557473f22874c18fa8c) Thanks [@tktcorporation](https://github.com/tktcorporation)! - logger.warnWithSentry() を追加し、警告レベルのイベントを Sentry に送信可能に。重要な 8 箇所の warn を移行

### Patch Changes

- [#725](https://github.com/tktcorporation/vrchat-albums/pull/725) [`32c7e01`](https://github.com/tktcorporation/vrchat-albums/commit/32c7e0195cfebecce78df9cdfac5a8f31a027ae6) Thanks [@tktcorporation](https://github.com/tktcorporation)! - 写真ファイルが削除・移動された場合の ENOENT エラーを予期されたエラーとして処理し、Sentry への不要な送信を防止

- [#726](https://github.com/tktcorporation/vrchat-albums/pull/726) [`372eff2`](https://github.com/tktcorporation/vrchat-albums/commit/372eff234828bd9f37056dfee35075457ed03d6a) Thanks [@tktcorporation](https://github.com/tktcorporation)! - ワールド参加ログのパーサーが不正なインスタンス ID でクラッシュする問題を修正し、アプリ起動失敗を防止

- [#730](https://github.com/tktcorporation/vrchat-albums/pull/730) [`cdb8a0c`](https://github.com/tktcorporation/vrchat-albums/commit/cdb8a0c5d4222403e4c1e868dc126c179e4d8051) Thanks [@tktcorporation](https://github.com/tktcorporation)! - GitHub Release Notes の生成を git-cliff から CHANGELOG.md（changesets 管理）ベースに統一

## 0.26.0

### Minor Changes

- [#717](https://github.com/tktcorporation/vrchat-albums/pull/717) [`ab3f0c8`](https://github.com/tktcorporation/vrchat-albums/commit/ab3f0c8af5f5db464b2680f45af01132a584a65d) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Changeset によるリリース自動化の導入

- [#722](https://github.com/tktcorporation/vrchat-albums/pull/722) [`47bd9a8`](https://github.com/tktcorporation/vrchat-albums/commit/47bd9a8452b674143f270ae5bb4c2eaf6428e865) Thanks [@tktcorporation](https://github.com/tktcorporation)! - Replace sharp (C++/libvips) with @napi-rs/image (Rust-based) for image processing

- [#721](https://github.com/tktcorporation/vrchat-albums/pull/721) [`e89edbd`](https://github.com/tktcorporation/vrchat-albums/commit/e89edbd09010ee7e328f4897109e2cdbc00567a4) Thanks [@tktcorporation](https://github.com/tktcorporation)! - VRChat 公式 XMP メタデータ（2025.3.1 以降）のパース・保存機能を追加。写真インデックス作成時に撮影者・ワールド情報を自動抽出し DB に保存する。

## [unreleased]

### 🐛 Bug Fixes

- @getgrit/cli を削除し、制限環境でのビルド失敗を修正 (#679)
- UsePhotoGallery の不要な再レンダリングを削減 (#676) (#682)
- VRChat World Instance ID の UUID 形式をサポート (#686)

### 🎨 Styling

- Improve light mode design with cleaner, modern look (#678)

### ⚙️ Miscellaneous Tasks

- Add knip workflow to detect unused code on PRs (#677)
- Knip による未使用コードの整理 (#680)

## [0.25.0] - 2026-01-02

### 🐛 Bug Fixes

- ValidWidth 型で起動時のギャラリー幅 0 問題を根本修正 (#667)
- UseContainerWidth を Callback Ref パターンに変更 (#668)
- 写真一覧の無限ロード問題を修正 (#670) (#671)
- Ensure GritQL CLI works in restricted network environments (#672)
- Electron-is-dev を削除して app.isPackaged に置き換え (#674)

### ⚙️ Miscellaneous Tasks

- Upgrade dependencies and add Node.js version check (#669)
- Upgrade Yarn from 4.1.0 to 4.12.0 (#673)
- Release v0.25.0 (#675)

## [0.24.0] - 2025-12-31

### 🐛 Bug Fixes

- 起動時のフォトギャラリー幅初期化にリトライ機構を追加 (#663)
- Improve Playwright test stability in devcontainer (#664)

### 📚 Documentation

- Improve README structure with bilingual support (#665)

### ⚡ Performance

- Folder-hash から hash-wasm xxhash128 に置き換えてダイジェスト計算を高速化 (#662)

### ⚙️ Miscellaneous Tasks

- Bump version to 0.24.0 (#666)

### Debug

- 写真スキャン増分モード問題のデバッグログ追加 (#661)

## [0.23.0] - 2025-12-31

### 🚀 Features

- Redesign settings screen tab layout (#657)

### 🐛 Bug Fixes

- プレイヤーリストの初期状態をスケルトン表示に統一 (#654)
- Trpc-electron IPC バグによる巨大 toast 表示を抑制 (#655)

### 🚜 Refactor

- Neverthrow error handling patterns improvement (#656)
- デザインシステム刷新 - 8px グリッド・セマンティックトークン統一 (#658)
- 写真スキャン最適化 + Zod brand 型で型安全性向上 (#659)

### ⚙️ Miscellaneous Tasks

- Release v0.23.0 (#660)

## [0.22.0] - 2025-12-30

### 🚀 Features

- Add must-use-result check to neverthrow linter (#647)
- DateJumpSidebar に Google Photos/immich 風機能を追加 (#648)
- 設定画面のトンマナを統一 (#649)

### 🐛 Bug Fixes

- スクロール時のレイアウトシフトを改善 (#645)
- レイアウトシフト対策 - Immich 方式スケルトン実装とアニメーション削除 (#650)
- レイアウトシフト・上方向スクロール問題の解消と幅計算の一元化 (#651)
- 本番ビルドでグループ高さが統一される問題を修正

### ⚡ Performance

- メモリ使用量を最適化 (#646)

### ⚙️ Miscellaneous Tasks

- Release v0.22.0 (#653)

## [0.21.0] - 2025-12-23

### 🚀 Features

- Upgrade Tailwind CSS from v3 to v4 (#640)

## [0.20.0] - 2025-12-22

### 🚀 Features

- Claude Code v2 のベストプラクティスと linter システムの実装 (#617)
- 利用規約を Markdown 形式に変換しスタイル・内容を改善 (#619)
- Upgrade Electron to v39 for Node.js 22 compatibility (#632)

### 🐛 Bug Fixes

- Restrict platform display to Windows only in landing page (#590)
- プラットフォーム別アプリアイコンの自動生成システムを実装 (#597)
- 初回起動時以外でも「初期化中」と表示される問題を修正 (#610)
- GitHub Actions ワークフローの依存関係インストール処理を統一 (#612)
- Yarn workspace の依存関係インストール問題を修正 (#613)
- Yarn workspace の依存関係と Landing Page デプロイワークフローを修正 (#614)
- Grit CLI を devDependencies に追加して CI の lint エラーを修正 (#621)
- Tsx を devDependencies に追加して npx 依存を解消 (#622)

### ⚙️ Miscellaneous Tasks

- Remove unused icon files and update electron-builder configuration (#595)
- 開発環境設定の改善と MCP サーバー統合 (#596)
- ドキュメントの整理と XML 検証ツールの追加 (#600)
- 依存関係の包括的アップデートとバージョン管理改善 (#601)
- Update dependencies to latest minor and patch versions (#603)
- コンテナ環境での Electron 起動に--no-sandbox オプションを追加 (#604)
- Update landing page dependencies to latest patch versions (#605)
- Upgrade 12 major dependencies including React 19, tRPC v11, TanStack Query v5 (#606)
- Chrome DevTools MCP サーバーと開発環境の設定追加 (#615)
- 開発環境設定の改善 (#627)

## [0.19.0] - 2025-08-11

### 🚀 Features

- Improve instance type display with confidence-based detection (#558)
- Remove photo count display from LocationGroupHeader (#561)

### 🐛 Bug Fixes

- _(#549)_ LogLoad 中のエラーハンドリングを改善し、部分的な成功を許容 (#551)
- Replace wildcard pattern in sentry:sourcemaps script with explicit script names (#571)
- Improve light mode contrast by making foreground elements brighter (#574)
- Update LP image references to use playwright/previews images (#578)
- Automate landing page screenshot sync from playwright tests (#581)
- Automate landing page screenshot sync and UI improvements (#583)
- 右クリック写真コピーで全選択写真をコピーできない問題を修正 (#587)
- Screen イベントリスナーのクリーンアップ処理を追加 (#589)

### 🚜 Refactor

- Eliminate code duplication in logFileReader.ts (#560)

### 🎨 Styling

- Lighten glass-panel shadow for better visual weight (#567)

### ⚙️ Miscellaneous Tasks

- エラーハンドリングとプレイヤーアクションパーシングの堅牢性向上 (#565)
- Upgrade Zod to v4.0.5 (#573)
- Release v0.19.0 (#592)

## [0.18.0] - 2025-06-30

### 🚀 Features

- 写真選択 UI をモダンでシンプルなデザインに改善 (#497)
- ランディングページの実装と Tailwind CSS v4 への移行 (#532)
- VRChat Albums 紹介用ランディングページの実装 (#533)
- _(#529)_ ウィンドウヘッダーのダブルクリックで最大化/復元機能 (#537)

### 🐛 Bug Fixes

- 日付ジャンプサイドバーがアプリケーションヘッダーと重なる問題を修正 (#503)
- App tray の項目整理とアイコンクリック動作を追加 (#505)
- I18n の漏れを修正 (#502)
- フォトギャラリーのグループ間の余白を適切なサイズに調整 (#506)
- Primary color の不一致を修正 (#504)
- 入力要素のスタイル統一と SSH agent forwarding 設定 (#526) (#527)
- _(#476)_ UI コンポーネントの primary color 統一 (#535)
- ランディングページのビルドエラーを修正 (#543)

### 🚜 Refactor

- Replace if statements with ts-pattern in App.tsx (#514)
- Consolidate error helper functions to reduce duplication (#528)
- Apply ts-pattern to startup stage handling (#522)
- Phase 1 - Consolidate duplicate code patterns (#531)
- アイコンサイズの統一と定数化 (#542)
- _(#538)_ Transition duration の統一 (#540)
- TRPC エラーハンドリング、Sentry フィルタリング、利用規約改善 (#501)

## [0.17.0] - 2025-06-22

### 🚀 Features

- 写真クリック時に OS の標準写真ビューアーで開くように変更 (#475)
- 写真コピー機能を画像データコピーからファイルパスコピーに変更 (#481)
- 旧アプリからのデータ移行機能を再実装（Playwright テスト対応版） (#463) (#488)
- 写真ギャラリーに日付ジャンプサイドバーを実装 (#489)
- 写真ギャラリーに日付ジャンプサイドバー機能を実装 (#495)

### 🚜 Refactor

- ログファイルパス取得とフォトインデックス処理を最適化 (#480)

### ⚡ Performance

- プレーヤー名表示の遅延を大幅改善 (#483)
- ログファイル読み込みのパフォーマンスとスケーラビリティを大幅改善 (#486)

## [0.16.0] - 2025-06-18

### 🚀 Features

- 検索候補選択時の検索タイプ明示的指定機能を追加 (#458)
- 旧アプリからのデータ移行機能を実装 (#463)
- ローディングアニメーションを追加 (#466)
- 初回起動時の自動起動設定をデフォルト True に変更 (#467)

### 🐛 Bug Fixes

- PlayerName 検索のパフォーマンス最適化 (#457)
- ワールドリンクの URL 構造を修正 (#460)

## [0.15.0] - 2025-06-16

### 🚀 Features

- Add player name search (#415)
- Add frequently played players to search overlay (#416)
- DB→logStore 逆変換機能とエクスポート機能の実装 (#440) (#441)
- エクスポート先に日時付きサブフォルダを作成 (#442)
- Improve export functionality with default full-period mode and timezone handling (#446)
- バックアップエクスポート、インポート機能の実装 (#449)

### 🐛 Bug Fixes

- Add missing SENTRY_RELEASE environment variable in GitHub Actions (#418)
- Resolve initial startup database table error (#420)
- Show world headers even when no photos exist in sessions (#423) (#426)
- Implement comprehensive timeout prevention for getPlayerListInSameWorld queries (#431)
- Improve timeout error stack traces and debugging for cache operations (#433)
- 検索オーバーレイの UX 改善 (#434)
- Optimize session batch processing with PhotoAsLog integration and timeout improvements (#435)
- Improve cache key strategy for session player lists to prevent data integrity issues (#436)
- Remove session duration limits and optimize query performance (#437)
- AppendLoglinesToFile now properly appends instead of overwriting (#439)
- Resolve session boundary issues in player grouping for search (#452)

### 🚜 Refactor

- Simplify and reorganize CLAUDE.md for better readability (#419)
- Optimize DBQueue and add efficient session query batching (#432)
- Improve error handling with structured error info and user-friendly toast notifications (#448)

### 📚 Documentation

- Update README with current features and improved user guide (#451)

### 🧪 Testing

- ValueObject の型安全性向上とテスト修正 (#450)

### ⚙️ Miscellaneous Tasks

- Fix Sentry release config for sourcemaps (#413)
- Optimize LocationGroupHeader queries to prevent timeout errors (#427) (#428)

## [0.14.0] - 2025-06-10

### 🚀 Features

- Remember window size and position (#376)
- Local 開発で Sentry が dev で送られるように (#384)
- 原因不明エラーのトレースを調査しやすくする (#387)
- グラスモーフィズムスタイルの追加とアニメーションの強化 (#392)
- 写真の右クリックメニューからシェア機能を削除 (#401)

### 🐛 Bug Fixes

- ログ情報のロード設定を修正し、過去のログも含めるように変更 (#373)
- Log 保存時のバリデーション調整、photoAsLog との動作調整 (#383)
- LocationGroupHeader でセッション内全プレイヤーが表示されない問題を修正 (#396)
- LocationGroupHeader で rejoin したプレイヤーの重複表示を防止 + docs 更新 (#397)
- LocationGroupHeader と PhotoGrid の横幅整列問題を修正 (#398)

### 🚜 Refactor

- ログの更新処理をまとめる (#379)
- LocationGroupHeader.tsx を単一責任原則に従って分割 (#380)
- VRChat ログサービスを分割リファクタ (#381)
- AppHeader を統合して UI 一貫性を改善し、ボタンサイズを最適化 (#399)

### ⚙️ Miscellaneous Tasks

- Updates tests to cover the new photo directory functionality (#382)
- Pr-issue-link.yml の branch-prefix を修正 (#391)
- ワールドセッション管理機能をリファクタ (#394)

## [0.13.0] - 2025-06-01

### ⚙️ Miscellaneous Tasks

- Cleans up unused exports, standardizes logging, and refactors database queue usage across the Electron modules (#360)
- Update playwright test (#361)
- ローディング状態管理のためのカスタムフックを追加し、関連コンポーネントを更新 (#364)
- 複数のスクリーンショットをコメントに添付できるようにする (#367)

## [0.12.1] - 2025-06-01

### 🚀 Features

- Sentry setup (#323)
- Embed screenshots in PR comments (#324)
- Sentry イベントの個人情報マスク処理を追加 (#351)

### 🐛 Bug Fixes

- Fix missing Sentry DSN in electron main build (#340)
- ResizeObserver loop errors and missing data-index attributes (#348)

### 📚 Documentation

- Add missing docstrings (#318)

### ⚙️ Miscellaneous Tasks

- Lint スクリプトの更新と@typescript/native-preview の追加 (#309) (#320)
- Fix Sentry IPC preload (#330)
- Fix license generation output paths (#328)
- Add Claude Code GitHub Workflow (#333)
- Claude.yml に allowedTools を追加し、使用可能なツールのリストを更新 (#338)
- Fix workflow tool key and revert licenses (#344)
- Issue-link to match numeric branches (#346)
- Electron-pan-clip から clip-filepaths への移行と依存関係の更新 (#347)
- Lint 時に actionlint を実行 (#349)

## [0.12.0] - 2025-04-29

### 🚀 Features

- Log 処理を全件ではなく新しい分だけ処理することができるようにする WIP (#302)
- 複数写真のコピー機能を実装 (#306)

### 🐛 Bug Fixes

- 同じワールドにいたプレイヤーのリスト取得ロジックを修正 (#289)
- 通常ロードでは旧形式のログファイルは対象としない (#298)
- VRChat の写真パスインデックス作成処理を改善し、旧形式のログファイルを除外 (#299)
- Refresh 時に新しいログ分のデータが更新されない問題を修正 (#301)

### ⚙️ Miscellaneous Tasks

- ログファイルを分割して保存するようにする (#296)
- Log load 処理に時間がかかる原因を探るためのデバッグ行追加 (#297)
- 写真をセッションにグループ化するロジックを改善 (#300)

## [0.11.1] - 2025-03-05

### 🐛 Bug Fixes

- Sequelize モデルにテーブル名を明示的に指定 (#286)

## [0.10.3] - 2025-03-05

### 🚜 Refactor

- ロケーショングループヘッダーの UI を変更 (#278)
- Electron 設定を Vite ベースに移行し、モジュールタイプを更新 (#282)

### 🎨 Styling

- 背景色、スタイルの調整 (#281)

## [0.10.2] - 2025-02-23

### ⚙️ Miscellaneous Tasks

- Bump version to 0.10.2 and update log parsing regex (#276)

## [0.10.1] - 2025-02-04

### 🐛 Bug Fixes

- Sync 処理とグルーピング処理のローディングを別々に処理 (#272)

## [0.10.0] - 2025-02-04

### 🚀 Features

- 新しいロゴを追加 (#263)

### 🚜 Refactor

- テキストサイズ、余白調整、スケルトン表示 (#270)

## [0.9.0] - 2025-02-02

### 🚀 Features

- 最後に開いた写真をマークしてわかりやすくする (#257)

### 🚜 Refactor

- ヘッダー部分の余白,デザイン調整 (#255)
- 表示場所を調整してヘッダー領域の行数を減らす (#256)

## [0.8.0] - 2025-02-01

### 🚀 Features

- シェア画像のスタイルを変更 (#253)

## [0.7.0] - 2025-01-27

### 🚀 Features

- シェア画像のファイル名の形式を photoLog の形式に変更 (#244)
- Auto-update 機能の実装 (#246)

## [0.6.1] - 2025-01-25

### 🐛 Bug Fixes

- PlayerJoinLog にうまく usrId を記録できていなかった問題を修正 (#242)

## [0.6.0] - 2025-01-25

### 🚀 Features

- 個別の写真からシェア用の画像を生成できるように (#214)
- 追加の写真フォルダ読み込み対象を設定できるようにする (#215)
- 個別シェア画像のダウンロードを可能にする(暫定) (#222)
- 見つからなかった写真データはモデルから削除する (#224)
- プレイヤーの退出記録を保存する (#234)
- セットアップ時にエラーが出た場合の導線を設定 (#236)

### 🐛 Bug Fixes

- Path の処理を win/linux 互換にする (#219)

## [0.5.0] - 2025-01-14

### 🚀 Features

- シェア用の World Join プレビューを追加 (#201)
- プレビュー表示でプレイヤー名全量を表示するオプション追加 (#202)
- プレーヤーリストのクリップボードへのコピー機能を追加 (#205)

### 🐛 Bug Fixes

- 写真から取得じたログと通常ログの重複を想定 (#195)

## [0.4.0-alpha.2] - 2025-01-11

### 🚀 Features

- 初期ロードでのブロッキングを最低限にする (#192)

## [0.4.0-alpha.1] - 2025-01-10

### 🚀 Features

- Context-menu で写真の操作を行えるようにする (#176)
- Photo 表示の効率化 (#178)

### 🐛 Bug Fixes

- グルーピング処理を改善 (#179)

## [0.3.0-alpha.1] - 2025-01-05

### 🚀 Features

- Add button to manually apply updates (#131)
- Migrate は window が作成されてからにする (#135)
- データベース同期のエラーハンドリングを強化 (#143)
- 開発者ツールを常時表示に変更し、データベース同期エラーの調査を容易に (#144)
- LocationGroupHeader にプレイヤー情報表示を実装 (#147)
- 設定画面に app ログを開くためのボタンを追加 (#148)
- LocationGroupHeader のクエリ発行を画面内に入るまで遅延させる (#149)
- Sentry 導入のための設定 (#152)
- Photo のグルーピング処理を徐々に行うように変更 (#154)
- 写真を撮っていない時でも Join 記録を表示するように (#164)
- 写真を撮っていない join 記録を表示するかの切り替えフィルタを実装 (#165)
- ワールド Join のグルーピング処理を調整 (#166)
- 利用規約の同意をせずにアプリケーションを利用できないようにする (#167)
- ワールドリンクを外部リンクで開けるように (#170)
- ワールド名での検索機能実装 (#172)

### 🐛 Bug Fixes

- 本番でエラーが出たので devtools 削除

### 📚 Documentation

- Update changelog

### ⚙️ Miscellaneous Tasks

- Sentry の導入 (#151)

### Change

- ウィンドウ表示周りでバグがある可能性があるので処理を簡略化 (#137)
- ウィンドウ表示周りでバグがある可能性があるので処理を簡略化 (#138)

### Fest

- UI を中心に大幅に構成変更 (#132)
- Log.erro 時に sentry 呼び出し, bg 更新処理追加 (#153)

## [0.2.0-alpha.7] - 2024-11-10

### 🚀 Features

- ログの記録方法変更. ログファイルを簡単に開けるようにする (#127)
- アップデート処理の修正 (#128)

## [0.2.0-alpha.6] - 2024-11-10

### 🚀 Features

- アップデート機能の調整 (#125)

## [0.2.0-alpha.5] - 2024-10-21

### 🚀 Features

- 自動アップデートの仮実装 (#119)
- 写真サイズの拡大縮小機能 WIP (#121)

### 🚜 Refactor

- Use UUIDv7 for primarykey (#120)

### 📚 Documentation

- Update CHANGELOG.md (#111)

### ⚙️ Miscellaneous Tasks

- Use `create-pull-request@v7` to update CHANGELOG.md (#107)
- Changelog 更新に必要な権限を追加 (#108)
- Update changelog action (#110)
- AppVersion の取得方法変更 (#112)
- Use `ni` instead of `nci` (#117)

### Build

- `skipLibCheck`, `esModuleInterop` (#116)
- `yarn` の使用に戻す (#118)

### Release

- `v0.2.0-alpha.5` (#122)

## [0.2.0-alpha.4] - 2024-09-21

### ⚙️ Miscellaneous Tasks

- Fix github actions (#105)
- Fix update a changelog action (#106)

## [0.2.0-alpha.3] - 2024-09-21

### ⚙️ Miscellaneous Tasks

- CHANGELOG.md, upload draft artifacts (#98)
- Use bash shell (#99)
- Fix uploader (#100)
- Changelog settings (#101)
- Exe ファイルが gh release できない (#102)

### Release

- V0.2.0-alpha.3 (#103)

## [0.2.0-alpha.2] - 2024-09-21

### 🐛 Bug Fixes

- .github/workflows/upload-build-files.yml
- Upload-build-files.yml
- Upload-build-files.yml

### ⚙️ Miscellaneous Tasks

- Update build processes
- `changelog.md` を生成するように (#90)
- Changelog の ci 設定修正 (#91)
- Release ci の修正 (#92)
- バージョンが上がったら `v*` を push (#93)
- `v*` の tag push (#94)
- 修正 (#95)
- 修正 (#96)
- 修正 (#97)

### Build

- Release ビルドの方法を変更

## [0.2.0-alpha.1] - 2024-09-15

### 🚀 Features

- 月ごとに仕分けしてファイル生成できるように
- デザイン整備, refactor
- AppBar title to VRC Photo Tag
- 生成前に dialog で確認させる
- Join 情報を画面上に出す準備
- Add exif metadata to OGP image creation
- Refactor SideBar and PhotoList components
- Add navigation links and update sidebar layout
- CreateOGPImage add join date to image
- ScrollArea component to PhotoList sidebar
- Add error logging with electron-log
- Update AppBar styling
- Update routes and navigation components
- オンボでファイル作成のプレビューを出せるように
- Add error handling for uncaught exceptions
- 写真をグルーピングして表示するプレビューを実装
- Trpc error が発生した場合にエラーが記録されるようにする
- 作成、プレビューする画像のサイズを可変に
- 写真一覧画面でのエラーハンドリング強化
- 作成画面の UX 改善
- HOME を変更
- エラーハンドリング強化
- Error を使ってエラー追跡できるように
- エラーハンドリングの強化
- App log を直接開くボタンを設置
- Phpto click で写真を開く
- Service に同一 world への join を記録しないオプションを追加
- 重複削除のフラグを store から取得するように
- ワールド名の表示機能
- PhotoList で world 名表示
- Join log と photo をまとめて表示する
- ワールド名をリンク化
- 細かいスタイル修正
- バックグラウンド処理を有効化
- リンクホバーで underline
- Http or https のリンクをクリックしたときにデフォルトブラウザで開く
- Background 作成用の処理を書くための TODO コメント
- リンククリックでデフォルトブラウザを開く
- バックグラウンド設定用のボタンとページを追加
- バックグラウンド設定ページの UI 実装
- バックグラウンド処理切り替え UI の中身実装
- ファイルが既に存在していたら作成しない
- バックグラウンドで join log 作成処理
- ファイル作成ページと JoinList ページを統合
- Use noto sans jp as default font
- Add a sr-only guide
- Change app icon
- バックグラウンド処理が複数は知らないようにしたい
- アプリ名変更
- 状態の持ち方を整備
- ファイル作成後にリロードする
- UI デザイン修正
- 画面内に入った時にロード処理を行う
- JoinList の UI アップデート
- Toast でのエラーメッセージ表示を詳細にする
- PC 起動時の autoStart 設定
- バージョン情報の表記を追加
- 使用ライブラリのライセンス情報を記載
- 設定画面の UI アップデート
- Join 情報がない場合も unknown として表示する
- Join List の並び順を降順に統一
- WorldJoin と playerJoin の抽出
- Log file への書き込み service 実装
- Migration reset の仕組みを作る
- Log の仮保存まで
- Player と world の join 情報ログに絞って取得する
- LoadIndex の controller 作成
- LoadIndex の処理を追加(うまく動いていない)
- JoinInfoLogList の表示 UI 実装
- 選択した写真の撮影 world を返す仮実装
- 写真を撮ったワールドの詳細情報を取得して表示
- Resetdb に確認ボタンを付ける(いらないかも)
- Sequelize で db 処理を記述 local 起動成功
- Db sync が必要かどうかを確認してから実行するように
- Player 情報を出す UI wip
- 初回起動時にのみマイグレーション処理
- デザイン調整
- 起動時に log の書き込みと index 読み込みを行う
- 起動時に未設定の項目があったら設定画面へ誘導する
- ワールド情報表示の mvp 制作 wip
- (wip) sheet で settings を開く
- Update the app design [wip]
- Scroll いい感じ wip
- Fontsize 調整
- 葉にないだけスクロールするように
- 設定画面のスタイル微調整
- 色味 wip
- 選択した photo の情報を url に保持
- 写真一覧の取得と表示、その他 UI 調整
- 同じ join 内で撮影した写真も表示
- 写真が描画範囲に入ったときだけロードする
- Virtual scroll を使う
- 写真リストの UI 改善
- 写真リストの UI 改善
- ダミー写真ファイルの生成ロジック変更
- 写真の描画を改善
- 写真一覧 ui 改善
- 写真領域の縦幅を調整, 写真が存在しないときの hook を仮作成
- Validate not found vrcPhotoPath
- バーチャルスクロールの動きを直す
- バーチャルスクロール微調整
- Virtualscroll の縦幅を可変、日付を入れる
- Join 記録の表示を追加
- ワールド名表示の UI 調整
- グルーピング修正
- Shadcn-ui@latest add context-menu
- 写真のコピー機能実装

### 🐛 Bug Fixes

- Lint
- Type-check errors
- Ci permission errors
- Build ci
- Add permissions
- Release processes
- Release ci
- Release ci
- Release ci
- Release ci
- Release process
- Release ci
- Release ci
- Release
- Whiteout renderer
- Release ci
- Typo
- Release ci
- Ci
- Revert
- Ci
- Ci
- VRChat log and photo directory default
- Handle new month photo dir log
- Buildsettings
- Fix font file path in infoFile/lib.ts
- サムネイル画像の timezone を正す
- Lint command
- Date 変換の修正とさらなる logging
- Timezone
- Logfile が長い場合に Maximum call stack size exceeded. が起こる問題を修正
- レンダリングループ
- Failed tests
- Failed tests
- 同じ写真が出てくる問題を key を変更して解決できるかどうか
- PhotoList は上の方が新しい物が来る
- PhotoList の key を unique にする
- Key 指定の間違いを修正
- 表示のタイムゾーンを修正
- Fix setup script
- Yarn lint:fix
- Use yarn v4
- Playwrite test
- Playwrite test
- Playwrite test
- Playwrite test
- Playwrite test
- Playwrite test
- Playwrite
- Playwrite
- Playwrite
- Fix typo [playerite -> playwright]
- バックグラウンドプロセスの動きを修正
- `Object has been destroyed` の抑止
- 無限レンダリングを抑制
- 初期表示時の状態の持ち方を改善
- バックグラウンドファイル作成時に数が実態より多く出ていた問題
- New Join List の並びを日時の降順
- 何故か描画時に switch が切り替わるが、整合性はとれるように
- 複数バックグラウンドプロセスが立ち上がらないようにしたい
- ウィンドウを開く度に tray が作成されていた問題を修正
- 並び順の修正
- Fix command
- App version を package.json から取得する
- バージョン情報を package.json から取得
- Build ci
- Fix erros
- Errors
- Errors
- Tests
- LoadIndex の処理を修正
- Prisma client を prod で使うための設定
- Build 設定を変えることでエラー解決を試みる
- Window を出す前に migrate を走らせない
- 起動時に migrate を走らせる
- Db path の組み立て方を変更
- Wondows の場合 file url は `file///` で始める
- 環境変数の渡し方を変更
- `node_modules/.bin/prisma` が存在するかを確認して実行
- コマンドの実行結果を UTF-8 エンコードして戻す
- エラーを utf8 で上げ直す
- Sjis の encode
- Encoding
- Debug
- Tsconfig の修正
- Test 修正
- Test 修正
- PackageJsonPath の取得方法変更
- AppVersion の取得方法を変更
- AppVersion の取得方法変更
- PlayerJoin の記録が行えるように修正
- プレイヤー情報を取得できるように
- Dirpath の validation を無効化
- JoinLog に重複があったときにエラーになるバグを修正
- 範囲内の写真だけ出てくるように

### 🚜 Refactor

- Some
- 型アップデート
- Remove unused code and dependencies.
- Use trpc to clear settings
- Use shadcn button
- VRChat photo directory path.
- Biome init and lint
- Lint:fix
- Composables でリファクタ
- SettingStore の呼び出し箇所を限定
- 使用する store を外部から差し込み可能に
- Router path の取得ができなかった場合に例外
- Package 構成変更
- Rename a func
- Refactor joinInfoLogFileRouter
- 不要関数の削除
- 処理をまとめる
- 関数移動
- Rm unused lines
- JoinList のコンポーネントを分割
- 使用されていない export をいくつか削除
- Module structure
- テストが落ちてしまったので応急措置
- RdbClient を singleton 化
- Move dirs
- 未使用ファイルの削除
- DbRest 時の logging 形式を変更
- 不要な prisma 関連を削除
- Use hooks
- Remove an useMemo
- Hooks の整理
- 描画調整
- Hooks の整理

### 📚 Documentation

- Update readme
- Update checkbox
- Update readme
- Update
- Add a note
- Note 更新
- Release にスクリーンショットを含めたい
- やることやりたいこと
- Unused export を怒りたい
- Fix lint error and add onboarding UI
- README の開発手順を update
- Update README
- Update README
- Screenshot
- Screenshot
- Update screenshots
- スクショ更新
- スクショ更新
- Update screenshots
- Update screenshots
- Readme に利用説明を追加
- Fix readme
- Update readme
- Delete readme

### ⚡ Performance

- 削除して問題なさそうな useMemo

### 🎨 Styling

- プレビューの回り込みとスクロール
- Navbar を固定
- 中央寄せ
- `function-declaration` -> `arrow-function`
- 戻る -> もどる
- Lint fix with biome
- Upgrade biome and lint files
- Fix format settings
- Remove unused lines

### 🧪 Testing

- 検証用
- 解読不能なテストを削除
- テストの修正
- Test 修正
- Playwrite の実行、スクショに成功
- Fix
- Fix tests
- Fix tests
- テスト修正

### ⚙️ Miscellaneous Tasks

- Change dir and more
- Add release workflows
- Update hooks
- Update ci
- .gitignore
- Github extension 追加
- Add screen shot ui
- 少し trpc に処理を移行
- Add GitHub Actions workflow for AI PR reviewer
- Use tRPC
- 何故か分からないが desktop-lite でも動くように
- Pre-commit hook to run lint without fixing
- Add VRChat debug photos to .gitignore
- Biome lint
- Biome lint
- Fix formatting issues in code
- Biome lint
- Update yarnm.lock
- Addtest to ci
- Precommit command の変更
- Update eslintrc
- Lint 実行の順番を変更
- CompilerOptions の変更
- デバッグ用にログ追加
- Gen sourcemap
- Debug log
- Error log
- Logging
- Logging trpc error
- Error handling update
- Npx shadcn-ui@latest add tooltip
- Add `@antfu/ni`
- パフォーマンス調査用
- Nodeversion の指定に package.json を使う
- デバッグ用のファイル生成はスクリプトで行う
- デバッグファイル削除用のコマンド
- Use bun
- Use antfu/ni
- Fix https://github.com/vitejs/vite/issues/15714
- Trust simple-git-hooks
- Use antfu/ni
- Use yarn v4
- Add vscode-conventional-commits
- Https://github.blog/2024-02-12-get-started-with-v4-of-github-actions-artifacts/
- Update vscode extensions
- Remove eslint settings
- Pr 作成時にスクショをコメントする
- Update plawwrite test
- Remove configs for eslint
- Pr issue linker
- `nr lint` で type-check も行う
- Update the issue link style
- Upgrade tailwindcss
- Upgrade electron-builder
- Rm `node-html-to-image`
- Ci でライセンスチェック
- V0.4.0
- Vx.x.x の tag が作られた時だけ正式リリース
- Update ci dependencies
- パッケージのバージョン固定, upgrade
- Github actions の ubuntu version を固定
- Logging の種類を info -> debug
- Logging 設定を変更
- Add shadcn drawer
- Production で debug log は流さない
- Update dependencies
- Debug 用 script の修正
- Bump version 0.2.0

### Add

- Log dir の選択と worldid, timestamp の取得、表示
- Error boundary の追加
- ファイルの存在チェック処理を追加

### Build

- ビルド結果に app version を含める
- _(deps)_ Bump ip from 2.0.0 to 2.0.1
- Set product name

### Change

- Refactor and move AppBar
- UI を少し整え
- World 名も取得する
- Refactor router paths and add constants file

### Clean

- Some fix
- Rm unused lines
- 使わなさそうなファイルの削除

### Debug

- Raw log

### Delete

- License

### Feeat

- 写真をグルーピングする処理を書いた(動いていなさそう)

### Fefactor

- 型 update

### Note

- Todo 記述

### Update

- Vrchat photo dir が正しく設定されているかチェック
- Iroiro
- Handle ENOENT

### Wip

- Setup project
- Setup electron
- Ugoitakamo?
- No styled shadcn button
