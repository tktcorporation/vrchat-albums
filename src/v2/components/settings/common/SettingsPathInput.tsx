import { FolderOpen, Save, Undo2 } from 'lucide-react';
import type { ChangeEvent } from 'react';
import { memo, useId } from 'react';

import { cn } from '../../../../components/lib/utils';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { TEXT_COLOR } from '../../../constants/ui';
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

/**
 * 設定画面用のパス入力コンポーネント
 *
 * SettingsField でラベル・入力・エラーの余白を統一。
 * 写真ディレクトリやログファイルのパス設定に使用。
 */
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
              onClick={onSave}
              disabled={disabled || !value.trim()}
            >
              <Save className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              type="button"
              aria-label={browseLabel ?? `参照-${label}`}
              variant="ghost"
              size="icon"
              onClick={onBrowse}
              disabled={disabled ?? readOnly}
              className={cn(TEXT_COLOR.muted, 'hover:text-foreground')}
            >
              <FolderOpen className="h-4 w-4" />
            </Button>
          )}
        </div>
      </SettingsField>
    );
  },
);

SettingsPathInput.displayName = 'SettingsPathInput';

export { SettingsPathInput };
export type { SettingsPathInputProps };
