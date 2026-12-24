import { changeContent } from "./e2e";

/** 辅助服务和网站都启动后执行：网站缓存里还是构建时的空内容，全部刷新一次。 */
export default function setup(): Promise<void> {
  return changeContent("refresh", { all: true });
}
