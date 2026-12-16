import { defineComponent, h, reactive } from "vue";
import { ElSwitch } from "element-plus";
import type { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import { addDialog } from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import { message } from "@/utils/message";
import { invalidateMetaCache } from "@/utils/metaCache";
import { useDialogForm } from "@/hooks/useDialogForm";
import ApiScopeEditor from "@/components/ApiScopeEditor";
import { loadPatScopeCatalog, personalAccessTokenApi } from "@/api/user/token";
import {
  resolveTokenScopePayload,
  type TokenScopePayload
} from "../components/tokenScopePayload";

/**
 * 令牌接口范围编辑弹层（自 AccessToken.vue 抽出）。
 *
 * 勾选「我有权限的接口」（选项来自 scope-options，按本人权限收口）+ 自定义条目
 * 兜底（白名单接口/正则/历史条目，一行一条）。清空范围保存与创建表单同口径：
 * 必须显式打开「不限范围」开关（提交体携带 `unrestricted: true`，与后端 PATCH
 * 校验对齐），否则拦下并保持弹窗打开。
 */

type TFunction = ReturnType<typeof useI18n>["t"];

export function openPatScopeEditorDialog({
  t,
  row,
  refresh
}: {
  t: TFunction;
  row: RecordType;
  refresh: () => void;
}) {
  // 编辑态由弹窗自己持有：组件挂载后会把已保存条目分流到勾选/自定义；
  // 「不限范围」初始值与令牌现状一致（存量空范围凭证原样保存仍合法）
  const state = reactive<{ value: string[]; unrestricted: boolean }>({
    value: [...(row.scopes ?? [])],
    unrestricted:
      row.unrestricted === undefined
        ? !(row.scopes ?? []).length
        : Boolean(row.unrestricted)
  });
  const { beforeSure } = useDialogForm<TokenScopePayload>({
    readPayload: () => {
      const payload = resolveTokenScopePayload(state.value, state.unrestricted);
      if (!payload) {
        message(t("accessToken.unrestrictedRequired"), { type: "warning" });
      }
      return payload;
    },
    submit: payload => personalAccessTokenApi.partialUpdate(row.pk, payload),
    onSuccess: res => {
      invalidateMetaCache();
      message(String(res.detail ?? t("results.success")), { type: "success" });
      refresh();
    },
    onFail: res =>
      message(t("results.failedWithDetail", { detail: res.detail }), {
        type: "error"
      })
  });
  // h() 产物不是响应式上下文：包一层本地组件，开关随勾选联动（复位/禁用）
  const ScopeEditorContent = defineComponent({
    name: "PatScopeEditorContent",
    setup() {
      return () =>
        h("div", [
          h(ApiScopeEditor, {
            modelValue: state.value,
            "onUpdate:modelValue": (value: string[]) => {
              state.value = value;
              // 勾选了范围时开关失去意义：与创建表单同口径自动复位
              if (value.length) state.unrestricted = false;
            },
            loadOptions: loadPatScopeCatalog
          }),
          h("div", { class: "mt-3 flex-c gap-2" }, [
            h(ElSwitch, {
              modelValue: state.unrestricted,
              // ElSwitch 的更新回调按其类型面收窄为 boolean
              "onUpdate:modelValue": (value: string | number | boolean) => {
                state.unrestricted = Boolean(value);
              },
              disabled: state.value.length > 0
            }),
            h("span", { class: "text-sm" }, t("accessToken.unrestricted"))
          ]),
          h(
            "div",
            { class: "el-form-item__help mt-1" },
            t("accessToken.unrestrictedTip")
          )
        ]);
    }
  });
  addDialog({
    title: t("accessToken.scope"),
    width: dialogSize("md"),
    draggable: true,
    destroyOnClose: true,
    closeOnClickModal: false,
    contentRenderer: () => h(ScopeEditorContent),
    beforeSure
  });
}
