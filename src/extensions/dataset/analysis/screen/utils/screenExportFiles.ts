// 仅类型引用（不进包）：下载实现按需动态加载（保持首屏体积）
import type { ExportedImage } from "@/utils/imageExport";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";

/**
 * 大屏导出的实现域（纯函数下沉，useScreenExport 只留接线）：
 * 图片收集（画布逐窗格 / 轮播逐卡）、快照内容收集（图表位图 + 指标卡 / 文本窗格）
 * 与 ZIP 组装（安全文件名 + 逐卡条目）。
 */

/** 收集句柄按需最小化（只要求渲染图片能力）：轮播卡与窗格宿主按结构化类型兼容 */
export type CardRenderHandle = {
  renderImage?: (_options?: {
    backgroundColor?: string;
  }) => Promise<ExportedImage | null>;
  /** 数字 / 指标卡无图表位图时的展示值（快照长图用） */
  snapshotValue?: () => string;
};

export type PaneRenderHandle = {
  renderImages: () => Promise<
    { cardId?: string; title: string; image: ExportedImage }[]
  >;
  /** 快照内容（含文本 / 时钟 / 指标卡）；缺省回落到 renderImages */
  renderTiles?: () => Promise<CollectedTile[]>;
};

export type CollectedImage = {
  cardId?: string;
  title: string;
  image: ExportedImage;
};

/** 快照的单卡内容：位图优先，无位图的数值卡带文本；图片窗格用外部地址 */
export type CollectedTile = {
  title: string;
  image: ExportedImage | null;
  /** 外部图片地址（图片窗格 / 视频封面） */
  imageSrc?: string;
  /** 图片填充方式（默认 contain；页面还原跟随窗格 object-fit） */
  fit?: "contain" | "cover" | "fill";
  text?: string;
  textKind?: "value" | "body";
  /** 卡片 id：页面布局还原按它取 DOM 矩形 */
  cardId?: string;
};

/** 收集当前屏的卡片图片：返回 total 供「跳过数」提示计算未渲染成功的卡片数 */
export async function collectScreenImages(deps: {
  isCanvas: boolean;
  /** 轮播模式：当前看板卡片（应有图片数 = 卡片数） */
  currentCards: Pick<DashboardCard, "id" | "title">[];
  cardRefs: Record<string, CardRenderHandle | undefined>;
  paneRefs: Record<string, PaneRenderHandle | null>;
  /** 画布模式：可见窗格与其卡片列表（应有图片数 = 窗格卡片数之和，指标卡按 1 计） */
  layoutPanes: { dashboard?: string; type?: string }[];
  paneCards: (_pane: { dashboard?: string }) => DashboardCard[];
}): Promise<{ images: CollectedImage[]; total: number }> {
  const images: CollectedImage[] = [];
  if (deps.isCanvas) {
    const total = deps.layoutPanes.reduce(
      (count, pane) =>
        count + (pane.type === "metric" ? 1 : deps.paneCards(pane).length),
      0
    );
    for (const handle of Object.values(deps.paneRefs)) {
      if (!handle) continue;
      for (const item of await handle.renderImages()) {
        images.push({ title: item.title, image: item.image });
      }
    }
    return { images, total };
  }
  for (const card of deps.currentCards) {
    const image = await deps.cardRefs[card.id]?.renderImage?.();
    if (image) images.push({ title: card.title, image });
  }
  return { images, total: deps.currentCards.length };
}

/**
 * 收集快照长图内容（含页面上可见的非图表元素）：
 * - 画布模式按窗格声明顺序逐窗格取内容，窗格内文本 / 时钟 / 指标卡不再丢失；
 * - 轮播模式逐卡取位图，数字 / 指标卡改取展示值文本。
 */
export async function collectScreenTiles(deps: {
  isCanvas: boolean;
  currentCards: Pick<DashboardCard, "id" | "title" | "chart_type">[];
  cardRefs: Record<string, CardRenderHandle | undefined>;
  paneRefs: Record<string, PaneRenderHandle | null>;
  /** 画布模式：可见窗格（顺序即页面自上而下的阅读顺序） */
  layoutPanes: { pk?: string }[];
}): Promise<{ tiles: CollectedTile[]; total: number }> {
  const tiles: CollectedTile[] = [];
  if (deps.isCanvas) {
    for (const pane of deps.layoutPanes) {
      const handle = pane.pk ? deps.paneRefs[pane.pk] : undefined;
      if (!handle) continue;
      if (handle.renderTiles) {
        tiles.push(...(await handle.renderTiles()));
        continue;
      }
      for (const item of await handle.renderImages()) {
        tiles.push({
          title: item.title,
          image: item.image,
          cardId: item.cardId
        });
      }
    }
    return { tiles, total: tiles.length };
  }
  for (const card of deps.currentCards) {
    const handle = deps.cardRefs[card.id];
    // 透明底：图表直接叠在大屏画布上，不出现与页面割裂的灰色图块
    const image =
      (await handle?.renderImage?.({
        backgroundColor: "transparent"
      })) ?? null;
    const numeric =
      card.chart_type === "number" || card.chart_type === "metric";
    tiles.push({
      title: card.title,
      image,
      cardId: card.id,
      text: !image && numeric ? (handle?.snapshotValue?.() ?? "") : undefined,
      textKind: !image && numeric ? "value" : undefined
    });
  }
  return { tiles, total: deps.currentCards.length };
}

/**
 * 绑定一组导出依赖的收集器（hook 只留接线，行数门禁）：
 * `images` 给 ZIP（只要位图），`tiles` 给快照长图（位图 + 文本）。
 */
export function createScreenCollectors(deps: {
  isCanvas: () => boolean;
  currentCards: () => Pick<DashboardCard, "id" | "title" | "chart_type">[];
  cardRefs: () => Record<string, CardRenderHandle | undefined>;
  paneRefs: () => Record<string, PaneRenderHandle | null>;
  layoutPanes: () => { pk?: string; dashboard?: string; type?: string }[];
  paneCards: (_pane: { dashboard?: string }) => DashboardCard[];
}) {
  return {
    images: () =>
      collectScreenImages({
        isCanvas: deps.isCanvas(),
        currentCards: deps.currentCards(),
        cardRefs: deps.cardRefs(),
        paneRefs: deps.paneRefs(),
        layoutPanes: deps.layoutPanes(),
        paneCards: deps.paneCards
      }),
    tiles: () =>
      collectScreenTiles({
        isCanvas: deps.isCanvas(),
        currentCards: deps.currentCards(),
        cardRefs: deps.cardRefs(),
        paneRefs: deps.paneRefs(),
        layoutPanes: deps.layoutPanes()
      })
  };
}

/** 逐卡图片组装为 ZIP 条目（安全文件名 + 序号兜底，重名不互相覆盖） */
export async function buildScreenZipEntries(
  images: CollectedImage[]
): Promise<{ name: string; data: Uint8Array }[]> {
  const { safeFileName } = await import("@/utils/imageExport");
  const files: { name: string; data: Uint8Array }[] = [];
  const used = new Map<string, number>();
  for (const item of images) {
    const base = safeFileName(
      String(item.title ?? ""),
      `card-${files.length + 1}`
    );
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    const uniqueBase = count > 1 ? `${base}-${count}` : base;
    files.push({
      name: `${uniqueBase}.${item.image.extension}`,
      data: new Uint8Array(await item.image.blob.arrayBuffer())
    });
  }
  return files;
}
