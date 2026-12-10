<script lang="ts" setup>
import { onBeforeUnmount, ref, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { useDark, useResizeObserver } from "@pureadmin/utils";
import { epColor } from "@/utils/chartTheme";
import TimeLine from "~icons/ri/time-line";
import { digit } from "./clockDigits";
import { computeClockLayout } from "./clockLayout";

defineOptions({ name: "Clock" });
/** 下落小球（数字由小球拼成，物理参数随帧更新） */
interface Ball {
  x: number;
  y: number;
  g: number;
  vx: number;
  vy: number;
  color: string;
}

const canvasRef = ref<HTMLCanvasElement>();
const divRef = ref<HTMLDivElement>();
const timer = ref<ReturnType<typeof setInterval>>();
// 画布上下文在 initCanvas 就绪后保存，供定时器与可见性恢复共用
let renderContext: CanvasRenderingContext2D | undefined;

// 减弱动效偏好：装饰性小球物理动画退化为静态时钟（每秒仅重绘时间，
// 不做 20fps 掉落物理）——全站 CSS 动画已有该降级（tailwind.css / transition.scss），
// 此前 JS 画布动画是唯一漏网点
const reducedMotionQuery = window.matchMedia(
  "(prefers-reduced-motion: reduce)"
);
const prefersReducedMotion = () => reducedMotionQuery.matches;

const startTimer = () => {
  // 已在跑或画布尚未初始化时不重复启动；页面在后台时不启动（恢复可见时由
  // visibilitychange 拉起），避免重建画布发生在后台时空转
  if (timer.value || document.hidden) return;
  const context = renderContext;
  if (!context) return;
  timer.value = setInterval(
    () => render(context),
    prefersReducedMotion() ? 1000 : 50
  );
};

const stopTimer = () => {
  if (timer.value) {
    clearInterval(timer.value);
    timer.value = undefined;
  }
};

// 页面切到后台时暂停重绘（后台定时器被浏览器节流，持续空转无意义），回到前台恢复
const handleVisibilityChange = () => {
  if (document.hidden) {
    stopTimer();
  } else {
    startTimer();
  }
};
document.addEventListener("visibilitychange", handleVisibilityChange);

const balls = ref<Ball[]>([]);
// 减弱动效偏好实时变化：清掉已生成的小球并按新节奏重启（否则切到「减弱」时
// 旧小球以静止姿态残留在画布上）
const handleMotionChange = () => {
  if (prefersReducedMotion()) balls.value = [];
  stopTimer();
  startTimer();
};
reducedMotionQuery.addEventListener("change", handleMotionChange);

const maxBallCount = ref(100);
const storeTime = ref(new Date());
const radius = ref(7);
const dotRadius = ref(7);
const winWidth = ref(0);
const winHeight = ref(0);
const marginLeft = ref(10);
const marginTop = ref(30);
const captionEl = ref<HTMLSpanElement>();
const dateText = ref("");
const distNumber = ref(15);
const { isDark } = useDark();
const { locale } = useI18n();
/** 小球色板与数字色：均取 EP 语义色，主题切换后重算（见 refreshTheme） */
const colors = ref<string[]>([]);
const digitColor = ref("");

const refreshTheme = () => {
  digitColor.value = epColor("primary");
  colors.value = [
    epColor("primary"),
    epColor("success"),
    epColor("warning"),
    epColor("danger"),
    epColor("info")
  ];
};

/** 日期文案三档（完整 → 精简 → 最短）：窄卡槽放不下完整日期时逐档降级 */
const dateTextVariants = (now: Date): string[] => {
  const en = locale.value === "en";
  const tag = en ? "en-US" : "zh-CN";
  const date = new Intl.DateTimeFormat(tag, {
    month: en ? "short" : "long",
    day: "numeric"
  }).format(now);
  const weekday = new Intl.DateTimeFormat(tag, { weekday: "short" }).format(
    now
  );
  const full = new Intl.DateTimeFormat(tag, { dateStyle: "full" }).format(now);
  return en
    ? [full, `${weekday}, ${date}`, date]
    : [full.replace("星期", " 星期"), `${date} ${weekday}`, date];
};

/** 按卡头剩余宽度挑一档日期文案（标题区 = 卡片宽 − 左右内边距 − 图标块 − 间距） */
let measureContext: CanvasRenderingContext2D | null | undefined;
const fitDateText = (now: Date) => {
  const variants = dateTextVariants(now);
  const el = captionEl.value;
  if (!el) return variants[0];
  if (measureContext === undefined) {
    measureContext = document.createElement("canvas").getContext("2d");
  }
  const ctx = measureContext;
  if (!ctx) return variants[0];
  const style = getComputedStyle(el);
  ctx.font = `${style.fontSize} ${style.fontFamily}`;
  const available = winWidth.value - 80;
  return (
    variants.find(text => ctx.measureText(text).width <= available) ??
    variants[variants.length - 1]
  );
};

/** 日期行文案（跨日期 / 卡宽变化才重算，跨语言时由 watch(locale) 重排） */
let dateKey = "";
let fittedWidth = -1;
const syncDateText = (now: Date) => {
  const key = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  if (key === dateKey && Math.abs(winWidth.value - fittedWidth) < 1) return;
  dateKey = key;
  fittedWidth = winWidth.value;
  dateText.value = fitDateText(now);
};

const initConfig = () => {
  refreshTheme();
  winWidth.value = divRef.value?.offsetWidth ?? 0;
  winHeight.value = divRef.value?.offsetHeight ?? 0;
  const layout = computeClockLayout(
    winWidth.value,
    winHeight.value,
    distNumber.value
  );
  radius.value = layout.radius;
  dotRadius.value = layout.dotRadius;
  marginLeft.value = layout.marginLeft;
  marginTop.value = layout.marginTop;
  // 卡宽变化会影响日期档位（完整 / 精简 / 最短），布局重算后立即重排文案
  syncDateText(new Date());
};
const initCanvas = () => {
  const canvas = canvasRef.value;
  const context = canvas?.getContext("2d");
  if (canvas && context) {
    // 按 DPR 放大画布位图、CSS 尺寸保持逻辑像素：Retina 下圆点不再发虚
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(winWidth.value * dpr);
    canvas.height = Math.round(winHeight.value * dpr);
    canvas.style.width = `${winWidth.value}px`;
    canvas.style.height = `${winHeight.value}px`;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderContext = context;
    render(context); //初始启动绘画
    startTimer();
  }
};

const renderBall = (
  nextHours: number,
  nextMinutes: number,
  nextSeconds: number,
  beforeHours: number,
  beforeMinutes: number,
  beforeSeconds: number
) => {
  if (parseInt(beforeHours / 10) != parseInt(nextHours / 10))
    addBalls(marginLeft.value + 0, marginTop.value, parseInt(nextHours / 10));
  if (parseInt(beforeHours % 10) != parseInt(nextHours % 10))
    addBalls(
      marginLeft.value + 1 * distNumber.value * (radius.value + 1),
      marginTop.value,
      parseInt(nextHours % 10)
    );
  if (parseInt(beforeMinutes / 10) != parseInt(nextMinutes / 10))
    addBalls(
      marginLeft.value + 3 * distNumber.value * (radius.value + 1),
      marginTop.value,
      parseInt(nextMinutes / 10)
    );
  if (parseInt(beforeMinutes % 10) != parseInt(nextMinutes % 10))
    addBalls(
      marginLeft.value + 4 * distNumber.value * (radius.value + 1),
      marginTop.value,
      parseInt(nextMinutes % 10)
    );
  if (parseInt(beforeSeconds / 10) != parseInt(nextSeconds / 10))
    addBalls(
      marginLeft.value + 6 * distNumber.value * (radius.value + 1),
      marginTop.value,
      parseInt(nextSeconds / 10)
    );
  if (parseInt(beforeSeconds % 10) != parseInt(nextSeconds % 10))
    addBalls(
      marginLeft.value + 7 * distNumber.value * (radius.value + 1),
      marginTop.value,
      parseInt(nextSeconds % 10)
    );
};

const render = (cxt: CanvasRenderingContext2D) => {
  let nextTime = new Date();
  syncDateText(nextTime);

  const nextHours = nextTime.getHours();
  const nextMinutes = nextTime.getMinutes();
  const nextSeconds = nextTime.getSeconds();

  const beforeHours = storeTime.value.getHours();
  const beforeMinutes = storeTime.value.getMinutes();
  const beforeSeconds = storeTime.value.getSeconds();

  // 清除上一帧（用户坐标：initCanvas 已按 DPR 设置变换）
  cxt.clearRect(0, 0, winWidth.value, winHeight.value);
  // 减弱动效：跳过小球物理（balls 保持为空，renderTime 不绘制任何小球）
  if (!prefersReducedMotion()) {
    renderBall(
      nextHours,
      nextMinutes,
      nextSeconds,
      beforeHours,
      beforeMinutes,
      beforeSeconds
    ); //添加小球

    updateBalls(); //更新小球信息
  }
  renderTime(nextHours, nextMinutes, nextSeconds, cxt); //绘制时间
  storeTime.value = nextTime;
};

const addBalls = (x: number, y: number, num: number) => {
  digit[num].forEach((digit, i) => {
    digit.forEach((item, j) => {
      if (item == 1) {
        let aBall: Ball = {
          x: x + j * 2 * (radius.value + 1) + (radius.value + 1),
          y: y + i * 2 * (radius.value + 1) + (radius.value + 1),
          g: 1.5 + Math.random(),
          vx: Math.pow(-1, Math.ceil(Math.random() * 1000)) * 4,
          vy: -10,
          // 色板为空（首帧尚未 initConfig）时回退主色，避免写入 undefined
          color:
            colors.value[Math.floor(Math.random() * colors.value.length)] ??
            epColor("primary")
        };
        balls.value.push(aBall);
      }
    });
  });
};
const updateBalls = () => {
  // 物理边界按绘制半径（dotRadius）收敛：小卡槽加粗后小球不会在底部/右侧被画布裁掉
  const r = dotRadius.value;
  // 物理推进：逐球更新位置与速度
  balls.value.forEach(ball => {
    ball.x += ball.vx;
    ball.y += ball.vy;
    ball.vy += ball.g;
    if (ball.y >= winHeight.value - r) {
      ball.y = winHeight.value - r;
      ball.vy = -ball.vy * 0.75;
    }
  });
  // 淘汰飞出屏幕的小球：整帧只做一次压缩（原实现在每个球的循环里重复压缩，整帧 O(n²)）
  let cnt = 0;
  balls.value.forEach(item => {
    if (item.x + r > 0 && item.x - r < winWidth.value)
      balls.value[cnt++] = item;
  });
  while (balls.value.length > cnt) {
    balls.value.pop();
  }
  // 超出上限时随机丢弃，控制总量
  if (balls.value.length > maxBallCount.value) {
    const delLen = balls.value.length - maxBallCount.value;
    for (let i = 0; i < delLen; i++) {
      const max = balls.value.length - 20;
      const min = 1;
      const num = Math.floor(Math.random() * (max - min + 1) + min);
      balls.value.splice(num, 1);
    }
  }
};
const renderTime = (
  hours: number,
  minutes: number,
  seconds: number,
  cxt: CanvasRenderingContext2D
) => {
  renderDigit(marginLeft.value, marginTop.value, parseInt(hours / 10), cxt); //绘制数字
  renderDigit(
    marginLeft.value + distNumber.value * (radius.value + 1),
    marginTop.value,
    parseInt(hours % 10),
    cxt
  );
  renderDigit(
    marginLeft.value + 2 * distNumber.value * (radius.value + 1),
    marginTop.value,
    10,
    cxt
  );
  renderDigit(
    marginLeft.value + 3 * distNumber.value * (radius.value + 1),
    marginTop.value,
    parseInt(minutes / 10),
    cxt
  );
  renderDigit(
    marginLeft.value + 4 * distNumber.value * (radius.value + 1),
    marginTop.value,
    parseInt(minutes % 10),
    cxt
  );
  renderDigit(
    marginLeft.value + 5 * distNumber.value * (radius.value + 1),
    marginTop.value,
    10,
    cxt
  );
  renderDigit(
    marginLeft.value + 6 * distNumber.value * (radius.value + 1),
    marginTop.value,
    parseInt(seconds / 10),
    cxt
  );
  renderDigit(
    marginLeft.value + 7 * distNumber.value * (radius.value + 1),
    marginTop.value,
    parseInt(seconds % 10),
    cxt
  );

  balls.value.forEach(ball => {
    cxt.fillStyle = ball.color;
    cxt.beginPath();
    cxt.arc(ball.x, ball.y, dotRadius.value, 0, 2 * Math.PI, true);
    cxt.closePath();
    cxt.fill();
  });
};
const renderDigit = (
  x: number,
  y: number,
  num: number,
  cxt: CanvasRenderingContext2D
) => {
  cxt.fillStyle = digitColor.value;
  digit[num].forEach((item, i) => {
    item.forEach((dig, j) => {
      if (dig == 1) {
        // 格点按几何半径定位，圆点按绘制半径落笔（小卡槽下 dotRadius 更粗）
        const u = radius.value + 1;
        const centerX = x + j * 2 * u + u;
        const centerY = y + i * 2 * u + u;
        cxt.beginPath();
        cxt.arc(centerX, centerY, dotRadius.value, 0, 2 * Math.PI);
        cxt.closePath();
        cxt.fill();
      }
    });
  });
};

/** 重建画布：容器尺寸变化与主题切换共用（色板在 initConfig 内按主题重算） */
const restart = () => {
  stopTimer();
  initConfig();
  initCanvas();
};

// 模板 ref 挂载后必然有值；useResizeObserver 的 ElementRef 不含 undefined，边界收窄
useResizeObserver(divRef as Ref<HTMLDivElement>, restart);
// 暗色/亮色切换：数字与小球取色不同，重建一次画布
watch(isDark, restart);
// 语言环境切换：日期文案按新 locale 重排（只刷文案，不重建画布）
watch(locale, () => {
  dateKey = "";
  fittedWidth = -1;
  if (renderContext) render(renderContext);
});

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  reducedMotionQuery.removeEventListener("change", handleMotionChange);
  stopTimer();
});
</script>

<template>
  <div ref="divRef" class="relative size-full">
    <canvas ref="canvasRef" />
    <div
      class="pointer-events-none absolute inset-x-0 top-0 flex justify-between px-5 pt-5"
    >
      <span ref="captionEl" class="truncate min-w-0 text-sm text-fg-muted">
        {{ dateText }}
      </span>
      <span class="flex-c size-8 shrink-0 rounded-lg bg-fill-muted">
        <IconifyIconOffline
          :color="epColor('primary')"
          :icon="TimeLine"
          width="18"
          height="18"
        />
      </span>
    </div>
  </div>
</template>
