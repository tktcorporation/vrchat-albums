import { Check, FolderOpen, Undo2 } from 'lucide-react';
import type { ChangeEvent } from 'react';
import { memo, useId } from 'react';

import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { SettingsField } from './SettingsField';

interface SettingsPathInputProps {
  /** ラベル */
  label: string;
  /** 入力値 */
  value: string;
  /** 入力値変更ハンドラ */
  onChange: (value: string) => void;
  /** 参照ボタンクリック時のハンドラ */
  onBrowse: () => void;
  onRevert: () => void;
  revertLabel: string;
  onSave?: () => void;
  /** 手動変更されたかどうか（保存ボタン表示の制御） */
  isManuallyChanged?: boolean;
  /** エラーメッセージ */
  error?: string | null;
  /** プレースホルダー */
  placeholder?: string;
  /** 参照ボタンのaria-label */
  browseLabel?: string;
  /** 保存ボタンのaria-label */
  saveLabel?: string;
  /** 読み取り専用 */
  readOnly?: boolean;
  /** 無効状態 */
  disabled?: boolean;
  /** 追加のクラス名 */
  className?: string;
}

/** フォルダの場所の入力欄。書き換えると、選ぶボタンが保存と取り消しに変わる。 */
const SettingsPathInput = memo<SettingsPathInputProps>(
  ({
    label,
    value,
    onChange,
    onBrowse,
    onSave,
    onRevert,
    revertLabel,
    isManuallyChanged = false,
    error,
    placeholder,
    browseLabel,
    saveLabel,
    readOnly,
    disabled,
    className,
  }) => {
    const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
      onChange(event.target.value);
    };

    const inputId = useId();

    return (
      <SettingsField
        label={label}
        htmlFor={inputId}
        error={error}
        className={className}
      >
        <div className="flex gap-2">
          <Input
            id={inputId}
            type="text"
            aria-label={`input-${label}`}
            aria-invalid={!!error}
            aria-describedby={error ? inputId + '-error' : undefined}
            value={value}
            onChange={handleInputChange}
            placeholder={placeholder}
            readOnly={readOnly}
            disabled={disabled}
            className="flex-1"
          />
          {isManuallyChanged && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={revertLabel}
              title={revertLabel}
              onClick={onRevert}
              disabled={disabled}
            >
              <Undo2 className="size-4" />
            </Button>
          )}
          {isManuallyChanged && onSave ? (
            <Button
              type="button"
              aria-label={saveLabel ?? `保存-${label}`}
              variant="default"
              size="icon"
              className="rounded-control"
              title={saveLabel ?? `保存-${label}`}
              onClick={onSave}
              disabled={disabled || !value.trim()}
            >
              <Check className="size-4" />
            </Button>
          ) : (
            <Button
              type="button"
              aria-label={browseLabel ?? `参照-${label}`}
              variant="secondary"
              size="icon"
              className="rounded-control"
              title={browseLabel ?? `参照-${label}`}
              onClick={onBrowse}
              disabled={disabled ?? readOnly}
            >
              <FolderOpen className="size-4" />
            </Button>
          )}
        </div>
      </SettingsField>
    );
  },
);

SettingsPathInput.displayName = 'SettingsPathInput';

export { SettingsPathInput };
