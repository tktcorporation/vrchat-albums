/** TTY の大きさ。ink 8 の stdout は generic stream 型なので、実行時の列・行だけを読む。 */
export type TerminalSize = { columns: number; rows: number };

function numberProp(stream: object, key: string): number | undefined {
  if (!(key in stream)) return undefined;
  const value = Reflect.get(stream, key);
  return typeof value === 'number' ? value : undefined;
}

export function terminalSize(stream: object | null | undefined, fallback: TerminalSize): TerminalSize {
  if (!stream) return fallback;
  return {
    columns: numberProp(stream, 'columns') ?? fallback.columns,
    rows: numberProp(stream, 'rows') ?? fallback.rows,
  };
}
