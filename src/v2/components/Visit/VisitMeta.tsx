import { Globe, Lock, User, Users } from 'lucide-react';
import { match } from 'ts-pattern';

import { cn } from '@/components/lib/utils';

import {
  getInstanceAccess,
  getInstanceType,
  getInstanceTypeLabel,
} from '../../utils/instanceTypeUtils';

interface VisitMetaProps {
  worldInstanceId: string | null;
  playerCount: number | null;
  className?: string;
}

/** インスタンスの種別を小さな印で、いた人数を数字で示す。 */
export const VisitMeta = ({
  worldInstanceId,
  playerCount,
  className,
}: VisitMetaProps) => {
  const type = getInstanceType(worldInstanceId);
  if (type === null && !playerCount) {
    return null;
  }
  const Icon = type
    ? match(getInstanceAccess(type))
        .with('open', () => Globe)
        .with('group', () => Users)
        .with('friends', () => User)
        .with('invite', () => Lock)
        .exhaustive()
    : null;
  return (
    <span
      className={cn('flex items-center gap-1 text-xs tabular-nums', className)}
    >
      {Icon && type && (
        <Icon
          role="img"
          aria-label={getInstanceTypeLabel(type)}
          className="size-3 shrink-0"
        />
      )}
      {playerCount ? <span>{playerCount}</span> : null}
    </span>
  );
};
