/** 浏览器端可以使用的部分：只有输入规则和流转规则，不含任何服务端代码。 */
export {
  assignmentSchema,
  followUpSchema,
  inquiryFormSchema,
  inquirySteps,
  inquiryUpdateSchema,
  isOpen,
  manualFollowUpMethods,
  reasonsFor,
  staffInquirySchema,
  submissionSchema,
  supplementSchema,
  transitionSchema,
  type InquiryFormInput,
  type InquiryStatus,
  type ServiceType,
} from "./rules";
