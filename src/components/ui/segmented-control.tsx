import { Check } from 'lucide-react';

import { Button } from './button';

interface SegmentedControlProps<Value extends string> {
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onValueChange: (value: Value) => void;
}

/** 少数の選択肢から一つ選ぶ。現在の選択を色とチェックの両方で示す。 */
export function SegmentedControl<Value extends string>({
  label,
  options,
  value,
  onValueChange,
}: SegmentedControlProps<Value>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap gap-0.5 rounded-control bg-foreground/5 p-0.5"
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Button
            key={option.value}
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={selected}
            className="flex-1 gap-1 rounded-item px-2.5 text-muted-foreground aria-pressed:bg-surface-raised aria-pressed:hover:bg-surface-raised aria-pressed:text-foreground aria-pressed:shadow-lift forced-colors:aria-pressed:outline"
            onClick={() => onValueChange(option.value)}
          >
            {selected && <Check aria-hidden className="size-3.5 shrink-0" />}
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}
