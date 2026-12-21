import { h, ref } from "vue";
import type { useI18n } from "vue-i18n";
import { addDialog } from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import { useDialogForm } from "@/hooks/useDialogForm";
import { knowledgeApi } from "@/extensions/ai/api/ai/knowledge";
import { message } from "@/utils/message";
import KnowledgeUploadDialog from "../components/KnowledgeUploadDialog.vue";
import type { UploadPayload } from "./knowledgePayload";
import { uploadBatch } from "./knowledgeBatch";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 上传表单暴露面（显式结构化：SFC defineExpose 的 InstanceType 推导不稳定） */
type UploadDialogHost = {
  getPayload: () => UploadPayload | null;
  getBatchPayloads?: () => UploadPayload[];
  isBinaryPicked?: boolean;
  setSubmitting?: (value: boolean) => void;
};

/**
 * 知识库上传弹窗（自 useKnowledgeDialogs 抽出）：单文档（文本 / 二进制）与
 * 多文件批量队列共用同一弹窗，批量逐文档提交后统一刷新。
 */
export function useKnowledgeUpload({
  t,
  refresh,
  afterUpload
}: {
  t: TFunction;
  refresh: () => void;
  /** 上传成功后的回调（启动摄取状态轮询） */
  afterUpload?: () => void;
}) {
  const uploadFormRef = ref<UploadDialogHost>();

  /** 批量队列载荷（组件实例可选暴露；单文件模式返回空数组） */
  const readBatchPayloads = (): UploadPayload[] =>
    uploadFormRef.value?.getBatchPayloads?.() ?? [];

  const openUpload = () => {
    uploadFormRef.value = undefined;
    // 显式指定载荷泛型：ref 包装的实例类型无法从 getPayload 返回类型反推（TS 退化 unknown）
    const { beforeSure } = useDialogForm<UploadPayload>({
      formRef: uploadFormRef,
      submit: async payload => {
        // 二进制解析在服务端进行：提交期间显示「解析中」而不只转按钮
        uploadFormRef.value?.setSubmitting?.(true);
        try {
          return await knowledgeApi.upload(payload.name, payload);
        } finally {
          uploadFormRef.value?.setSubmitting?.(false);
        }
      },
      // 成功文案优先用服务端 detail（上传完成提示含文档信息）
      onSuccess: res => {
        message(String(res.detail ?? t("aiKnowledge.uploadDone")), {
          type: "success"
        });
        // 先关弹窗再刷新列表（useDialogForm 内 done 先于回调）
        refresh();
        afterUpload?.();
      },
      onFail: res =>
        message(t("results.failedWithDetail", { detail: String(res.detail) }), {
          type: "error"
        })
    });
    addDialog({
      title: t("aiKnowledge.uploadTitle"),
      width: dialogSize("md"),
      draggable: true,
      destroyOnClose: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      contentRenderer: () => h(KnowledgeUploadDialog, { ref: uploadFormRef }),
      beforeSure: async (
        done: () => void,
        ctx: { closeLoading: () => void }
      ) => {
        const batch = readBatchPayloads();
        if (!batch.length) return beforeSure(done, ctx);
        uploadFormRef.value?.setSubmitting?.(true);
        try {
          const { ok, total } = await uploadBatch(batch);
          message(t("aiKnowledge.batchDone", { ok, total }), {
            type: ok === total ? "success" : "warning"
          });
        } finally {
          uploadFormRef.value?.setSubmitting?.(false);
          ctx.closeLoading();
        }
        done();
        refresh();
        afterUpload?.();
      }
    });
  };

  return { openUpload };
}
