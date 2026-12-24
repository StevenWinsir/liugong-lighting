import { site } from "@/config/site";

const format = new Intl.DateTimeFormat("zh-CN", {
  timeZone: site.timeZone,
  dateStyle: "medium",
  timeStyle: "short",
});

/** 日期时间，一律按业务时区显示，与访问者电脑的时区无关。 */
export function DateTime({ value }: { value: Date }) {
  return (
    <time dateTime={value.toISOString()} className="tabular-nums">
      {format.format(value)}
    </time>
  );
}
