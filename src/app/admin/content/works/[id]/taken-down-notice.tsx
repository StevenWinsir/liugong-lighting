import { Alert } from "@/components/ui/alert";

/** 保存后不再符合发布条件，已经自动撤下。 */
export function TakenDownNotice({ reasons }: { reasons: readonly string[] }) {
  if (reasons.length === 0) return null;
  return (
    <Alert tone="warning" title="这个作品已从官网撤下">
      {reasons.join("；")}。
    </Alert>
  );
}
