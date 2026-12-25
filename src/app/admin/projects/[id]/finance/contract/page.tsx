import type { Metadata } from "next";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { formatDecimal } from "@/config/decimal";
import { adminProjectFinanceHref, adminProjectHref, routes } from "@/config/routes";
import { getProjectFinance } from "@/modules/finance";
import { orNotFound, pageId } from "../../../../../_data/not-found";
import { requireStaff } from "../../../../../_data/session";
import { ContractEditor } from "./contract-editor";

export const metadata: Metadata = { title: "登记合同" };

export default async function ContractPage({ params }: PageProps<"/admin/projects/[id]/finance/contract">) {
  const actor = await requireStaff("finance.manage");
  const id = await pageId(params);
  const { project, contract, draft, plans } = await orNotFound(getProjectFinance(actor, id));
  const yuan = (fen: number) => formatDecimal(fen, 2);
  return (
    <>
      <Breadcrumb
        items={[
          { label: "项目", href: routes.adminProjects },
          { label: project.number, href: adminProjectHref(id) },
          { label: "合同与收款", href: adminProjectFinanceHref(id) },
          { label: contract ? "修改合同" : "登记合同" },
        ]}
      />
      <h1 className="mt-2 text-h1">{contract ? "修改合同" : "登记合同"}</h1>
      <p className="mt-1">
        {project.name} · {project.recipient}
        {contract ? "" : "。金额和节点已按客户接受的报价带入，与合同不同时请修改。"}
      </p>
      <div className="mt-6">
        <ContractEditor
          key={contract?.version ?? 0}
          projectId={id}
          version={contract?.version ?? 0}
          initial={
            contract
              ? {
                  number: contract.number,
                  amount: yuan(contract.amount),
                  signedOn: contract.signedOn ?? "",
                  plans: plans.map((plan) => ({
                    id: plan.id,
                    name: plan.name,
                    amount: yuan(plan.amount),
                    condition: plan.condition,
                    dueOn: plan.dueOn ?? "",
                  })),
                }
              : {
                  number: "",
                  amount: yuan(draft.amount),
                  signedOn: "",
                  plans: draft.plans.map(({ name, amount }) => ({
                    id: "",
                    name,
                    amount: yuan(amount),
                    condition: "",
                    dueOn: "",
                  })),
                }
          }
        />
      </div>
    </>
  );
}
