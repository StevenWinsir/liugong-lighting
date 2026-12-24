import { Container } from "./container";
import { LoadingArea, Skeleton } from "../ui/skeleton";

/** 门户和后台在确认身份之前的占位，不含任何栏目名称或数据。 */
export function ShellSkeleton() {
  return (
    <div className="min-h-dvh bg-surface">
      <div className="h-16 border-b border-border bg-background" />
      <Container className="py-8">
        <PageSkeleton />
      </Container>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <LoadingArea className="grid gap-6">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-48" />
    </LoadingArea>
  );
}
