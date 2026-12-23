/** 上传限制与有效期，见 handoff 第 14 章。 */
const MB = 1024 * 1024;
const GB = 1024 * MB;

const previewFormats = ["jpg", "png", "webp", "pdf", "mp4"] as const;

export const uploadScenes = {
  inquiryAttachment: {
    formats: ["jpg", "png", "webp", "heic", "pdf", "dwg", "dxf", "skp", "zip", "rar", "7z"],
    maxBytes: 500 * MB,
    maxCount: 20,
  },
  deliverablePreview: { formats: previewFormats, maxBytes: 1 * GB, maxCount: 50 },
  deliverableFinal: {
    formats: [
      ...previewFormats,
      ...["dwg", "dxf", "skp", "3ds", "max", "rvt", "ifc", "ies", "ldt"],
      ...["xlsx", "docx", "zip", "rar", "7z"],
    ],
    maxBytes: 5 * GB,
    maxCount: 50,
  },
  workAsset: { formats: ["jpg", "png", "webp", "mp4", "pdf"], maxBytes: 200 * MB, maxCount: 60 },
  contractVoucher: { formats: ["pdf", "jpg", "png"], maxBytes: 50 * MB, maxCount: 10 },
} as const satisfies Record<
  string,
  { formats: readonly string[]; maxBytes: number; maxCount: number }
>;

export const uploadPolicy = {
  credentialTtlMinutes: 30,
  multipartThresholdBytes: 20 * MB,
  downloadLinkTtlMinutes: 5,
  imageWidths: [480, 960, 1600, 2400],
  imageJobConcurrency: 2,
  /** 清理规则，见 14.6 */
  unfinishedUploadTtlHours: 24,
  orphanFileTtlDays: 7,
  deletedFileRetentionDays: 30,
  cleanupMaxDeletesPerRun: 200,
} as const;
