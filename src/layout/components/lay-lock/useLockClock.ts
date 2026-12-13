import { onBeforeUnmount, ref, watch } from "vue";

/**
 * 锁屏时钟：只在锁屏期间按秒走时。
 *
 * 常驻 1Hz 定时器会让未锁屏的整段会话持续唤醒主线程（移动端更明显），
 * 故随锁屏状态启停，卸载时不留悬挂的 interval。
 */
export function useLockClock(isLocked: () => boolean) {
  const now = ref(new Date());
  let timer: ReturnType<typeof setInterval> | null = null;

  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  }

  function start() {
    stop();
    // 进入锁屏先取一次时间：首个 interval 前不显示旧时刻
    now.value = new Date();
    timer = setInterval(() => (now.value = new Date()), 1000);
  }

  watch(isLocked, locked => (locked ? start() : stop()), { immediate: true });
  onBeforeUnmount(stop);

  return { now };
}
