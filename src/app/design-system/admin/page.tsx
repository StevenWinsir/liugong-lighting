import Link from "next/link";
import { Money } from "@/components/business/money";
import { StatusBadge } from "@/components/business/status-badge";
import { AdminShell } from "@/components/layout/admin-shell";
import { Button } from "@/components/ui/button";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { adminNavigation } from "@/config/navigation";
import { routes } from "@/config/routes";
import { previews, toPreview } from "../_components/preview-navigation";

export const metadata = { title: "工作室后台框架预览" };

const rows = [
  { no: "XD20260105001", type: "办公楼", state: "new", fen: 0 },
  { no: "XD20260105002", type: "桥梁", state: "awaiting_info", fen: 0 },
  { no: "XD20260104003", type: "酒店", state: "quoted", fen: 8_600_000 },
] as const;

export default function AdminPreview() {
  return (
    <AdminShell
      navigation={toPreview(adminNavigation, previews.admin)}
      account={
        <Button asChild variant="ghost">
          <Link href={routes.designSystem}>返回展示页</Link>
        </Button>
      }
    >
      <h1 className="text-h1">工作台</h1>
      <p className="mt-2">以下为布局预览数据，不是真实询单。</p>
      <div className="mt-6 rounded-card bg-background">
        <Table label="最近询单">
          <thead>
            <TableRow>
              <TableHead>编号</TableHead>
              <TableHead>建筑类型</TableHead>
              <TableHead>状态</TableHead>
              <TableHead numeric>报价</TableHead>
            </TableRow>
          </thead>
          <tbody>
            {rows.map((row) => (
              <TableRow key={row.no}>
                <TableCell className="text-heading tabular-nums">{row.no}</TableCell>
                <TableCell>{row.type}</TableCell>
                <TableCell>
                  <StatusBadge kind="inquiry" state={row.state} />
                </TableCell>
                <TableCell numeric>{row.fen ? <Money fen={row.fen} /> : "未报价"}</TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>
    </AdminShell>
  );
}
