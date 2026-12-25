/** 上传限制与有效期，见 handoff 第 14 章。 */
const MB = 1024 * 1024;
const GB = 1024 * MB;

const previewFormats = ["jpg", "png", "webp", "pdf", "mp4"] as const;

/** 键写入数据库，发布后不可改名。 */
export const uploadScenes = {
  inquiryAttachment: {
    label: "询单附件",
    formats: ["jpg", "png", "webp", "heic", "pdf", "dwg", "dxf", "skp", "zip", "rar", "7z"],
    maxBytes: 500 * MB,
    maxCount: 20,
  },
  deliverablePreview: {
    label: "成果预览版",
    formats: previewFormats,
    maxBytes: 1 * GB,
    maxCount: 50,
  },
  deliverableFinal: {
    label: "成果正式版",
    formats: [
      ...previewFormats,
      ...["dwg", "dxf", "skp", "3ds", "max", "rvt", "ifc", "ies", "ldt"],
      ...["xlsx", "docx", "zip", "rar", "7z"],
    ],
    maxBytes: 5 * GB,
    maxCount: 50,
  },
  workAsset: {
    label: "作品素材",
    formats: ["jpg", "png", "webp", "mp4", "pdf"],
    maxBytes: 200 * MB,
    maxCount: 60,
  },
  workDrawing: {
    label: "作品图纸",
    formats: ["jpg", "png", "webp"],
    maxBytes: 200 * MB,
    maxCount: 60,
  },
  workBrochure: {
    label: "方案册",
    formats: ["pdf"],
    maxBytes: 200 * MB,
    maxCount: 1,
  },
  contractVoucher: {
    label: "合同与凭证",
    formats: ["pdf", "jpg", "png"],
    maxBytes: 50 * MB,
    maxCount: 10,
  },
  /** 由系统生成，不能上传 */
  quotePdf: {
    label: "报价单",
    formats: ["pdf"],
    maxBytes: 50 * MB,
    maxCount: 1,
  },
} as const satisfies Record<
  string,
  { label: string; formats: readonly string[]; maxBytes: number; maxCount: number }
>;

export type UploadScene = keyof typeof uploadScenes;
export type FileFormat = (typeof uploadScenes)[UploadScene]["formats"][number];

export const uploadPolicy = {
  credentialTtlMinutes: 30,
  multipartThresholdBytes: 20 * MB,
  /** 分块大小。COS 最多 10000 块，单文件上限 5 GB 时远够用 */
  chunkBytes: 5 * MB,
  /** 同时上传的文件数和每个文件的并发分块数 */
  parallelFiles: 2,
  parallelChunks: 3,
  /** 断网后自动重试的最长时间，超过后改为手动重试，已传部分仍保留 */
  autoResumeMinutes: 30,
  downloadLinkTtlMinutes: 5,
  imageWidths: [480, 960, 1600, 2400],
  /** 作品图纸的宽度。最大一档相当于 A1 图幅 145 dpi，手机上放大后能看清标注 */
  drawingWidths: [960, 1920, 4800],
  /** 一次只处理一张：服务器只有 2 GB 内存，两张大图同时处理会耗尽（决定 0010） */
  imageJobConcurrency: 1,
  /** 超过这个像素数的图片不解码，防止耗尽内存 */
  imageMaxPixels: 80_000_000,
  /** WebP 不能分段解码，加水印时占的内存约是同样大小 JPG、PNG 的四倍，所以单独限制 */
  webpMaxPixels: 40_000_000,
  /** 官网素材之外的图片只生成一张缩略图，供列表预览 */
  thumbnailWidth: 480,
  /** 审核稿图片在页面上查看时的宽度；下载的审核稿保持原尺寸 */
  reviewImageWidth: 1920,
  /** 加水印要把整份 PDF 读进内存，超过这个大小的预览版 PDF 不接收 */
  reviewPdfMaxBytes: 200 * MB,
  /** 清理规则，见 14.6 */
  unfinishedUploadTtlHours: 24,
  orphanFileTtlDays: 7,
  deletedFileRetentionDays: 30,
  cleanupMaxDeletesPerRun: 200,
} as const;
