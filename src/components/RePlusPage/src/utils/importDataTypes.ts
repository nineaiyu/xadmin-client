import type { UploadUserFile } from "element-plus";
import type { FieldValues } from "plus-pro-components";
import type {
  DetailResult,
  ImportHeadersResult,
  ImportTemplateItem,
  ListResult
} from "@/api/types";

/**
 * 导入弹窗（ImportData）的契约类型：导入链路用到的 api 成员、表单态的导入专属字段，
 * 以及列映射面板的数据行。逻辑见 useImportHeaders / useImportTemplates。
 */

/** 导入链路用到的通用 API 契约（由页面 api 实例实现，见 api/base.ts） */
export interface ImportDataApi {
  exportData?: (_params: object) => unknown;
  importHeaders?: (
    _params: object,
    _file: File
  ) => Promise<ImportHeadersResult>;
  importTemplates?: (
    _params?: object
  ) => Promise<ListResult<ImportTemplateItem>>;
  createImportTemplate?: (_data?: object) => Promise<DetailResult>;
}

/** 导入表单态的导入专属字段（与 plus-pro-components 的表单值联合使用） */
export interface ImportFormItemProps {
  /** 模板格式（与导出弹窗的文件类型同源选项，仅用于下载模板） */
  type: string;
  action: string;
  ignore_error: boolean;
  /** 执行方式：导入（含异步）/ 仅校验 */
  mode: "import" | "validate";
  async: boolean;
  upload: UploadUserFile[];
  /** 列映射：原始表头 → 目标字段名（空串 = 忽略该列） */
  mapping: Record<string, string>;
  /** 套用的模板主键；用户手动改动映射后清空，避免模板覆盖手工映射 */
  template_id: string;
  /** 未映射列是否丢弃（后端 ignore_unknown，默认 true＝丢弃） */
  ignore_unknown: boolean;
  api: ImportDataApi;
}

/** 导入表单态 */
export type ImportFormState = Partial<FieldValues & ImportFormItemProps>;

/** 列映射面板的一行：文件表头 / 等名候选 / 当前目标字段 */
export interface ImportMappingRow {
  header: string;
  candidate: string;
  field: string;
}
