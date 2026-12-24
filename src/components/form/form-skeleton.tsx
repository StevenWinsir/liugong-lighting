import { LoadingArea, Skeleton } from "../ui/skeleton";

/** 表单加载中的占位，大小与一个输入项加按钮接近，减少跳动。 */
export function FormSkeleton() {
  return (
    <LoadingArea className="grid gap-4">
      <Skeleton className="h-6 w-20" />
      <Skeleton className="h-11" />
      <Skeleton className="h-11" />
    </LoadingArea>
  );
}
