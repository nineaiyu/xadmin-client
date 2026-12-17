import {
  systemConfigApi,
  type RegisteredConfigKey
} from "@/api/system/config/system";
import { h, onMounted, ref, shallowRef } from "vue";
import {
  defineListPage,
  type OperationProps,
  type PageColumn,
  type RePlusPageProps
} from "@/components/RePlusPage";
import { addDrawer } from "@/components/ReDrawer";
import { drawerSize } from "@/components/ReDialog/size";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import Setting from "~icons/ep/setting";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import { useConfigPage } from "../../useConfigPage";
import { createConfigKeyRenderField } from "./configKeyHints";
import PackageSettingsDrawer from "../components/PackageSettingsDrawer.vue";

export { filterRegisteredKeys, registeredTypeLabelKey } from "./configKeyHints";

export function useSystemConfig() {
  // 权限表与「清除缓存」行内按钮由配置页共用壳装配（invalid:SystemConfig）
  const page = defineListPage({
    api: systemConfigApi,
    localeName: "configSystem",
    extraAuth: ["invalid"],
    buttons: ({ t, api, auth, tableRef }) => {
      const configButtons = useConfigPage({
        t,
        api,
        auth,
        tableRef,
        invalidText: t("configSystem.invalidCache"),
        invalidConfirmTitle: t("configSystem.confirmInvalid")
      });
      const openPackageSettings = () => {
        addDrawer({
          title: t("configSystem.pluginSettings"),
          size: drawerSize("lg"),
          destroyOnClose: true,
          closeOnClickModal: false,
          hideFooter: true,
          contentRenderer: () => h(PackageSettingsDrawer)
        });
      };
      const tableBarButtonsProps = shallowRef<OperationProps>({
        buttons: [
          {
            text: t("configSystem.pluginSettings"),
            code: "packageSettings",
            props: { plain: true, icon: useRenderIcon(Setting) },
            onClick: () => openPackageSettings(),
            // 复用系统配置页读权限：入口可见性与列表页同口径
            show: () => Boolean(auth.list)
          }
        ]
      });
      return { ...configButtons, tableBarButtonsProps };
    }
  });
  const { t, api } = page;

  /** 注册配置键枚举（表单增强提示用）：失败可重试，不阻断配置列表/编辑主流程 */
  const registeredKeys = ref<RegisteredConfigKey[]>([]);
  const registeredKeysLoading = ref(false);
  const registeredKeysFailed = ref(false);

  const loadRegisteredKeys = async () => {
    if (registeredKeysLoading.value) return;
    registeredKeysLoading.value = true;
    registeredKeysFailed.value = false;
    const res = await api.registeredKeys().catch(normalizeError);
    registeredKeysLoading.value = false;
    if (isSuccess(res) && Array.isArray(res.data?.keys)) {
      registeredKeys.value = res.data.keys;
      return;
    }
    registeredKeysFailed.value = true;
    message(String(res.detail || t("configSystem.registeredKeysLoadFailed")), {
      type: "warning"
    });
  };

  onMounted(loadRegisteredKeys);

  /** key 列渲染（自动补全 + 期望类型提示）见 configKeyHints.ts */
  const baseColumnsFormat: RePlusPageProps["baseColumnsFormat"] = ({
    addOrEditColumns
  }) => {
    // 表单每次打开时重试一次：注册键可能在上次失败后恢复
    if (!registeredKeys.value.length) loadRegisteredKeys();
    addOrEditColumns.value.forEach((column: PageColumn) => {
      if (column._column?.key !== "key") return;
      column.renderField = createConfigKeyRenderField({
        registeredKeys,
        t
      }) as PageColumn["renderField"];
    });
  };

  return { ...page, baseColumnsFormat };
}
