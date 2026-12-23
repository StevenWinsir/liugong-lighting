import { Fragment } from "react";

const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });

/**
 * 标题用：只允许在词与词之间换行，避免“设计”被拆成“设 / 计”。
 * 只在服务端组件中使用，分词结果随页面输出，不进入浏览器脚本。
 */
export function Phrase({ children }: { children: string }) {
  return (
    <span className="phrase">
      {[...segmenter.segment(children)].map(({ segment, index }) => (
        <Fragment key={index}>
          {index > 0 ? <wbr /> : null}
          {segment}
        </Fragment>
      ))}
    </span>
  );
}
