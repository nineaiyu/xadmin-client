// 必须位于首行：先登记环境替身，再加载被测 hook
import "./recordCenterMocks";
import { mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref, type Ref } from "vue";
import { vi, type Mock } from "vitest";
import type { RecordType } from "plus-pro-components";
import type { OperationButtonsRow } from "@/components/RePlusPage";
import { i18n } from "@/plugins/i18n";
import { useRecordCenter } from "../recordCenter";
import { resetRecordCenterMocks, type AuthFlags } from "./recordCenterMocks";

/** 列表实例的最小形态：hook 经它读取当前行数据并复用取数入口 */
export interface TableHandle {
  dataList: RecordType[];
  handleGetData: () => void;
}

export type RecordCenter = ReturnType<typeof useRecordCenter>;

/** 页签：导出记录（缺省）或导入记录 */
export type RecordTab = "export" | "import";

const TABS = {
  export: { localePrefix: "systemExportRecord", sizeKey: "filesize" },
  import: { localePrefix: "systemImportRecord", sizeKey: "report_filesize" }
} as const;

export interface MountCenterOptions {
  tab?: RecordTab;
  /** 权限（缺省全开） */
  auth?: AuthFlags;
  /** 是否把列表实例交给 hook（缺省交付） */
  withTable?: boolean;
}

export interface CenterFixture {
  wrapper: VueWrapper;
  center: RecordCenter;
  tableRef: Ref<TableHandle>;
  /** 列表取数入口：轮询重拉与重跑后的刷新都走它 */
  handleGetData: Mock<() => void>;
  /** 记录接口的下载方法 */
  download: Mock<(...args: unknown[]) => Promise<unknown>>;
  /** 覆盖列表当前行数据（等价列表取数落位），并等轮询启停评定完成 */
  setRows: (rows: RecordType[]) => Promise<void>;
  /** 按 code 取操作按钮 */
  button: (code: string) => OperationButtonsRow;
}

const mounted: Array<{ unmount: () => void }> = [];

/** 在宿主组件的 setup 里调用 hook（i18n、作用域销毁都需要组件上下文） */
export async function mountCenter(
  options: MountCenterOptions = {}
): Promise<CenterFixture> {
  resetRecordCenterMocks(options.auth);
  const tab = TABS[options.tab ?? "export"];
  const handleGetData = vi.fn();
  const tableRef = ref<TableHandle>({ dataList: [], handleGetData });
  const download = vi.fn<(...args: unknown[]) => Promise<unknown>>();
  download.mockResolvedValue(undefined);

  let center!: RecordCenter;
  const wrapper = mount(
    defineComponent({
      name: "RecordCenterHost",
      setup() {
        center = useRecordCenter({
          localePrefix: tab.localePrefix,
          componentName: "RecordCenterHost",
          api: { download },
          sizeKey: tab.sizeKey,
          ...(options.withTable === false ? {} : { tableRef })
        });
        return () => h("div");
      }
    }),
    { global: { plugins: [i18n] } }
  );
  const state = { unmounted: false };
  const unmount = () => {
    if (state.unmounted) return;
    state.unmounted = true;
    wrapper.unmount();
  };
  mounted.push({ unmount });

  return {
    wrapper,
    center,
    tableRef,
    handleGetData,
    download,
    setRows: async rows => {
      tableRef.value.dataList = rows;
      await nextTick();
    },
    button: code => {
      const found = center.operationButtonsProps.value.buttons?.find(
        item => item.code === code
      );
      if (!found) throw new Error(`未找到操作按钮：${code}`);
      return found;
    }
  };
}

/** 模拟操作列点击：入参形态与 ButtonOperation 的回调一致 */
export const click = (button: OperationButtonsRow, row: RecordType) =>
  button.onClick?.({
    e: new MouseEvent("click"),
    row,
    loading: { value: false },
    buttonRow: button
  });

/** 卸载当前用例挂载的宿主组件 */
export function unmountAll() {
  while (mounted.length > 0) mounted.pop()?.unmount();
}
