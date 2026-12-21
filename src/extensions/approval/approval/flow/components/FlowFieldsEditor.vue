<script lang="ts" setup>
import { h, ref } from "vue";
import { useI18n } from "vue-i18n";
import { addDialog } from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import DataTable from "@/components/DataTable";
import { FIELD_TYPES, type FieldRow } from "./flowConfig";
import FieldPropsDialog from "./FieldPropsDialog.vue";

/** 表单字段编辑表格（发起申请时的动态表单定义）；就地编辑父组件传入的行数组。
 *
 * `disabled` = 编辑锁：流程被 dform 绑定后字段由表单侧单向投影（服务端同步落库），
 * 流程侧只读——加删行入口随锁隐藏。 */
defineProps<{ fields: FieldRow[]; disabled?: boolean }>();

const { t } = useI18n();

function addField(fields: FieldRow[]) {
  fields.push({
    label: "",
    key: "",
    type: "text",
    required: false,
    options: ""
  });
}

function removeField(fields: FieldRow[], index: number) {
  fields.splice(index, 1);
}

/** 字段属性编辑（占位符 / 长度 / 范围 / 字典 / 选项 / 明细列） */
const propsFormRef = ref<InstanceType<typeof FieldPropsDialog>>();

function openProps(fields: FieldRow[], index: number) {
  const field = fields[index];
  propsFormRef.value = undefined;
  addDialog({
    title: t("systemApprovalFlow.fieldPropsTitle"),
    width: dialogSize("md"),
    draggable: true,
    destroyOnClose: true,
    closeOnClickModal: false,
    contentRenderer: () =>
      h(FieldPropsDialog, { ref: propsFormRef, field: { ...field } }),
    beforeSure: done => {
      const updated = propsFormRef.value?.getPayload();
      if (!updated) return;
      fields[index] = updated;
      done();
    }
  });
}
</script>
<template>
  <DataTable
    :data="fields"
    size="small"
    border
    :label="t('systemApprovalFlow.formSchemaTitle')"
  >
    <el-table-column :label="t('systemApprovalFlow.fieldLabel')" width="150">
      <template #default="{ row }">
        <el-input v-model="row.label" size="small" :disabled="disabled" />
      </template>
    </el-table-column>
    <el-table-column :label="t('systemApprovalFlow.fieldKey')" width="150">
      <template #default="{ row }">
        <el-input v-model="row.key" size="small" :disabled="disabled" />
      </template>
    </el-table-column>
    <el-table-column :label="t('systemApprovalFlow.fieldType')" width="130">
      <template #default="{ row }">
        <el-select v-model="row.type" size="small" :disabled="disabled">
          <el-option
            v-for="type in FIELD_TYPES"
            :key="type"
            :label="
              t(`systemApprovalFlow.fieldType_${type}`, { defaultValue: type })
            "
            :value="type"
          />
        </el-select>
      </template>
    </el-table-column>
    <el-table-column :label="t('systemApprovalFlow.fieldRequired')" width="90">
      <template #default="{ row }">
        <el-switch v-model="row.required" :disabled="disabled" />
      </template>
    </el-table-column>
    <el-table-column
      :label="t('systemApprovalFlow.fieldOptions')"
      min-width="160"
    >
      <template #default="{ row }">
        <el-input
          v-model="row.options"
          size="small"
          :disabled="
            disabled ||
            !['select', 'radio', 'checkbox'].includes(row.type) ||
            !!(row.dict ?? '').trim()
          "
          :placeholder="
            (row.dict ?? '').trim()
              ? `dict: ${row.dict}`
              : t('systemApprovalFlow.fieldOptionsTip')
          "
        />
      </template>
    </el-table-column>
    <el-table-column width="130" align="center">
      <template #header>
        <el-button
          v-if="!disabled"
          link
          type="primary"
          size="small"
          @click="addField(fields)"
        >
          {{ t("systemApprovalFlow.addField") }}
        </el-button>
      </template>
      <template #default="{ $index }">
        <el-button
          v-if="!disabled"
          link
          type="primary"
          size="small"
          @click="openProps(fields, $index)"
        >
          {{ t("systemApprovalFlow.fieldProps") }}
        </el-button>
        <el-button
          v-if="!disabled"
          link
          type="danger"
          size="small"
          @click="removeField(fields, $index)"
        >
          {{ t("buttons.delete") }}
        </el-button>
      </template>
    </el-table-column>
  </DataTable>
</template>
