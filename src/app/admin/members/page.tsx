import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Table, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { listMembers, type Member } from "@/modules/identity";
import { requireStaff } from "../../_data/session";
import { AddMember } from "./add-member";
import { MemberActions } from "./member-actions";

export const metadata: Metadata = { title: "成员" };

export default async function MembersPage() {
  const actor = await requireStaff("member.manage");
  const members = await listMembers(actor);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1">成员</h1>
        <AddMember />
      </div>
      <p className="mt-2">停用后，对方所有设备会立即退出，历史记录保留。</p>
      <div className="mt-6 rounded-card bg-background">
        <Table label="工作室成员">
          <thead>
            <TableRow>
              <TableHead>姓名</TableHead>
              <TableHead>邮箱</TableHead>
              <TableHead>角色</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>两步验证</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </thead>
          <tbody>
            {members.map((member) => (
              <TableRow key={member.id}>
                <TableCell className="text-heading">{member.name}</TableCell>
                <TableCell>{member.email}</TableCell>
                <TableCell>{member.role === "admin" ? "管理员" : "设计师"}</TableCell>
                <TableCell>
                  <MemberStatus member={member} />
                </TableCell>
                <TableCell>{member.twoFactorEnabled ? "已开启" : "未开启"}</TableCell>
                <TableCell>
                  {member.id === actor.userId ? (
                    <span className="flex min-h-11 items-center text-muted">当前账号</span>
                  ) : (
                    <MemberActions
                      id={member.id}
                      name={member.name}
                      disabled={member.disabled}
                      twoFactorEnabled={member.twoFactorEnabled}
                    />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </div>
    </>
  );
}

function MemberStatus({ member }: { member: Member }) {
  if (member.disabled) return <Badge>已停用</Badge>;
  if (!member.passwordSet) return <Badge tone="warning">等待设置密码</Badge>;
  return <Badge tone="success">正常</Badge>;
}
