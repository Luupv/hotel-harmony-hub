import { Badge } from '@/components/ui/badge';
import { Globe } from 'lucide-react';
import { getOtaSource, getOtaColor } from '@/lib/ota';
import { cn } from '@/lib/utils';

interface OtaBadgeProps {
  notes?: string | null;
  className?: string;
  size?: 'sm' | 'md';
}

export function OtaBadge({ notes, className, size = 'sm' }: OtaBadgeProps) {
  const source = getOtaSource(notes);
  if (!source) return null;
  return (
    <Badge
      className={cn(
        'gap-1 border-0 font-medium',
        getOtaColor(source),
        size === 'sm' ? 'text-[10px] px-1.5 py-0 h-5' : 'text-xs px-2 py-0.5',
        className
      )}
    >
      <Globe className={size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      {source}
    </Badge>
  );
}
