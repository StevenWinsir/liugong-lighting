import { readFile } from "node:fs/promises";
import {
  Document,
  Font,
  Page,
  Path,
  renderToBuffer,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import type { ReactNode } from "react";
import { brandAssets, site } from "@/config/site";
import { documentFonts, publicFile } from "@/server/assets";
import { formatDecimal } from "./calculate";
import type { ComparableQuote } from "./compare";

/** 报价单上的内容，全部取自发送时锁定的那一版。 */
export type QuoteDocument = Omit<ComparableQuote, "paymentMilestones"> & {
  number: string;
  versionNumber: number;
  title: string;
  recipient: string;
  sentOn: string;
  validUntil: string;
  subtotal: number;
  tax: number;
  paymentMilestones: ReadonlyArray<{ name: string; percent: number; amount: number }>;
  statementText: string;
  contact: { phone: string; address: string };
};

const FONT = "NotoSansSC";
Font.register({
  family: FONT,
  fonts: [{ src: documentFonts.regular }, { src: documentFonts.bold, fontWeight: 700 }],
});

/** 与网站一致的品牌色（handoff 7.2）。打印成黑白时仍能分辨。 */
const ink = "#0e1320";
const body = "#475467";
const line = "#d0d5dd";
const shade = "#f2f4f7";
const accent = "#f5a524";

const styles = StyleSheet.create({
  page: {
    fontFamily: FONT,
    fontSize: 9.5,
    lineHeight: 1.6,
    color: body,
    paddingTop: 36,
    paddingHorizontal: 40,
    // 给页脚留出位置
    paddingBottom: 56,
  },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  heading: { fontSize: 20, lineHeight: 1.3, fontWeight: 700, color: ink, textAlign: "right" },
  rule: { height: 2, backgroundColor: accent, marginTop: 10, marginBottom: 14 },
  facts: { flexDirection: "row", flexWrap: "wrap", rowGap: 3 },
  fact: { width: "50%", flexDirection: "row", paddingRight: 12 },
  factLabel: { width: 56, flexShrink: 0 },
  factValue: { flex: 1, color: ink },
  section: { marginTop: 16 },
  sectionTitle: { fontSize: 11.5, lineHeight: 1.5, fontWeight: 700, color: ink, marginBottom: 5 },
  tableHead: { flexDirection: "row", backgroundColor: shade, color: ink, fontWeight: 700 },
  row: { flexDirection: "row", borderBottomWidth: 0.75, borderBottomColor: line },
  cell: { paddingVertical: 5, paddingHorizontal: 6 },
  name: { color: ink },
  totals: { marginTop: 8, alignSelf: "flex-end", width: 230 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  grandTotal: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: ink,
    fontSize: 12.5,
    lineHeight: 1.4,
    fontWeight: 700,
    color: ink,
  },
  footer: {
    position: "absolute",
    left: 40,
    right: 40,
    // A4 高 842。用 bottom 定位会按分页前的总高度计算，页脚会跑到页面外
    top: 800,
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 0.75,
    borderTopColor: line,
    paddingTop: 6,
    fontSize: 8,
    lineHeight: 1.4,
  },
});

const columns = {
  index: { width: 36, textAlign: "center" },
  name: { flex: 1 },
  quantity: { width: 66, textAlign: "right" },
  price: { width: 84, textAlign: "right" },
  amount: { width: 92, textAlign: "right" },
} as const;

const groups = new Intl.NumberFormat("zh-CN");
/** “¥12,345.60”。规则与页面上的 formatFen 相同；业务模块不能引用组件，另写一份。 */
export function money(fen: number): string {
  const cents = fen % 100;
  return `¥${groups.format((fen - cents) / 100)}.${String(cents).padStart(2, "0")}`;
}

/** Logo 只由路径组成，直接画成矢量，放大和打印都清晰。 */
async function loadLogo(): Promise<ReactNode> {
  const { src, width, height } = brandAssets.horizontal;
  const svg = await readFile(publicFile(src), "utf8");
  const paths = [...svg.matchAll(/<path fill="([^"]+)" d="([^"]+)"/g)];
  return (
    <Svg viewBox={`0 0 ${width} ${height}`} style={{ width: 158, height: (158 * height) / width }}>
      {paths.map(([, fill, d], index) => (
        <Path key={index} fill={fill} d={d!} />
      ))}
    </Svg>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      {/* 标题不单独留在页尾 */}
      <Text style={styles.sectionTitle} minPresenceAhead={40}>
        {title}
      </Text>
      {children}
    </View>
  );
}

/** 长文按段落分开，段落内可以跨页，每页首尾至少两行。 */
function Paragraphs({ text }: { text: string }) {
  return text
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph, index) => (
      <Text key={index} style={{ marginBottom: 3 }} orphans={2} widows={2}>
        {paragraph}
      </Text>
    ));
}

function QuotePdf({ quote, logo }: { quote: QuoteDocument; logo: ReactNode }) {
  const { number, versionNumber, contact } = quote;
  const taxRate = `${formatDecimal(quote.taxRate ?? 0, 2)}%`;
  const facts: [string, string][] = [
    ["编号", number],
    ["版本", `第 ${versionNumber} 版`],
    ["项目名称", quote.title],
    ["客户", quote.recipient],
    ["报价日期", quote.sentOn],
    ["有效期至", quote.validUntil],
  ];
  const provider = [site.name, contact.phone && `电话 ${contact.phone}`, contact.address]
    .filter(Boolean)
    .join("　");
  return (
    <Document
      title={`报价单 ${number} 第 ${versionNumber} 版`}
      author={site.name}
      language="zh-CN"
    >
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          {logo}
          <Text style={styles.heading}>报价单</Text>
        </View>
        <View style={styles.rule} />
        <View style={styles.facts}>
          {facts.map(([label, value]) => (
            <View key={label} style={styles.fact}>
              <Text style={styles.factLabel}>{label}</Text>
              <Text style={styles.factValue}>{value}</Text>
            </View>
          ))}
        </View>

        <View style={styles.section}>
          {/* 表头在每一页重复 */}
          <View style={styles.tableHead} fixed>
            <Text style={[styles.cell, columns.index]}>序号</Text>
            <Text style={[styles.cell, columns.name]}>项目与说明</Text>
            <Text style={[styles.cell, columns.quantity]}>数量</Text>
            <Text style={[styles.cell, columns.price]}>单价</Text>
            <Text style={[styles.cell, columns.amount]}>金额</Text>
          </View>
          {quote.items.map((item, index) => (
            <View key={index} style={styles.row} wrap={item.description.length > 300}>
              <Text style={[styles.cell, columns.index]}>{index + 1}</Text>
              <View style={[styles.cell, columns.name]}>
                <Text style={styles.name}>{item.name}</Text>
                {item.description ? <Paragraphs text={item.description} /> : null}
              </View>
              <Text style={[styles.cell, columns.quantity]}>
                {formatDecimal(item.quantity, 2)} {item.unit}
              </Text>
              <Text style={[styles.cell, columns.price]}>{money(item.unitPrice)}</Text>
              <Text style={[styles.cell, columns.amount, styles.name]}>{money(item.amount)}</Text>
            </View>
          ))}
        </View>
        <View style={styles.totals} wrap={false}>
          <TotalRow label="小计" value={money(quote.subtotal)} />
          {quote.discount > 0 ? <TotalRow label="优惠" value={`-${money(quote.discount)}`} /> : null}
          <TotalRow label={`税额（税率 ${taxRate}）`} value={money(quote.tax)} />
          <View style={[styles.totalRow, styles.grandTotal]}>
            <Text>总额</Text>
            <Text>{money(quote.total)}</Text>
          </View>
        </View>

        <Section title="付款节点">
          {quote.paymentMilestones.map(({ name, percent, amount }, index) => (
            <View key={index} style={styles.row} wrap={false}>
              <Text style={[styles.cell, columns.index]}>{index + 1}</Text>
              <Text style={[styles.cell, columns.name, styles.name]}>{name}</Text>
              <Text style={[styles.cell, columns.quantity]}>{percent}%</Text>
              <Text style={[styles.cell, columns.amount, styles.name]}>{money(amount)}</Text>
            </View>
          ))}
        </Section>
        <Section title="时间安排">
          <Paragraphs text={quote.schedule} />
        </Section>
        <Section title="修改次数">
          <Text>每项成果包含 {quote.includedRevisions} 次修改，超出部分另行报价。</Text>
        </Section>
        {quote.notes ? (
          <Section title="说明">
            <Paragraphs text={quote.notes} />
          </Section>
        ) : null}
        <Section title="附注：作品说明">
          <Paragraphs text={quote.statementText} />
        </Section>

        <View style={styles.footer} fixed>
          <Text style={{ flex: 1, paddingRight: 12 }}>{provider}</Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `${number} 第 ${versionNumber} 版　第 ${pageNumber} 页，共 ${totalPages} 页`
            }
          />
        </View>
      </Page>
    </Document>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.totalRow}>
      <Text>{label}</Text>
      <Text style={styles.name}>{value}</Text>
    </View>
  );
}

export const renderQuotePdf = async (quote: QuoteDocument): Promise<Buffer> =>
  renderToBuffer(<QuotePdf quote={quote} logo={await loadLogo()} />);
