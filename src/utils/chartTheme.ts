/**
 * 图表配色语义化工具。
 *
 * 背景：多处图表系列色与 Element Plus 语义色同名同值却硬编码（#409eff 等约 30 处），
 * 用户自定义主题色（`setEpThemeColor`）或暗色主题下图表不跟随，且主色存在双源真理。
 * 口径：EP 语义色统一经 CSS 变量读取（浏览器环境），非浏览器/变量缺失时回退 EP 默认值
 * （与原硬编码完全一致，默认主题下零视觉差异）。
 *
 * 取色返回值保证是 ECharts 可解析的**字面量**：项目 EP 桥接层把变量写成
 * `hsl(var(--primary))` / `color-mix(...)` 形态，computed value 不会自动展开，
 * 必须经浏览器探针解析（见 resolveColorLiteral），否则 zrender 解析不出颜色、
 * 状态动画（悬停高亮等）插值时会持续抛 TypeError。
 *
 * 注意：函数在调用时读取（而非模块加载时求值），主题切换后下次渲染即跟随。
 */

const EP_COLOR_FALLBACK = {
  primary: "#006be6",
  success: "#57d188",
  warning: "#efbd48",
  danger: "#ff3860",
  info: "#909399"
} as const;

/** EP 浅色档（`-light-9`）回退值：与默认主题下的 tint 底色一致（默认语义色的 10% + 白） */
const EP_LIGHT_FALLBACK = {
  primary: "#e6f0fd",
  success: "#eefaf3",
  warning: "#fdf8ed",
  danger: "#ffebef",
  info: "#f4f4f5"
} as const;

/** 图表专用强调色：无 EP 语义对应的第 6 系列色，集中定义避免页面层散落写死 */
export const CHART_ACCENT = "#9a66e4";

/**
 * 图表文字字体栈回退值：与 tokens/primitives.scss 的 `--font-family-base` 同源
 * （CSS 变量缺失时使用，保证图表文字不落回浏览器默认 sans-serif）。
 * 不含引号：见 `chartFontFamily` 的 SVG 合法性说明。
 */
export const CHART_FALLBACK_FONT_FAMILY =
  "-apple-system, Segoe UI, roboto, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC, sans-serif";

/**
 * 图表文字字体栈：zrender 把 font-family 写进 SVG `<text>` 的行内样式（或 canvas
 * 字体串），外部 CSS（含 `--el-font-family` 桥接）覆盖不到，只能在 init 的主题层注入。
 * 运行时读取 `--font-family-base` 并折叠 SCSS 多行值里的换行/空白。
 *
 * **必须去掉字体名外的引号**：zrender 原样拼进 `style="font-family:..."` 属性且不做
 * 转义，`"PingFang SC"` 这类带引号的值会让整段 SVG 变成非法 XML——`<img>` 加载失败，
 * 图表导出 PNG 失败后退回 SVG、快照长图只能画占位符。无引号的多词字体名是合法 CSS，
 * 解析到同一字体，视觉不变。
 */
export function chartFontFamily(): string {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return CHART_FALLBACK_FONT_FAMILY;
  }
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue("--font-family-base")
    .replace(/\s+/g, " ")
    .trim();
  return (value || CHART_FALLBACK_FONT_FAMILY).replace(/["']/g, "");
}

/** 图表主题对象类型：字体栈 + 可选的全局动画开关（reduced-motion 时关闭） */
export interface ChartTextTheme {
  textStyle: { fontFamily: string };
  /**
   * 「减弱动态效果」偏好下全局关闭图表动画：canvas 内部动画 CSS 禁不掉，
   * 这是 zrender 动画的唯一总闸。无障碍正确性（用户明确选择不看动画）
   * 与视觉基线确定性（首帧即终帧，E2E 经 emulateMedia 注入）一并提供。
   * 页面加载时读取一次（与全站 reduced-motion 消费口径一致，偏好变更后刷新生效）。
   */
  animation?: false;
}

/**
 * ECharts 主题对象：注入字体栈 + 可选全局动画开关（其余沿用内置默认/页面 option）。
 * 由 `plugins/echarts.ts` 在加载时注册为 `light` / `dark` 两个主题名——
 * 与 `useECharts` 的 `theme: computed(() => isDark ? "dark" : "light")` 约定配对，
 * 页面侧零改动即可让图表文字跟随应用字体栈。
 */
export function chartTextTheme(): ChartTextTheme {
  const theme: ChartTextTheme = {
    textStyle: { fontFamily: chartFontFamily() }
  };
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    theme.animation = false;
  }
  return theme;
}

export type EpColorName = keyof typeof EP_COLOR_FALLBACK;

/**
 * 颜色解析探针（惰性创建、全局复用）+ 规范化。
 *
 * 项目的 EP 桥接层把颜色写成 `hsl(var(--primary))`、`color-mix(...)` 形态，
 * 自定义属性的 computed value 展开后得到 CSS Color 4 的空格语法
 * （如 `hsl(0 0% 100%)`）——**zrender 的颜色解析只认逗号语法**，拿它做渐变色
 * 会让 colorStops 落成 undefined，悬停等状态动画插值时持续抛
 * `Cannot read properties of undefined (reading 'length')`。
 * 这里交给浏览器解析，返回 zrender 可消费的 `rgb(...)` 字面量。
 */
let colorProbe: HTMLElement | null = null;

/** 变量值 → ECharts 可消费的字面量色值；解析不出时返回 null（调用方回退） */
function resolveColorLiteral(raw: string): string | null {
  // zrender 可直接解析的形态：hex 与逗号语法的 rgb()/rgba()
  if (/^#[0-9a-fA-F]{3,8}$/.test(raw) || /^rgba?\(/.test(raw)) {
    return raw;
  }
  if (typeof document === "undefined" || !document.body) {
    return null;
  }
  // 语法层面就不合法的值直接放弃（含未定义变量的值无法在此判定，走探针兜底）
  if (typeof CSS !== "undefined" && !CSS.supports("color", raw)) {
    return null;
  }
  colorProbe ??= (() => {
    const el = document.createElement("span");
    el.style.display = "none";
    document.body.appendChild(el);
    return el;
  })();
  colorProbe.style.color = raw;
  const resolved = getComputedStyle(colorProbe).color;
  return /^rgb/.test(resolved) ? resolved : null;
}

/** 读取当前主题下的任意 CSS 变量色值（图表只接受字面量，不能消费 `var()`）。 */
export function cssVarColor(
  name: string,
  fallback: string,
  scope?: Element | null
): string {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return fallback;
  }
  // scope 取「消费元素的最近祖先」：大屏根节点内联覆写的主色对后代可见，
  // 而 documentElement 上的取值不会感知这些局部覆写
  const target = scope ?? document.documentElement;
  const value = getComputedStyle(target).getPropertyValue(name).trim();
  if (!value) return fallback;
  return resolveColorLiteral(value) ?? fallback;
}

/** 读取当前主题下的 EP 语义色（跟随自定义主色/暗色主题）。 */
export function epColor(name: EpColorName, scope?: Element | null): string {
  return cssVarColor(`--el-color-${name}`, EP_COLOR_FALLBACK[name], scope);
}

/**
 * 读取 EP 语义色的浅色档（tint 底色，图表背景/图标底托用）。
 * 暗色主题下 EP 会把 `-light-N` 重定义为深色适配值，故两者都跟随主题。
 */
export function epColorLight(
  name: EpColorName,
  scope?: Element | null
): string {
  return cssVarColor(
    `--el-color-${name}-light-9`,
    EP_LIGHT_FALLBACK[name],
    scope
  );
}

/** 图表配色方案（坐标轴 / 图例 / tooltip / 导出底色） */
export interface ChartColorScheme {
  /** 主要文字：tooltip 正文 */
  text: string;
  /** 次要文字：坐标轴标签、图例 */
  textSecondary: string;
  /** 坐标轴线与刻度 */
  axisLine: string;
  /** 网格分隔线 */
  splitLine: string;
  /** tooltip 底色 */
  tooltipBg: string;
  /** tooltip 描边 */
  tooltipBorder: string;
  /** 饼图扇区描边：亮色用图表底色形成留白，暗色透明露出卡片底色 */
  pieBorder: string;
  /** 图片导出底色（透明底在深色面板上不可读） */
  exportBg: string;
}

/**
 * 图表配色方案。
 *
 * `dark=true` 用于站点暗色主题与**深色大屏/投屏**（`ChartCard` 的 `forceDark`）。
 * 后者站点可能仍是亮色，EP 变量取到的是亮色值；若继续走 `cssVarColor`，图表会
 * 被画成白底黑字，与深色画布割裂。因此暗色分支使用固定深色基线（与 EP 暗色
 * 主题同值），不读站点变量。
 *
 * `scope` 为取色作用域（图表挂载点）：大屏根节点会内联覆写主色，按作用域取色
 * 才能让图表系列色随大屏主题色；缺省读 `:root`（站点维度），行为与既有相同。
 */
export function chartColorScheme(
  dark: boolean,
  scope?: Element | null
): ChartColorScheme {
  if (dark) {
    return {
      text: "#e5eaf3",
      textSecondary: "#cfd3dc",
      axisLine: "#4c4d4f",
      splitLine: "rgba(255, 255, 255, 0.12)",
      tooltipBg: "#1d1e1f",
      tooltipBorder: "#4c4d4f",
      pieBorder: "transparent",
      exportBg: "#1d1e1f"
    };
  }
  const overlay = cssVarColor("--el-bg-color-overlay", "#ffffff", scope);
  return {
    text: cssVarColor("--el-text-color-primary", "#303133", scope),
    textSecondary: cssVarColor("--el-text-color-regular", "#606266", scope),
    axisLine: cssVarColor("--el-border-color", "#dcdfe6", scope),
    splitLine: cssVarColor("--el-border-color-lighter", "#ebeef5", scope),
    tooltipBg: overlay,
    tooltipBorder: cssVarColor("--el-border-color-lighter", "#ebeef5", scope),
    pieBorder: overlay,
    exportBg: overlay
  };
}

/**
 * 固定浅色基线（大屏浅色主题用）：与暗色基线同思路——站点可能是暗色，
 * EP 变量取到的是深底浅字，浅色画布上不可读；故不读站点变量。
 * 取值与 EP 浅色缺省一致，`exportBg` / `pieBorder` 用白（浅色卡片表面）。
 */
export function chartLightColorScheme(): ChartColorScheme {
  return {
    text: "#303133",
    textSecondary: "#606266",
    axisLine: "#dcdfe6",
    splitLine: "#ebeef5",
    tooltipBg: "#ffffff",
    tooltipBorder: "#ebeef5",
    pieBorder: "#ffffff",
    exportBg: "#ffffff"
  };
}

/**
 * 给色值附加透明度（图表渐变端点用；ECharts 只接受字面量，不能消费 CSS 变量）。
 *
 * 支持 `#rgb` / `#rrggbb` / `rgb()` / `rgba()`；无法识别的格式原样返回
 * （宁可无渐变也不要渲染出错）。
 */
export function withAlpha(color: string, alpha: number): string {
  const value = color.trim();
  let rgb: [number, number, number] | null = null;
  const shortHex = /^#([0-9a-f]{3})$/i.exec(value);
  const fullHex = /^#([0-9a-f]{6})$/i.exec(value);
  const rgbFn = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value);
  if (fullHex) {
    rgb = [
      parseInt(fullHex[1].slice(0, 2), 16),
      parseInt(fullHex[1].slice(2, 4), 16),
      parseInt(fullHex[1].slice(4, 6), 16)
    ];
  } else if (shortHex) {
    rgb = [
      parseInt(shortHex[1][0].repeat(2), 16),
      parseInt(shortHex[1][1].repeat(2), 16),
      parseInt(shortHex[1][2].repeat(2), 16)
    ];
  } else if (rgbFn) {
    rgb = [Number(rgbFn[1]), Number(rgbFn[2]), Number(rgbFn[3])];
  }
  if (!rgb) return value;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}
