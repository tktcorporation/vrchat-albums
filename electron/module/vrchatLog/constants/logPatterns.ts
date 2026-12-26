/** ログ同期が保存する VRChat のログの行を見分ける文字列。足すと、その行も保存するようになる */
export const LOG_PATTERNS = {
  // アプリ起動
  APP_START: 'VRC Analytics Initialized' as const,

  // ワールド参加
  WORLD_JOIN: '[Behaviour] Joining ' as const,

  /** ワールド名抽出用。worldJoinParser が後続行から取得する */
  WORLD_NAME: '[Behaviour] Joining or Creating Room:' as const,

  // プレイヤー参加
  PLAYER_JOIN: '[Behaviour] OnPlayerJoined ' as const,

  // プレイヤー退出
  PLAYER_LEAVE: '[Behaviour] OnPlayerLeft ' as const,

  // アプリ終了
  APP_EXIT: 'VRCApplication: HandleApplicationQuit' as const,
} as const;

/**
 * ログ同期が保存する行に含まれる文字列。ここに無い行は保存されず、VRChat が元のログを消した後は取り戻せない。
 * 片方にだけ足して保存し忘れないよう、`LOG_PATTERNS` のすべてを入れる。
 *
 * 具体的な文字列だけにして、パーサーに不要な行を渡さない。`[Behaviour]` のような広い文字列は足さない。
 */
export const FILTER_PATTERNS = Object.values(LOG_PATTERNS);

/**
 * 未知のログパターン検知用の広域フィルタ
 *
 * `LOG_PATTERNS` より広い範囲を見て、VRChat のログの形が変わったか増えたことに早く気付くためのもの。
 * 同期で保存する行を選ぶのには使わない。使わない行まで貯まり、保存したログが大きくなるため。
 */
export const DETECTION_BROAD_PATTERNS = ['[Behaviour]'] as const;

/**
 * 未知パターン検知で除外する VRChat 内部ログパターン。
 *
 * パーサーが処理対象としない [Behaviour] 行のうち、VRChat が正常に出力する
 * ことが確認されたパターン。これらは「未知」ではなく「処理不要な既知」として扱う。
 *
 * 背景: v0.27.0 で未知パターン検知を導入した際、VRChat が出力する多数の
 * [Behaviour] 行が Sentry に大量送信される問題が発生した（VRCHAT-PHOTO-ELECTRON-5C/5D）。
 *
 * 新しい VRChat ログパターンを Sentry で確認したら、ここに追加すること。
 */
export const KNOWN_NOISE_PATTERNS = [
  '[Behaviour] Sanity check',
  '[Behaviour] Avatar Expression Parameter',
  '[Behaviour] OnPlayerJoinComplete',
  '[Behaviour] RPC',
] as const;
