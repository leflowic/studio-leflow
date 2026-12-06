import { Skeleton } from "@/components/ui/skeleton";

interface StatTileProps {
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
  label: string;
  value: string | number;
  sub?: string;
  loading?: boolean;
  "data-testid"?: string;
}

export function StatTile({ icon: Icon, iconBg, iconColor, label, value, sub, loading, ...rest }: StatTileProps) {
  return (
    <div className="relative rounded-xl border border-border/70 bg-card p-5" {...rest}>
      <div className="relative">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-4 ${iconBg}`}>
          <Icon className={`w-4 h-4 ${iconColor}`} />
        </div>
        {loading ? (
          <>
            <Skeleton className="h-8 w-12 mb-1" />
            <Skeleton className="h-3 w-24" />
          </>
        ) : (
          <>
            <div className="font-mono text-[1.75rem] font-medium leading-none tracking-tight tabular-nums">{value}</div>
            {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
          </>
        )}
        <p className="text-sm text-muted-foreground mt-2">{label}</p>
      </div>
    </div>
  );
}
