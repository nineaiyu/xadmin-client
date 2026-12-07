import { isVNode, type VNode } from "vue";
import { describe, expect, it, vi } from "vitest";
import { ElButton, ElLink, ElText } from "element-plus";

/**
 * 文件中心列渲染单测。
 *
 * 核心回归：上传文件的 `access_url` 不再渲染 `/media/` 直链，
 * 而是复用受鉴权、记访问审计的下载动作；外链登记行才保留直接打开。
 * 同时钉住布尔标记列、预览入口、大小/标签列与下载去重行为。
 */

const mocks = vi.hoisted(() => ({
  renderBooleanTag: vi.fn((options: unknown) => ({ booleanTag: options })),
  renderTagsCell: vi.fn(),
  openPreviewDrawer: vi.fn()
}));

vi.mock("@/components/RePlusPage", () => ({
  formatPageColumns: (
    columns: Array<Record<string, unknown>>,
    handlers: Record<string, (column: Record<string, unknown>) => void>
  ) => {
    columns.forEach(column => {
      const key = (column._column as { key?: string } | undefined)?.key;
      if (key) handlers[key]?.(column);
    });
    return columns;
  },
  isReadonlyCell: (scope: { readonly?: boolean }) => scope?.readonly === true,
  renderBooleanTag: mocks.renderBooleanTag
}));
vi.mock("@/utils/tagTone", () => ({ renderTagsCell: mocks.renderTagsCell }));
vi.mock("@/views/system/file/components/previewDrawer", () => ({
  openPreviewDrawer: mocks.openPreviewDrawer
}));
vi.mock("@pureadmin/utils", () => ({
  formatBytes: (value: number) => `bytes:${value}`
}));

import type { PageTableColumn } from "@/components/RePlusPage";
import { buildFileColumns } from "../fileColumns";

const t = (key: string) => key;

const tagStyle = { value: vi.fn() };

function buildColumns(
  overrides: {
    canPreview?: boolean;
    canDownload?: boolean;
    onDownload?: (row: Record<string, unknown>) => void | Promise<void>;
  } = {}
): PageTableColumn[] {
  const { listColumnsFormat } = buildFileColumns({
    t,
    tagStyle: tagStyle as never,
    canPreview: overrides.canPreview ?? true,
    canDownload: overrides.canDownload ?? true,
    onDownload: overrides.onDownload
  });
  return listColumnsFormat([
    { _column: { key: "access_url" }, prop: "access_url" }
  ]);
}

function buildColumn(
  key: string,
  overrides: Parameters<typeof buildColumns>[0] = {}
): PageTableColumn {
  const { listColumnsFormat } = buildFileColumns({
    t,
    tagStyle: tagStyle as never,
    canPreview: overrides.canPreview ?? true,
    canDownload: overrides.canDownload ?? true,
    onDownload: overrides.onDownload
  });
  const columns = listColumnsFormat([{ _column: { key }, prop: key }]);
  return columns[0];
}

/** cellRenderer 的 scope 参数由表格运行时提供，这里按最小可用形态反射调用 */
function render(
  column: PageTableColumn,
  row: Record<string, unknown>,
  readonly = false
): VNode | string {
  return Reflect.apply(column.cellRenderer!, undefined, [
    { row, readonly, index: 0, props: {}, attrs: {}, column: {}, $index: 0 }
  ]);
}

describe("文件中心 access_url 列", () => {
  it("上传文件：渲染受鉴权下载按钮，不再暴露 /media/ 直链", () => {
    const onDownload = vi.fn();
    const row = {
      pk: 7,
      filename: "a.txt",
      is_upload: true,
      access_url: "/media/upload/a.txt"
    };
    const vnode = render(buildColumns({ onDownload })[0], row);

    expect(isVNode(vnode)).toBe(true);
    const button = vnode as VNode;
    expect(button.type).toBe(ElButton);
    expect(button.props?.href).toBeUndefined();
    (button.props?.onClick as () => void)();
    expect(onDownload).toHaveBeenCalledWith(row);
  });

  it("外链登记行：保留直接打开（地址本身在外部）", () => {
    const vnode = render(buildColumns()[0], {
      pk: 8,
      is_upload: false,
      access_url: "https://example.com/a.pdf"
    });

    expect(isVNode(vnode)).toBe(true);
    const link = vnode as VNode;
    expect(link.type).toBe(ElLink);
    expect(link.props?.href).toBe("https://example.com/a.pdf");
    expect(link.props).toMatchObject({
      type: "success",
      target: "_blank",
      rel: "noopener noreferrer"
    });
    const slots = link.children as { default?: () => string };
    expect(slots.default?.()).toBe("systemUploadFile.fileLink");
  });

  it("外链登记行缺地址：降级为占位符", () => {
    const vnode = render(buildColumns()[0], { pk: 11, is_upload: false });

    expect((vnode as VNode).type).toBe("span");
    expect((vnode as VNode).children).toBe("-");
  });

  it("无下载权限：上传文件降级为占位，不提供可点入口", () => {
    const vnode = render(buildColumns({ canDownload: false })[0], {
      pk: 9,
      is_upload: true,
      access_url: "/media/upload/b.txt"
    });

    expect(isVNode(vnode)).toBe(true);
    expect((vnode as VNode).type).toBe("span");
    expect((vnode as VNode).children).toBe("-");
  });

  it("回收站只读：保留纯文本地址，不提供下载入口", () => {
    const vnode = render(
      buildColumns()[0],
      { pk: 10, is_upload: true, access_url: "/media/upload/c.txt" },
      true
    );

    expect(isVNode(vnode)).toBe(true);
    expect((vnode as VNode).type).toBe("span");
    expect((vnode as VNode).children).toBe("/media/upload/c.txt");
  });

  it("回收站只读且地址为空：展示空文本而不是占位符", () => {
    const vnode = render(
      buildColumns()[0],
      { pk: 12, is_upload: true, access_url: null },
      true
    );

    expect((vnode as VNode).type).toBe("span");
    expect((vnode as VNode).children).toBe("");
  });

  it("下载中：按钮 loading，重复点击不重复触发，结束后恢复可点", async () => {
    let resolveFirst: (() => void) | undefined;
    const onDownload = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>(resolve => {
            resolveFirst = resolve;
          })
      )
      .mockImplementation(() => Promise.resolve());
    const column = buildColumns({ onDownload })[0];
    const row = { pk: 15, is_upload: true, access_url: "/media/upload/d.txt" };

    const idle = render(column, row) as VNode;
    expect(idle.props?.loading).toBe(false);

    const first = (idle.props?.onClick as () => Promise<void>)();
    const busy = render(column, row) as VNode;
    expect(busy.props?.loading).toBe(true);

    await (busy.props?.onClick as () => Promise<void>)();
    expect(onDownload).toHaveBeenCalledTimes(1);

    resolveFirst?.();
    await first;
    const after = render(column, row) as VNode;
    expect(after.props?.loading).toBe(false);
    await (after.props?.onClick as () => Promise<void>)();
    expect(onDownload).toHaveBeenCalledTimes(2);
  });

  it("无 onDownload 回调时点击不抛错", async () => {
    const vnode = render(buildColumns()[0], {
      pk: 16,
      is_upload: true,
      access_url: "/media/upload/e.txt"
    }) as VNode;
    await expect(
      (vnode.props?.onClick as () => Promise<void>)()
    ).resolves.toBeUndefined();
  });
});

describe("文件中心布尔标记列", () => {
  it("is_upload / is_tmp：复用布尔标签渲染器，字段与是/否文案固定", () => {
    const column = buildColumn("is_upload");
    expect(mocks.renderBooleanTag).toHaveBeenCalledWith({
      t,
      tagStyle,
      field: "is_upload",
      actionMap: { true: "labels.yes", false: "labels.no" }
    });
    expect(column.cellRenderer).toEqual({
      booleanTag: {
        t,
        tagStyle,
        field: "is_upload",
        actionMap: { true: "labels.yes", false: "labels.no" }
      }
    });

    const tmp = buildColumn("is_tmp");
    expect(mocks.renderBooleanTag).toHaveBeenLastCalledWith({
      t,
      tagStyle,
      field: "is_tmp",
      actionMap: { true: "labels.yes", false: "labels.no" }
    });
    expect(tmp.cellRenderer).toBeDefined();
  });
});

describe("文件中心 preview_kind 列", () => {
  it("回收站只读：不提供预览入口", () => {
    const vnode = render(
      buildColumn("preview_kind"),
      { pk: 1, preview_kind: "image" },
      true
    );
    expect((vnode as VNode).type).toBe("span");
    expect((vnode as VNode).children).toBe("-");
  });

  it("无预览类型或无预览权限：降级为占位", () => {
    const noKind = render(buildColumn("preview_kind"), { pk: 2 });
    expect((noKind as VNode).children).toBe("-");

    const noPerm = render(buildColumn("preview_kind", { canPreview: false }), {
      pk: 3,
      preview_kind: "pdf"
    });
    expect((noPerm as VNode).children).toBe("-");
  });

  it("有预览类型且有权限：按钮点击打开预览抽屉（只传白名单字段）", () => {
    const vnode = render(buildColumn("preview_kind"), {
      pk: 4,
      filename: "f.pdf",
      mime_type: "application/pdf",
      preview_kind: "pdf",
      extra: "ignored"
    }) as VNode;

    expect(vnode.type).toBe(ElButton);
    expect(vnode.props).toMatchObject({ link: true, type: "primary" });
    const slots = vnode.children as { default?: () => string };
    expect(slots.default?.()).toBe("systemUploadFile.preview");

    (vnode.props?.onClick as () => void)();
    expect(mocks.openPreviewDrawer).toHaveBeenCalledWith({
      pk: 4,
      filename: "f.pdf",
      mime_type: "application/pdf",
      preview_kind: "pdf"
    });
  });
});

describe("文件中心 filesize / tags 列", () => {
  it("filesize：主色文本展示格式化大小", () => {
    const vnode = render(buildColumn("filesize"), { filesize: 2048 }) as VNode;
    expect(vnode.type).toBe(ElText);
    expect(vnode.props).toMatchObject({ type: "primary" });
    const children = (vnode.children as { default: () => string }).default;
    expect(children()).toBe("bytes:2048");
  });

  it("tags：复用通用标签单元格渲染器", () => {
    const column = buildColumn("tags");
    expect(column.cellRenderer).toBe(mocks.renderTagsCell);
  });

  it("未登记 key 的列保持原样", () => {
    const { listColumnsFormat } = buildFileColumns({
      t,
      tagStyle: tagStyle as never
    });
    const untouched = {
      _column: { key: "other" },
      prop: "other",
      minWidth: 66
    };
    const input = [untouched];
    const columns = listColumnsFormat(input);
    expect(columns).toBe(input);
    expect(columns[0]).toEqual(untouched);
    expect(columns[0].cellRenderer).toBeUndefined();
  });
});
