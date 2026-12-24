"use client";

import { ArrowDown, ArrowUp, ImageOff } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { FormFailure } from "@/components/form/form-failure";
import { optionsOf } from "@/components/form/options";
import { useSave } from "@/components/form/use-save";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { assetPlacements, deliverableTypes, drawingTypes } from "@/config/business";
import { messages } from "@/config/messages";
import { fileHref } from "@/config/routes";
import { workAssetsSchema } from "@/modules/content/client";
import { FileUploader } from "../../../../_components/file-uploader";
import { saveWorkAssetsAction } from "../../actions";

type AssetType = keyof typeof deliverableTypes;
export type AssetDraft = {
  fileId: string;
  name: string;
  thumbnail: string;
  type: AssetType;
  placement?: keyof typeof assetPlacements;
  drawingNumber: string;
  title: string;
  caption: string;
  alt: string;
  source: string;
  license: string;
  aiGenerated: boolean;
  reviewed: boolean;
  /** 图片太小等提醒，不影响保存 */
  warning: string | null;
};
type Brochure = { fileId: string; fileName: string };

const isDrawing = (type: AssetType) => drawingTypes.includes(type);
/** 图纸和照片的处理方式不同，上传后只能在同一类里换。 */
const typesLike = (type: AssetType) =>
  optionsOf(deliverableTypes).filter(
    ({ value }) => isDrawing(value as AssetType) === isDrawing(type),
  );
const NOWHERE = "none";
const placements = [{ value: NOWHERE, label: "只放在成果图集" }, ...optionsOf(assetPlacements)];

/** 要保存的内容，不含只在页面上显示的文件名、缩略图和提醒 */
const contentOf = (asset: AssetDraft) => ({
  fileId: asset.fileId,
  type: asset.type,
  placement: asset.placement,
  drawingNumber: asset.drawingNumber,
  title: asset.title,
  caption: asset.caption,
  alt: asset.alt,
  source: asset.source,
  license: asset.license,
  aiGenerated: asset.aiGenerated,
  reviewed: asset.reviewed,
});

/** 作品的图片和方案册：批量上传，逐张填写说明，调整顺序，最后一起保存。 */
export function AssetsEditor({
  workId,
  version,
  initialAssets,
  initialBrochure,
}: {
  workId: string;
  version: number;
  initialAssets: AssetDraft[];
  initialBrochure: Brochure | null;
}) {
  const [assets, setAssets] = useState(initialAssets);
  const [brochure, setBrochure] = useState(initialBrochure);
  const [batch, setBatch] = useState({ type: "rendering" as AssetType, source: "", license: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const { failure, setFailure, save, buttonProps } = useSave(saveWorkAssetsAction, () =>
    setSaved(true),
  );

  const update = (next: AssetDraft[]) => {
    setAssets(next);
    setSaved(false);
  };
  const change = (index: number, patch: Partial<AssetDraft>) => {
    update(assets.map((asset, i) => (i === index ? { ...asset, ...patch } : asset)));
    setErrors({});
  };
  const move = (index: number, step: -1 | 1) => {
    const next = [...assets];
    const [item] = next.splice(index, 1);
    next.splice(index + step, 0, item!);
    update(next);
  };

  function submit() {
    const input = {
      workId,
      version,
      brochureFileId: brochure?.fileId ?? null,
      assets: assets.map(contentOf),
    };
    const parsed = workAssetsSchema.safeParse(input);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const { path, message } of parsed.error.issues) found[path.slice(1).join(".")] ??= message;
      setErrors(found);
      setFailure({ ok: false, message: messages.checkForm });
      return;
    }
    setErrors({});
    save(input);
  }

  return (
    <div className="grid gap-8">
      {assets.length > 0 ? (
        <ol aria-label="作品素材" className="grid gap-3">
          {assets.map((asset, index) => (
            <AssetCard
              key={asset.fileId}
              asset={asset}
              index={index}
              isLast={index === assets.length - 1}
              errorOf={(name) => errors[`${index}.${name}`]}
              onChange={(patch) => change(index, patch)}
              onMove={(step) => move(index, step)}
              onRemove={() => update(assets.filter((_, i) => i !== index))}
            />
          ))}
        </ol>
      ) : (
        <p>还没有图片。先在下面选好这批图片的类型，再上传。</p>
      )}

      <section aria-labelledby="add-assets-title" className="border-t border-border pt-6">
        <h3 id="add-assets-title" className="text-h3">
          添加图片
        </h3>
        <div className="mt-4 mb-5 grid items-start gap-5 sm:grid-cols-3">
          <Field label="这批图片是" required>
            {(control) => (
              <Select
                {...control}
                value={batch.type}
                onValueChange={(type) => setBatch({ ...batch, type: type as AssetType })}
                options={optionsOf(deliverableTypes)}
              />
            )}
          </Field>
          <Field label="素材来源" hint="填在这里，会带到这批每一张。">
            {(control) => (
              <Input
                {...control}
                value={batch.source}
                onChange={(event) => setBatch({ ...batch, source: event.target.value })}
                placeholder="例如 本工作室制作"
              />
            )}
          </Field>
          <Field label="授权情况">
            {(control) => (
              <Input
                {...control}
                value={batch.license}
                onChange={(event) => setBatch({ ...batch, license: event.target.value })}
                placeholder="例如 自有版权"
              />
            )}
          </Field>
        </div>
        <FileUploader
          key={isDrawing(batch.type) ? "drawing" : "photo"}
          scene={isDrawing(batch.type) ? "workDrawing" : "workAsset"}
          onFinished={(fileIds, items) => {
            const known = new Set(assets.map(({ fileId }) => fileId));
            const added = fileIds.filter((id) => !known.has(id));
            if (added.length === 0) return;
            update([
              ...assets,
              ...added.map((fileId) => ({
                fileId,
                name: items.find((item) => item.fileId === fileId)?.name ?? "新图片",
                thumbnail: fileHref.thumbnail(fileId),
                ...batch,
                drawingNumber: "",
                title: "",
                caption: "",
                alt: "",
                aiGenerated: false,
                reviewed: false,
                warning: null,
              })),
            ]);
          }}
        />
      </section>

      <section aria-labelledby="brochure-title" className="border-t border-border pt-6">
        <h3 id="brochure-title" className="text-h3">
          方案册
        </h3>
        <p className="mt-1 mb-4">一份 PDF，不在官网公开，客服需要时下载后发给客户。</p>
        {brochure ? (
          <p className="mb-4 flex flex-wrap items-center gap-x-4">
            <a
              href={fileHref.download(brochure.fileId)}
              className="inline-flex min-h-11 items-center break-all text-link underline underline-offset-4"
            >
              {brochure.fileName}
            </a>
            <Button
              variant="ghost"
              className="px-3 text-sm text-danger"
              onClick={() => {
                setBrochure(null);
                setSaved(false);
              }}
            >
              移除<span className="sr-only">方案册</span>
            </Button>
          </p>
        ) : null}
        <FileUploader
          scene="workBrochure"
          onFinished={(fileIds, items) => {
            const fileId = fileIds.at(-1);
            if (!fileId) return;
            const fileName = items.find((item) => item.fileId === fileId)?.name ?? "方案册";
            setBrochure({ fileId, fileName });
            setSaved(false);
          }}
        />
      </section>

      <div className="grid gap-4 border-t border-border pt-6">
        <FormFailure failure={failure} />
        {errors[""] ? <p className="text-sm text-danger">{errors[""]}</p> : null}
        {saved ? <Alert tone="success" title="图片已保存" /> : null}
        <Button {...buttonProps} className="justify-self-start" onClick={submit}>
          保存图片
        </Button>
      </div>
    </div>
  );
}

function AssetCard({
  asset,
  index,
  isLast,
  errorOf,
  onChange,
  onMove,
  onRemove,
}: {
  asset: AssetDraft;
  index: number;
  isLast: boolean;
  errorOf: (name: string) => string | undefined;
  onChange: (patch: Partial<AssetDraft>) => void;
  onMove: (step: -1 | 1) => void;
  onRemove: () => void;
}) {
  // 刚上传、还没填说明的先展开
  const [open, setOpen] = useState(!asset.alt);
  const label = [asset.drawingNumber, asset.title].filter(Boolean).join(" ") || asset.name;
  const names = ["drawingNumber", "title", "caption", "alt", "source", "license"] as const;
  const hasError = [...names, "placement", "aiGenerated"].some(errorOf);
  const text = (
    name: (typeof names)[number],
    title: string,
    options: { required?: boolean; hint?: string } = {},
  ) => (
    <Field label={title} error={errorOf(name)} {...options}>
      {(control) => (
        <Input
          {...control}
          value={asset[name]}
          autoComplete="off"
          onChange={(event) => onChange({ [name]: event.target.value })}
        />
      )}
    </Field>
  );
  return (
    <li className="rounded-control border border-border">
      <details
        open={open || hasError}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 p-3">
          <span className="flex h-14 w-21 shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface">
            {asset.thumbnail ? (
              <Image
                src={asset.thumbnail}
                alt=""
                width={84}
                height={56}
                unoptimized
                className="size-full object-cover"
              />
            ) : (
              <ImageOff aria-hidden className="size-6 text-muted" />
            )}
          </span>
          <span className="min-w-0 grow basis-40">
            <span className="block font-medium break-all text-heading">
              {index + 1}. {label}
            </span>
            <span className="block text-sm">
              {deliverableTypes[asset.type]}
              {asset.placement ? ` · ${assetPlacements[asset.placement]}` : ""}
            </span>
            {asset.warning ? (
              <span className="block text-sm text-warning">{asset.warning}</span>
            ) : null}
          </span>
          {hasError ? <Badge tone="danger">需要修改</Badge> : null}
          {asset.reviewed ? <Badge tone="success">已审核</Badge> : <Badge>未审核</Badge>}
        </summary>
        <div className="grid items-start gap-5 border-t border-border p-4 sm:grid-cols-2">
          <Field label="成果类型" required>
            {(control) => (
              <Select
                {...control}
                value={asset.type}
                options={typesLike(asset.type)}
                onValueChange={(type) =>
                  onChange({
                    type: type as AssetType,
                    ...(type !== "rendering" && { placement: undefined }),
                  })
                }
              />
            )}
          </Field>
          {asset.type === "rendering" ? (
            <Field
              label="用在哪里"
              hint="主效果图用在首页、列表和详情页顶部，每个作品必须有一张。"
              error={errorOf("placement")}
              required
            >
              {(control) => (
                <Select
                  {...control}
                  value={asset.placement ?? NOWHERE}
                  options={placements}
                  onValueChange={(value) =>
                    onChange({
                      placement:
                        value === NOWHERE ? undefined : (value as keyof typeof assetPlacements),
                    })
                  }
                />
              )}
            </Field>
          ) : (
            text("drawingNumber", "图号")
          )}
          {text("title", "图名")}
          {text("caption", "说明")}
          {text("alt", "画面描述", {
            required: true,
            hint: "图片打不开或盲人读屏时用，一句话说清画面里有什么。",
          })}
          {text("source", "素材来源", { required: true })}
          {text("license", "授权情况", { required: true })}
          <div>
            <Checkbox
              label="AI 生成的图片"
              checked={asset.aiGenerated}
              onCheckedChange={(checked) => onChange({ aiGenerated: checked === true })}
            />
            {errorOf("aiGenerated") ? (
              <p className="text-sm text-danger">{errorOf("aiGenerated")}</p>
            ) : null}
            <Checkbox
              label="已审核：画面、文字、来源和授权都核对过"
              checked={asset.reviewed}
              onCheckedChange={(checked) => onChange({ reviewed: checked === true })}
            />
          </div>
          <div className="-ml-3 flex flex-wrap sm:col-span-2">
            <Button
              variant="ghost"
              className="px-3 text-sm"
              disabled={index === 0}
              onClick={() => onMove(-1)}
            >
              <ArrowUp aria-hidden className="size-4" />
              前移<span className="sr-only">：{label}</span>
            </Button>
            <Button
              variant="ghost"
              className="px-3 text-sm"
              disabled={isLast}
              onClick={() => onMove(1)}
            >
              <ArrowDown aria-hidden className="size-4" />
              后移<span className="sr-only">：{label}</span>
            </Button>
            <Button variant="ghost" className="px-3 text-sm text-danger" onClick={onRemove}>
              移除<span className="sr-only">：{label}</span>
            </Button>
          </div>
        </div>
      </details>
    </li>
  );
}
