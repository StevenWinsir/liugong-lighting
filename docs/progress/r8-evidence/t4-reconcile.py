"""看板与人工统计对账（R8-T4）。只读原始表导出的 CSV，用 Python 逐行累加，不使用系统的统计代码。

用法：python3 t4-reconcile.py CSV文件夹 看板数字.json 今天的日期
"""
import csv, json, sys
from collections import defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo

folder, dashboard_file, today = sys.argv[1:]
dashboard = json.load(open(dashboard_file))
read = lambda name: list(csv.DictReader(open(f"{folder}/{name}.csv", newline="")))


def month(text):
    return datetime.fromisoformat(text).astimezone(ZoneInfo("Asia/Shanghai")).strftime("%Y-%m")


expected = defaultdict(lambda: defaultdict(int))
for row in read("inquiries"):
    if row["deleted_at"]:
        continue
    figures = expected[month(row["created_at"])]
    figures["inquiries"] += 1
    figures["valid"] += row["status"] != "invalid"
    figures["won"] += row["status"] == "won"

latest = {}
for row in read("quotes"):
    if row["status"] == "accepted":
        expected[month(row["answered_at"])]["accepted"] += int(row["total"])
    if row["sent_at"]:
        known = latest.get(row["inquiry_id"])
        if not known or int(row["version_number"]) > int(known["version_number"]):
            latest[row["inquiry_id"]] = row
for row in latest.values():
    if row["status"] != "voided":
        expected[month(row["sent_at"])]["quoted"] += int(row["total"])

received_by_plan = defaultdict(int)
for row in read("payment_records"):
    expected[row["received_on"][:7]]["received"] += int(row["amount"])
    received_by_plan[row["plan_id"]] += int(row["amount"])

projects = {row["id"]: row for row in read("projects") if not row["deleted_at"]}
states = defaultdict(int)
for row in projects.values():
    expected[month(row["created_at"])]["newProjects"] += 1
    states[row["status"]] += 1

contracts = {row["id"]: row for row in read("contracts") if row["project_id"] in projects and projects[row["project_id"]]["status"] != "terminated"}
outstanding = overdue = 0
for row in read("payment_plans"):
    if row["contract_id"] in contracts:
        left = int(row["amount"]) - received_by_plan[row["id"]]
        outstanding += left
        overdue += left if row["due_on"] and row["due_on"] < today else 0

names = ["inquiries", "valid", "won", "quoted", "accepted", "newProjects", "received"]
failed = 0
print("| 月份 | 询单数 | 有效 | 已成交 | 发出报价 | 成交金额 | 新项目 | 实收 | 结果 |\n|" + "---|" * (len(names) + 2))
for row in dashboard["months"]:
    mine = [expected[row["month"]][name] for name in names]
    same = mine == [row[name] for name in names]
    failed += not same
    print(f"| {row['month']} | " + " | ".join(map(str, mine)) + f" | {'一致' if same else '不一致 ' + str([row[n] for n in names])} |")
print()
for label, mine, system in [
    ("待启动、进行中、已暂停、已交付", [states[s] for s in ("pending", "in_progress", "paused", "delivered")], [dashboard["projects"][s] for s in ("pending", "inProgress", "paused", "delivered")]),
    ("应收未收、其中逾期（分）", [outstanding, overdue], [dashboard["receivables"]["outstanding"], dashboard["receivables"]["overdue"]]),
]:
    failed += mine != system
    print(f"- {label}：人工 {mine}，看板 {system}，{'一致' if mine == system else '不一致'}")
sys.exit(1 if failed else 0)
