import { Star } from 'lucide-react';

export function PlayerMark({ label }: { label?: string }) {
  return (
    <Star
      size={11}
      fill="currentColor"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
