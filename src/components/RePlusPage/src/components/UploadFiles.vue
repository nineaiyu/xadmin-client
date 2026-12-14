<script lang="ts" setup>
import OverlayDialog from "@/components/overlay/OverlayDialog.vue";
import { isSuccess } from "@/api/types";
import { computed, onMounted, ref, watch } from "vue";
import { Delete, Plus, ZoomIn } from "@element-plus/icons-vue";
import type {
  UploadFile,
  UploadProgressEvent,
  UploadProps,
  UploadRawFile,
  UploadRequestOptions,
  UploadUserFile as ElEUploadUserFile
} from "element-plus";
import type { AxiosProgressEvent } from "axios";
import defaultFile from "../assets/defaultFile.png";
import { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import { systemUploadFileApi } from "@/api/file/file";
import { DEFAULT_FILE_UPLOAD_SIZE } from "@/utils/upload/limits";
import { message } from "@/utils/message";
import { formatBytes } from "@pureadmin/utils";

defineOptions({ name: "UploadFiles" });
/** 模型文件条目：与上传接口返回字段及 change 事件回传的 { pk } 对象对齐 */
interface FileItem {
  pk?: number | string;
  filename?: string;
  label?: string;
  filesize?: number;
  filepath?: string;
}
/** 上传接口响应（systemUploadFileApi.upload 的 UploadFileResult 未导出，按需收窄） */
interface UploadResponse {
  code: number;
  data?: Array<{ pk: number | string }>;
  detail?: string;
}
const value = defineModel<unknown>();
const props = defineProps({
  disabled: Boolean,
  multiple: Boolean,
  isImageFile: Boolean
});
const emit = defineEmits<{
  change: [pks: FileItem[] | FileItem | null];
}>();

interface UploadUserFile extends ElEUploadUserFile {
  pk?: number | string;
}

const fileList = ref<UploadUserFile[]>([]);
const colors = [
  { color: "var(--el-color-danger)", percentage: 20 },
  { color: "var(--el-color-warning)", percentage: 40 },
  { color: "var(--el-color-success)", percentage: 60 },
  { color: "var(--el-color-primary)", percentage: 80 },
  { color: "var(--el-color-primary)", percentage: 100 }
];
if (value.value) {
  if (props.multiple) {
    fileList.value = (value.value as FileItem[]).map(item => {
      return {
        name: item.filename ?? item.label ?? "",
        size: item.filesize,
        pk: item.pk,
        url: props.isImageFile ? item.filepath : defaultFile
      } as UploadUserFile;
    });
  } else {
    const file = value.value as FileItem;
    fileList.value = [
      {
        name: file.filename ?? file.label ?? "",
        size: file.filesize,
        pk: file.pk,
        url: props.isImageFile ? file.filepath : defaultFile
      }
    ];
  }
}
const fileAccept = () => {
  if (props.isImageFile) {
    return "image/*";
  }
  return "";
};

const dialogFile = ref();
const dialogVisible = ref(false);

const handleRemove = (file: UploadFile) => {
  fileList.value.splice(fileList.value.indexOf(file), 1);
};

const handlePictureCardPreview: UploadProps["onPreview"] = uploadFile => {
  dialogFile.value = uploadFile;
  dialogVisible.value = true;
};
const handleChange: UploadProps["onChange"] = uploadFile => {
  if (!props.isImageFile) {
    uploadFile.url = defaultFile;
  }
};

const { t } = useI18n();
const uploadConfig = ref({ file_upload_size: DEFAULT_FILE_UPLOAD_SIZE });

onMounted(() => {
  if (hasAuth("config:SystemUploadFile")) {
    systemUploadFileApi.config().then(res => {
      if (isSuccess(res)) {
        // 文件上传配置详情数据，消费侧仅依赖 file_upload_size
        uploadConfig.value = res.data as { file_upload_size: number };
      }
    });
  }
});

const uploadRequest = (option: UploadRequestOptions) => {
  const data = new FormData();
  data.append("file", option.file);
  return systemUploadFileApi.upload(data, {
    onUploadProgress: (event: AxiosProgressEvent) => {
      // axios 进度事件与 element-plus UploadProgressEvent 运行时同形，percent 由本处回填
      const progressEvt = event as AxiosProgressEvent & UploadProgressEvent;
      progressEvt.percent =
        (event.total ?? 0) > 0 ? (event.loaded / (event.total ?? 1)) * 100 : 0;
      option.onProgress(progressEvt);
    }
  });
};

watch(
  () => fileList,
  () => {
    const pks = fileList.value
      .filter(item => item.pk != null)
      .map(item => ({ pk: item.pk }));
    if (props.multiple) {
      emit("change", pks);
    } else {
      emit("change", pks.length == 1 ? pks[0] : null);
    }
  },
  {
    deep: true
  }
);

const uploadSuccess = (
  response: UploadResponse,
  uploadFile: UploadUserFile
) => {
  if (isSuccess(response) && response?.data?.length === 1) {
    const data = response.data[0];
    uploadFile.pk = data.pk;
    message(`${uploadFile.name} ${t("results.success")}`, { type: "success" });
  } else {
    uploadFile.status = "fail";
    message(
      `${uploadFile.name} ${t("results.failedWithDetail", { detail: response.detail })}`,
      {
        type: "error"
      }
    );
  }
};
const beforeUpload = (rawFile: UploadRawFile) => {
  if (rawFile.size > uploadConfig.value.file_upload_size) {
    message(
      `${rawFile.name} ${t("systemUploadFile.uploadTip")} ${formatBytes(uploadConfig.value.file_upload_size)}!`,
      { type: "warning" }
    );
    return false;
  }
  return true;
};

const disableShowAdd = computed(() => {
  return props.multiple != true && fileList.value.length > 0;
});
</script>

<template>
  <div>
    <el-upload
      v-model:file-list="fileList"
      :accept="fileAccept()"
      :before-upload="beforeUpload"
      :class="{ hideUploadBtn: disableShowAdd }"
      :disabled="disabled"
      :http-request="uploadRequest"
      :limit="multiple ? 99 : 1"
      :multiple="multiple"
      :on-change="handleChange"
      :on-preview="handlePictureCardPreview"
      :on-success="uploadSuccess"
      :show-file-list="true"
      action="#"
      list-type="picture-card"
    >
      <el-icon>
        <Plus />
      </el-icon>
      <template #tip>
        <div class="el-upload__tip">
          {{ t("systemUploadFile.uploadTip") }}
          {{ formatBytes(uploadConfig.file_upload_size) }}
        </div>
      </template>
      <template #file="{ file }">
        <div class="w-full flex-c flex-col">
          <div class="size-[50%]">
            <div v-if="file.status === 'uploading'">
              <el-progress
                :color="colors"
                :percentage="file.percentage"
                type="dashboard"
              />
            </div>
            <img v-else :src="file.url" alt="" />
          </div>
          <span v-if="file?.size">{{ formatBytes(file.size) }}</span>
          <span v-if="file?.name" class="truncate">{{ file.name }}</span>
          <span class="el-upload-list__item-actions">
            <span
              class="el-upload-list__item-preview"
              @click="handlePictureCardPreview(file)"
            >
              <el-icon><ZoomIn /></el-icon>
            </span>
            <span
              v-if="!disabled"
              class="el-upload-list__item-delete"
              @click="handleRemove(file)"
            >
              <el-icon><Delete /></el-icon>
            </span>
          </span>
        </div>
      </template>
    </el-upload>

    <OverlayDialog v-model="dialogVisible">
      <div class="flex-c flex-col">
        <img :src="dialogFile.url" alt="Preview Image" class="max-w-full" />
        <div v-if="dialogFile?.size">{{ formatBytes(dialogFile.size) }}</div>
        <div v-if="dialogFile?.name" class="truncate">
          {{ dialogFile.name }}
        </div>
      </div>
    </OverlayDialog>
  </div>
</template>
<style lang="scss" scoped>
/* el-upload 的 picture-card 触发块由 EP 默认 display 规则渲染，页面级隐藏类
   需要 !important 才能生效（v-show 的有效性依赖它）。 */
:deep(.hideUploadBtn .el-upload--picture-card) {
  display: none !important;
}
</style>
