import { crc32, deflateRaw } from "node:zlib";
import { promisify } from "node:util";

/**
 * 写一个只有一张表的 Excel 文件。xlsx 就是几个 XML 文件打成的 zip，这里只写用得到的部分：
 * 文字、数字、金额和表头样式。常见的表格库都有几百 KB 到几 MB，还带着用不到的读取功能（决策记录 0009）。
 */
export type Cell = string | number | null;
export type Column = {
  title: string;
  /** 列宽，单位是字符 */
  width?: number;
  /** 数值按金额显示，两位小数加千分位 */
  money?: boolean;
};

const compress = promisify<Buffer, Buffer>(deflateRaw);

/** Excel 单个单元格的上限 */
const MAX_TEXT = 32_767;

/**
 * 客户填的内容如果以这些符号开头，会被表格软件当成公式执行。前面加一个单引号，只当文字看待。
 * 本文件写的是文字类型，Excel 打开时不会执行；加引号是防止另存为 CSV 后再打开。
 */
export const guardFormula = (text: string): string => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);

const escapeXml = (text: string): string =>
  text
    // XML 不允许的控制字符，留着会让整个文件打不开
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .toWellFormed()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

function columnName(index: number): string {
  let name = "";
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    name = String.fromCharCode(65 + ((rest - 1) % 26)) + name;
  }
  return name;
}

const textCell = (ref: string, text: string, style = 0) =>
  `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${escapeXml(guardFormula(text).slice(0, MAX_TEXT))}</t></is></c>`;

function rowXml(columns: readonly Column[], cells: readonly Cell[], row: number): string {
  const body = cells.map((cell, index) => {
    const ref = `${columnName(index)}${row}`;
    if (cell === null || cell === "") return "";
    if (typeof cell === "string") return textCell(ref, cell);
    return `<c r="${ref}"${columns[index]?.money ? ' s="2"' : ""}><v>${cell}</v></c>`;
  });
  return `<row r="${row}">${body.join("")}</row>`;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";

export async function createXlsx(
  sheetName: string,
  columns: readonly Column[],
  rows: readonly (readonly Cell[])[],
): Promise<Buffer<ArrayBuffer>> {
  const last = `${columnName(columns.length - 1)}${rows.length + 1}`;
  const widths = columns.map(({ width = 14 }, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`);
  const header = columns.map(({ title }, index) => textCell(`${columnName(index)}1`, title, 1)).join("");
  const sheet = [
    `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.join("")}</cols><sheetData><row r="1">${header}</row>`,
  ];
  for (const [index, cells] of rows.entries()) {
    sheet.push(rowXml(columns, cells, index + 2));
    // 几万行要拼一阵子，每两千行让出一次，不耽误其他请求
    if (index % 2_000 === 1_999) await new Promise((resolve) => setImmediate(resolve));
  }
  sheet.push(`</sheetData><autoFilter ref="A1:${last}"/></worksheet>`);
  return zip([
    ["[Content_Types].xml", `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/></Types>`],
    ["_rels/.rels", `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`],
    // 样式 1 是加粗的表头，样式 2 是金额
    ["xl/styles.xml", `${XML}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`],
    ["xl/worksheets/sheet1.xml", sheet.join("")],
  ]);
}

/** 1980-01-01，zip 能表示的最早日期。不写真实时间，同样的内容得到同样的文件。 */
const ZIP_DATE = 0x21;
const UTF8_NAMES = 0x800;
const DEFLATE = 8;

async function zip(files: ReadonlyArray<readonly [name: string, content: string]>): Promise<Buffer<ArrayBuffer>> {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.from(content);
    const packed = await compress(data);
    const nameBytes = Buffer.from(name);
    // 本地文件头和目录共有的 26 字节
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(UTF8_NAMES, 2);
    common.writeUInt16LE(DEFLATE, 4);
    common.writeUInt16LE(ZIP_DATE, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(nameBytes.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, nameBytes, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, tail, nameBytes]));
    parts.push(local);
    offset += local.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, index, end]);
}
