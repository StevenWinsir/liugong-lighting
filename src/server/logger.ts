import pino, { type Bindings, type DestinationStream, type Logger } from "pino";
import { getLogLevel } from "@/config/env";
import { redact, redactText } from "./redact";

export type { Logger };

/** 所有日志都经过这里，脱敏对正文、字段和错误堆栈统一生效。 */
export function createLogger(destination?: DestinationStream): Logger {
  const logger = pino(
    {
      level: getLogLevel(),
      base: undefined,
      timestamp: pino.stdTimeFunctions.isoTime,
      messageKey: "message",
      formatters: {
        level: (label) => ({ level: label }),
        log: (fields) => redact(fields) as Record<string, unknown>,
      },
      // 错误对象由 formatters.log 处理，关闭 pino 自带的转换以免绕过脱敏
      serializers: { err: (error: unknown) => redact(error) },
      hooks: {
        logMethod(args, method) {
          const masked = args.map((arg) => (typeof arg === "string" ? redactText(arg) : arg));
          method.apply(this, masked as typeof args);
        },
      },
    },
    destination ?? pino.destination({ sync: true }),
  );
  // pino 不会对 child 的绑定字段调用 formatters，需要在这里补上；下级 logger 通过原型继承
  const { child } = logger;
  logger.child = function (this: Logger, bindings: Bindings, ...rest: never[]) {
    return child.call(this, redact(bindings) as Bindings, ...rest);
  } as Logger["child"];
  return logger;
}

let instance: Logger | undefined;

/** 惰性创建：模块加载时不读取环境变量。 */
export function getLogger(): Logger {
  instance ??= createLogger();
  return instance;
}
