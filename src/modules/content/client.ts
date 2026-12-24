/** 浏览器端可以使用的部分：只有输入规则，不含任何服务端代码。 */
export { faqSchema, serviceSchema } from "./service-rules";
export { settingSchemas, type SettingGroup } from "./settings-rules";
export {
  workAssetsSchema,
  workAuthorizationsSchema,
  workInfoSchema,
  workPublishSchema,
  workScoreFormSchema,
} from "./work-rules";
