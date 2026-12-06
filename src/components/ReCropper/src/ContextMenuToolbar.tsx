import { defineComponent, withDirectives } from "vue";
import { ElUpload } from "element-plus";
import { directive as tippy } from "vue-tippy";
import type { useI18n } from "vue-i18n";
import { downloadByBase64 } from "@pureadmin/utils";
import { longpress } from "@/directives/longpress";
import {
  ArrowDown,
  ArrowH,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowV,
  ChangeIcon,
  DownloadIcon,
  Reload,
  RotateLeft,
  RotateRight,
  SearchMinus,
  SearchPlus,
  Upload
} from "./svg";
import { cropperActionProps } from "./toolbarA11y";
import type { CropperCommand } from "./useCropperEngine";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 工具栏图标：svg 以 `?component` 导入的组件（DefineComponent 才能直接作 JSX 元素） */
type ToolbarIcon = typeof Upload;

/** 工具栏依赖：动作与词条经闭包回到宿主，工具栏自身不持有状态 */
export interface ContextMenuToolbarDeps {
  /** 词条函数（沿用宿主的 i18n 上下文） */
  t: TFunction;
  /** 图标通用类名 */
  iconClass: string[];
  /** 当前裁剪结果（data URL），「下载」取用；尚无产出时为空串 */
  imageBase64: () => string;
  /** 圆形 / 矩形切换 */
  toggleCircle: () => void;
  /** 向裁剪引擎下发命令 */
  command: (event: CropperCommand, arg?: number | number[]) => void;
  /** 选择文件后的换图处理（ElUpload before-upload） */
  beforeUpload: (file: File) => boolean;
}

/** 工具栏图标：可访问名即悬浮提示 */
interface ToolbarItem {
  icon: ToolbarIcon;
  label: string;
  placement: "left-start" | "right-start";
  run: () => void;
  /** 点击即执行；移动 / 缩放类只走长按与键盘 */
  click: boolean;
  /** 可长按：按下即执行，此后每 100ms 重复 */
  longpress?: boolean;
}

/**
 * 右键菜单里的工具栏：上传 / 下载 / 圆形切换 / 重置，四向移动，翻转与旋转，缩放。
 * 提示左右交替对齐；图标经 cropperActionProps 取得按钮语义与键盘激活。
 */
export function createContextMenuToolbar(deps: ContextMenuToolbarDeps) {
  return defineComponent({
    name: "CropperContextMenuToolbar",
    directives: {
      tippy,
      longpress
    },
    setup: () => createToolbarRender(deps)
  });
}

/** 渲染函数：上传入口在最前，其后是动作表里的十三个图标 */
function createToolbarRender(deps: ContextMenuToolbarDeps) {
  const { iconClass } = deps;
  return () => (
    <div class="flex flex-wrap w-15 justify-between">
      {renderUploadEntry(deps, iconClass)}
      {/* 词条在每次渲染时取：切换语言后提示与可访问名同步 */}
      {createToolbarItems(deps).map(item => renderToolbarItem(item, iconClass))}
    </div>
  );
}

/** 上传入口：图标包在 ElUpload 的触发区内，键盘激活转成一次点击打开文件选择 */
function renderUploadEntry(deps: ContextMenuToolbarDeps, iconClass: string[]) {
  const { t, beforeUpload } = deps;
  const openUpload = (event: KeyboardEvent) => {
    // ElUpload 的触发区是外层 div
    (event.currentTarget as HTMLElement)
      ?.closest(".el-upload")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  };
  return (
    <ElUpload
      accept="image/*"
      show-file-list={false}
      before-upload={beforeUpload}
    >
      <Upload
        class={iconClass}
        {...cropperActionProps(t("cropper.upload"), openUpload)}
        v-tippy={{
          content: t("cropper.upload"),
          placement: "left-start"
        }}
      />
    </ElUpload>
  );
}

/** 由宿主命令派生的图标动作 */
function createToolbarActions(deps: ContextMenuToolbarDeps) {
  const { command } = deps;
  return {
    download: () => downloadByBase64(deps.imageBase64(), "cropping.png"),
    reset: () => command("reset"),
    move: (x: number, y: number) => () => command("move", [x, y]),
    zoom: (delta: number) => () => command("zoom", delta),
    rotate: (angle: number) => () => command("rotate", angle),
    flip: (axis: "scaleX" | "scaleY") => () => command(axis, -1)
  };
}

/** 点击即执行的图标 */
const TAP = { click: true } as const;
/** 长按图标：点击不触发，只走长按与键盘 */
const HOLD = { click: false, longpress: true } as const;

/** 文件与形态：下载 / 圆形切换 / 重置 */
function createFileItems(
  deps: ContextMenuToolbarDeps,
  act: ReturnType<typeof createToolbarActions>
): ToolbarItem[] {
  const { t } = deps;
  return [
    {
      icon: DownloadIcon,
      label: t("cropper.download"),
      placement: "right-start",
      run: act.download,
      ...TAP
    },
    {
      icon: ChangeIcon,
      label: t("cropper.change"),
      placement: "left-start",
      run: deps.toggleCircle,
      ...TAP
    },
    {
      icon: Reload,
      label: t("cropper.reset"),
      placement: "right-start",
      run: act.reset,
      ...TAP
    }
  ];
}

/** 四向移动：各 10px，可长按 */
function createMoveItems(
  deps: ContextMenuToolbarDeps,
  act: ReturnType<typeof createToolbarActions>
): ToolbarItem[] {
  const { t } = deps;
  return [
    {
      icon: ArrowUp,
      label: t("cropper.up"),
      placement: "left-start",
      run: act.move(0, -10),
      ...HOLD
    },
    {
      icon: ArrowDown,
      label: t("cropper.down"),
      placement: "right-start",
      run: act.move(0, 10),
      ...HOLD
    },
    {
      icon: ArrowLeft,
      label: t("cropper.left"),
      placement: "left-start",
      run: act.move(-10, 0),
      ...HOLD
    },
    {
      icon: ArrowRight,
      label: t("cropper.right"),
      placement: "right-start",
      run: act.move(10, 0),
      ...HOLD
    }
  ];
}

/** 翻转与旋转 */
function createTransformItems(
  deps: ContextMenuToolbarDeps,
  act: ReturnType<typeof createToolbarActions>
): ToolbarItem[] {
  const { t } = deps;
  return [
    {
      icon: ArrowH,
      label: t("cropper.flipHorizontal"),
      placement: "left-start",
      run: act.flip("scaleX"),
      ...TAP
    },
    {
      icon: ArrowV,
      label: t("cropper.flipVertical"),
      placement: "right-start",
      run: act.flip("scaleY"),
      ...TAP
    },
    {
      icon: RotateLeft,
      label: t("cropper.anticlockwise"),
      placement: "left-start",
      run: act.rotate(-45),
      ...TAP
    },
    {
      icon: RotateRight,
      label: t("cropper.clockwise"),
      placement: "right-start",
      run: act.rotate(45),
      ...TAP
    }
  ];
}

/** 缩放：放大 0.1、缩小 0.1，可长按 */
function createZoomItems(
  deps: ContextMenuToolbarDeps,
  act: ReturnType<typeof createToolbarActions>
): ToolbarItem[] {
  const { t } = deps;
  return [
    {
      icon: SearchPlus,
      label: t("cropper.zoomIn"),
      placement: "left-start",
      run: act.zoom(0.1),
      ...HOLD
    },
    {
      icon: SearchMinus,
      label: t("cropper.zoomOut"),
      placement: "right-start",
      run: act.zoom(-0.1),
      ...HOLD
    }
  ];
}

/** 动作表：顺序即渲染顺序（上传入口不在表内，见 renderUploadEntry） */
function createToolbarItems(deps: ContextMenuToolbarDeps): ToolbarItem[] {
  const act = createToolbarActions(deps);
  return [
    ...createFileItems(deps, act),
    ...createMoveItems(deps, act),
    ...createTransformItems(deps, act),
    ...createZoomItems(deps, act)
  ];
}

/** 单个图标：按钮语义 + 键盘激活 + 悬浮提示；可长按的再挂长按指令 */
function renderToolbarItem(item: ToolbarItem, iconClass: string[]) {
  const node = (
    <item.icon
      class={iconClass}
      {...cropperActionProps(item.label, item.run)}
      v-tippy={{ content: item.label, placement: item.placement }}
      {...(item.click ? { onClick: item.run } : {})}
    />
  );
  if (!item.longpress) return node;
  // 指令参数同 v-longpress="[fn, '0:100']"：值是回调，arg 是「首拍延时 : 重复间隔」
  return withDirectives(node, [[longpress, item.run, "0:100"]]);
}
