import { cn } from "./cn";

type Source = { src: string; width: number };

/** 一张有多种尺寸的图，宽度由小到大排列。 */
export type ResponsiveImage = {
  width: number;
  height: number;
  /** 写在页面里的低清图，加载完成前先显示它 */
  placeholder: string | null;
  avif: readonly Source[];
  webp: readonly Source[];
};

const srcSet = (sources: readonly Source[]) =>
  sources.map(({ src, width }) => `${src} ${width}w`).join(", ");

/**
 * 官网图片：浏览器按屏幕挑选格式和尺寸，直接从 CDN 读取，不经过网站服务器（handoff 14.3）。
 * 默认延迟加载；首屏的一张传 priority。宽高写在标签上，加载前后页面不跳动。
 */
export function Picture({
  image,
  alt,
  sizes,
  phoneMaxWidth,
  priority = false,
  draggable,
  className,
}: {
  image: ResponsiveImage;
  alt: string;
  /** 图片在各种屏幕上显示多宽，写法同 img 的 sizes */
  sizes: string;
  /** 铺满屏幕的大图在手机上会被裁掉大半，用它限制手机加载的最大宽度 */
  phoneMaxWidth?: number;
  priority?: boolean;
  draggable?: boolean;
  className?: string;
}) {
  const formats = [
    { type: "image/avif", sources: image.avif },
    { type: "image/webp", sources: image.webp },
  ].filter(({ sources }) => sources.length > 0);
  const largest = image.webp.at(-1) ?? image.avif.at(-1);
  return (
    <picture className="contents">
      {phoneMaxWidth
        ? formats.map(({ type, sources }) => {
            const small = sources.filter(({ width }) => width <= phoneMaxWidth);
            return small.length > 0 ? (
              <source
                key={`phone-${type}`}
                media="(max-width: 767px)"
                type={type}
                srcSet={srcSet(small)}
                sizes={sizes}
              />
            ) : null;
          })
        : null}
      {formats.map(({ type, sources }) => (
        <source key={type} type={type} srcSet={srcSet(sources)} sizes={sizes} />
      ))}
      <img
        src={largest?.src}
        alt={alt}
        width={image.width}
        height={image.height}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        draggable={draggable}
        className={cn("bg-cover bg-center", className)}
        style={image.placeholder ? { backgroundImage: `url("${image.placeholder}")` } : undefined}
      />
    </picture>
  );
}
