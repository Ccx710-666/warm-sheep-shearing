import type { PlatformAdapter } from '../platform/PlatformAdapter';
import { AssetLoader, type LoadedAssets } from './AssetLoader';
import { generateLevel1, generateLevel2, isPathClear, type LevelConfig } from './LevelGenerator';
import {
  COLOR_META,
  type AdModalState,
  type BasketSlot,
  type Direction,
  type FlyingYarn,
  type GameScreen,
  type Particle,
  type PropType,
  type RunningSheepAnim,
  type SheepColor,
  type ToastMessage
} from './types';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class WarmSheepGame {
  private platform: PlatformAdapter;
  private ctx: CanvasRenderingContext2D;
  private assets: LoadedAssets | null = null;

  private screen: GameScreen = 'start';
  private currentLevel = 1;
  private levelConfig!: LevelConfig;

  private baskets: BasketSlot[] = [];
  private basketQueue: SheepColor[] = [];
  private nextBasketId = 1;

  private tray: Array<SheepColor | null> = [null, null, null, null, null];
  private trayExpanded = false;

  private runningSheep: RunningSheepAnim[] = [];
  private flyingYarns: FlyingYarn[] = [];
  private particles: Particle[] = [];
  private toasts: ToastMessage[] = [];

  private adModal: AdModalState = {
    active: false,
    title: '',
    desc: '',
    remaining: 0,
    onReward: () => {}
  };

  private lastTime = 0;
  private animTime = 0;
  private tutorialTimer = 0;

  // 布局常量 (375 x 812)
  private readonly archPos = { x: 64, y: 175 };
  private readonly trayY = 252;
  private readonly pastureRect: Rect = { x: 20, y: 312, w: 335, h: 376 };
  private readonly propBarY = 716;

  constructor(platform: PlatformAdapter) {
    this.platform = platform;
    this.ctx = platform.getContext();
  }

  public async init(): Promise<void> {
    const loader = new AssetLoader(this.platform);
    this.assets = await loader.loadAll();
    this.platform.onPointerDown((x, y) => this.handlePointerDown(x, y));
    this.lastTime = performance.now();
    const loop = (now: number) => {
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;
      this.update(dt);
      this.render();
      this.platform.requestAnimationFrame(loop);
    };
    this.platform.requestAnimationFrame(loop);
  }

  private startLevel(level: number): void {
    this.currentLevel = level;
    this.levelConfig = level === 1 ? generateLevel1() : generateLevel2();
    this.basketQueue = [...this.levelConfig.basketQueue];
    this.baskets = [];
    for (let i = 0; i < 2; i++) {
      const c = this.basketQueue.shift();
      if (c) {
        this.baskets.push({ id: this.nextBasketId++, color: c, count: 0, target: 3, bounceTimer: 0 });
      }
    }
    this.tray = [null, null, null, null, null];
    this.trayExpanded = false;
    this.runningSheep = [];
    this.flyingYarns = [];
    this.particles = [];
    this.toasts = [];
    this.tutorialTimer = level === 1 ? 6 : 0;
    this.screen = 'playing';
  }

  private update(dt: number): void {
    this.animTime += dt;
    if (this.tutorialTimer > 0) this.tutorialTimer = Math.max(0, this.tutorialTimer - dt);

    // 模拟广告倒计时
    if (this.adModal.active) {
      this.adModal.remaining -= dt;
      if (this.adModal.remaining <= 0) {
        const reward = this.adModal.onReward;
        this.adModal.active = false;
        this.platform.playSfx('prop');
        reward();
      }
      return;
    }

    if (this.screen !== 'playing') {
      this.updateParticles(dt);
      return;
    }

    // 更新羊动画
    for (const s of this.levelConfig.sheep) {
      if (s.shakeTimer > 0) s.shakeTimer = Math.max(0, s.shakeTimer - dt);
      if (s.wakeTimer > 0) s.wakeTimer = Math.max(0, s.wakeTimer - dt);
    }

    for (const b of this.baskets) {
      if (b.bounceTimer > 0) b.bounceTimer = Math.max(0, b.bounceTimer - dt);
    }

    // 更新奔跑剪毛的小羊
    for (let i = this.runningSheep.length - 1; i >= 0; i--) {
      const rs = this.runningSheep[i];
      rs.t += dt;
      if (rs.phase === 'to_arch') {
        const dur = 0.28;
        const p = Math.min(1, rs.t / dur);
        const ease = 1 - Math.pow(1 - p, 2);
        rs.x = rs.startX + (rs.archX - rs.startX) * ease;
        rs.y = rs.startY + (rs.archY - rs.startY) * ease - Math.sin(p * Math.PI) * 18;
        if (p >= 1) {
          rs.phase = 'sheared_exit';
          rs.t = 0;
          if (!rs.shearedTriggered) {
            rs.shearedTriggered = true;
            this.onSheepPassArch(rs.color, rs.archX, rs.archY);
          }
        }
      } else {
        const dur = 0.55;
        const p = Math.min(1, rs.t / dur);
        rs.x = rs.archX + p * 340;
        rs.y = rs.archY - Math.abs(Math.sin(p * Math.PI * 3)) * 12;
        if (p >= 1) {
          this.runningSheep.splice(i, 1);
        }
      }
    }

    // 更新飞行毛线球
    for (let i = this.flyingYarns.length - 1; i >= 0; i--) {
      const fy = this.flyingYarns[i];
      fy.t += dt;
      const p = Math.min(1, fy.t / fy.duration);
      const inv = 1 - p;
      fy.x = inv * inv * fy.startX + 2 * inv * p * fy.ctrlX + p * p * fy.endX;
      fy.y = inv * inv * fy.startY + 2 * inv * p * fy.ctrlY + p * p * fy.endY;

      if (p >= 1) {
        this.flyingYarns.splice(i, 1);
        if (fy.targetType === 'basket') {
          this.onYarnArriveBasket(fy.targetIndex, fy.color);
        } else {
          this.checkGameState();
        }
      }
    }

    this.updateParticles(dt);

    for (let i = this.toasts.length - 1; i >= 0; i--) {
      const t = this.toasts[i];
      t.life += dt;
      t.y -= 18 * dt;
      if (t.life >= t.maxLife) this.toasts.splice(i, 1);
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.alpha = Math.max(0, 1 - p.life / p.maxLife);
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
      }
    }
  }

  private onSheepPassArch(color: SheepColor, ax: number, ay: number): void {
    this.platform.playSfx('shear');
    // 爆出白色棉花粒子
    for (let i = 0; i < 14; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 90;
      this.particles.push({
        x: ax,
        y: ay - 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        size: 5 + Math.random() * 7,
        color: '#FFFFFF',
        alpha: 1,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.25,
        gravity: 160
      });
    }

    // 寻找匹配的顶部篮子
    const basketIdx = this.baskets.findIndex((b) => b.color === color && b.count < b.target);
    if (basketIdx !== -1) {
      const pos = this.getBasketPos(basketIdx);
      this.spawnFlyingYarn(ax, ay - 10, pos.x, pos.y, color, 'basket', basketIdx);
      return;
    }

    // 否则滚入暂存草坪空位
    const emptyIdx = this.tray.findIndex((slot) => slot === null);
    if (emptyIdx !== -1) {
      this.tray[emptyIdx] = color;
      const pos = this.getTraySlotPos(emptyIdx);
      this.spawnFlyingYarn(ax, ay - 10, pos.x, pos.y, color, 'tray', emptyIdx);
    } else {
      this.checkGameState();
    }
  }

  private spawnFlyingYarn(
    sx: number,
    sy: number,
    ex: number,
    ey: number,
    color: SheepColor,
    targetType: 'basket' | 'tray',
    targetIndex: number
  ): void {
    this.flyingYarns.push({
      x: sx,
      y: sy,
      startX: sx,
      startY: sy,
      ctrlX: (sx + ex) / 2,
      ctrlY: Math.min(sy, ey) - 65,
      endX: ex,
      endY: ey,
      t: 0,
      duration: 0.36,
      color,
      targetType,
      targetIndex
    });
  }

  private onYarnArriveBasket(basketIdx: number, _color: SheepColor): void {
    const basket = this.baskets[basketIdx];
    if (!basket) return;
    basket.count++;
    basket.bounceTimer = 0.25;
    this.platform.playSfx('basket_in');

    if (basket.count >= basket.target) {
      this.platform.playSfx('basket_done');
      const pos = this.getBasketPos(basketIdx);
      // 撒花粒子
      const confettiColors = ['#FFB7C5', '#9EE6C3', '#FFE066', '#95D5FF', '#F26B6B'];
      for (let i = 0; i < 20; i++) {
        const angle = Math.random() * Math.PI * 2;
        const spd = 50 + Math.random() * 110;
        this.particles.push({
          x: pos.x,
          y: pos.y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 40,
          size: 4 + Math.random() * 4,
          color: confettiColors[i % confettiColors.length],
          alpha: 1,
          life: 0,
          maxLife: 0.65,
          gravity: 220
        });
      }

      if (basket.isTemporary) {
        this.baskets.splice(basketIdx, 1);
      } else {
        const nextColor = this.basketQueue.shift();
        if (nextColor) {
          this.baskets[basketIdx] = {
            id: this.nextBasketId++,
            color: nextColor,
            count: 0,
            target: 3,
            bounceTimer: 0.25
          };
          this.pullMatchingFromTray(basketIdx);
        } else {
          this.baskets.splice(basketIdx, 1);
        }
      }
    }

    this.checkGameState();
  }

  /**
   * 自动联动：新篮子换出时，立刻自动把暂存草坪中同色的毛线球吸进篮子
   */
  private pullMatchingFromTray(basketIdx: number): void {
    const basket = this.baskets[basketIdx];
    if (!basket) return;
    for (let i = 0; i < this.tray.length; i++) {
      if (basket.count >= basket.target) break;
      if (this.tray[i] === basket.color) {
        this.tray[i] = null;
        const from = this.getTraySlotPos(i);
        const to = this.getBasketPos(basketIdx);
        this.spawnFlyingYarn(from.x, from.y, to.x, to.y, basket.color, 'basket', basketIdx);
      }
    }
  }

  private checkGameState(): void {
    const remainingSheep = this.levelConfig.sheep.filter((s) => !s.removed).length;
    const trayHasItems = this.tray.some((t) => t !== null);

    if (remainingSheep === 0 && !trayHasItems && this.flyingYarns.length === 0) {
      this.platform.playSfx('win');
      this.screen = this.currentLevel === 1 ? 'level_clear' : 'game_win';
      return;
    }

    // 失败判定：暂存草坪全部填满，且场上没有任何可出栏的小羊能直接匹配顶部篮子
    const trayFull = this.tray.every((t) => t !== null);
    if (trayFull && this.flyingYarns.length === 0) {
      const occupied = this.getOccupiedSet();
      const basketColors = new Set(this.baskets.map((b) => b.color));
      const hasDirectMatch = this.levelConfig.sheep.some(
        (s) =>
          !s.removed &&
          !s.sleeping &&
          basketColors.has(s.color) &&
          isPathClear(s.row, s.col, s.dir, this.levelConfig.rows, this.levelConfig.cols, occupied)
      );
      if (!hasDirectMatch) {
        this.platform.playSfx('fail');
        this.screen = 'game_over';
      }
    }
  }

  private getOccupiedSet(): Set<string> {
    const set = new Set<string>();
    for (const s of this.levelConfig.sheep) {
      if (!s.removed) set.add(`${s.row},${s.col}`);
    }
    return set;
  }

  private handlePointerDown(x: number, y: number): void {
    if (this.adModal.active) return;

    if (this.screen === 'start') {
      // 开始按钮区域
      if (x >= 87 && x <= 288 && y >= 500 && y <= 572) {
        this.platform.playSfx('click');
        this.startLevel(1);
      }
      return;
    }

    if (this.screen === 'level_clear') {
      if (x >= 77 && x <= 298 && y >= 460 && y <= 526) {
        this.platform.playSfx('click');
        this.startLevel(2);
      }
      return;
    }

    if (this.screen === 'game_win') {
      if (x >= 77 && x <= 298 && y >= 470 && y <= 536) {
        this.platform.playSfx('click');
        this.startLevel(1);
      }
      return;
    }

    if (this.screen === 'game_over') {
      // 紧急打包复活按钮
      if (x >= 67 && x <= 308 && y >= 425 && y <= 488) {
        this.triggerPropAd('pack');
      } else if (x >= 107 && x <= 268 && y >= 506 && y <= 554) {
        this.platform.playSfx('click');
        this.startLevel(this.currentLevel);
      }
      return;
    }

    // playing 状态：
    // 1. 点击暂存草坪第 6 个带锁扩建槽
    if (!this.trayExpanded) {
      const lockPos = this.getTraySlotPos(5);
      if (Math.hypot(x - lockPos.x, y - lockPos.y) <= 26) {
        this.triggerPropAd('expand');
        return;
      }
    }

    // 2. 点击底部 4 个道具按钮
    const propTypes: PropType[] = ['expand', 'urgent_basket', 'wind', 'pack'];
    for (let i = 0; i < 4; i++) {
      const bx = 18 + i * 88;
      const by = this.propBarY;
      if (x >= bx && x <= bx + 78 && y >= by && y <= by + 72) {
        this.triggerPropAd(propTypes[i]);
        return;
      }
    }

    // 3. 点击牧场小羊
    this.handlePastureClick(x, y);
  }

  private handlePastureClick(x: number, y: number): void {
    const { rows, cols, sheep } = this.levelConfig;
    const cellW = this.pastureRect.w / cols;
    const cellH = this.pastureRect.h / rows;
    const col = Math.floor((x - this.pastureRect.x) / cellW);
    const row = Math.floor((y - this.pastureRect.y) / cellH);
    if (row < 0 || row >= rows || col < 0 || col >= cols) return;

    const target = sheep.find((s) => !s.removed && s.row === row && s.col === col);
    if (!target) return;

    const center = this.getCellCenter(row, col);

    if (target.sleeping) {
      target.shakeTimer = 0.25;
      this.platform.playSfx('blocked');
      this.addToast('小羊正在打瞌睡，先移走旁边的羊吧~', center.x, center.y - 24);
      return;
    }

    const occupied = this.getOccupiedSet();
    if (!isPathClear(target.row, target.col, target.dir, rows, cols, occupied)) {
      target.shakeTimer = 0.3;
      this.platform.playSfx('blocked');
      this.addToast('前面有羊挡住啦~', center.x, center.y - 24);
      return;
    }

    // 无阻挡，出栏！
    target.removed = true;
    this.platform.playSfx('click');
    this.wakeAdjacentSleepingSheep(target.row, target.col);

    this.runningSheep.push({
      color: target.color,
      x: center.x,
      y: center.y,
      phase: 'to_arch',
      t: 0,
      startX: center.x,
      startY: center.y,
      archX: this.archPos.x,
      archY: this.archPos.y,
      shearedTriggered: false
    });
  }

  private wakeAdjacentSleepingSheep(r: number, c: number): void {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1]
    ];
    for (const [dr, dc] of dirs) {
      const neighbor = this.levelConfig.sheep.find(
        (s) => !s.removed && s.sleeping && s.row === r + dr && s.col === c + dc
      );
      if (neighbor) {
        neighbor.sleeping = false;
        neighbor.wakeTimer = 0.4;
        this.platform.playSfx('wake');
        const pos = this.getCellCenter(neighbor.row, neighbor.col);
        this.addToast('小羊醒来啦！', pos.x, pos.y - 22);
      }
    }
  }

  private triggerPropAd(type: PropType): void {
    if (type === 'expand' && this.trayExpanded) {
      this.addToast('草坪已经扩建过啦~', 187, 230);
      return;
    }

    const meta: Record<PropType, { title: string; desc: string }> = {
      expand: { title: '扩建草坪 +1', desc: '观看 3 秒模拟视频，永久解锁第 6 个暂存槽' },
      urgent_basket: { title: '加急编织篮', desc: '观看 3 秒模拟视频，立刻吸走草坪中最多的同色毛线' },
      wind: { title: '魔法吹风机', desc: '观看 3 秒模拟视频，重洗羊群颜色并将急需色吹到外层' },
      pack: { title: '紧急打包', desc: '观看 3 秒模拟视频，立刻打包移走暂存草坪前 3 个毛线球' }
    };

    const runReward = () => {
      if (this.screen === 'game_over') {
        this.screen = 'playing';
      }
      if (type === 'expand') {
        this.trayExpanded = true;
        this.tray.push(null);
        this.addToast('已解锁第 6 个草坪槽！', 187, 220);
      } else if (type === 'urgent_basket') {
        this.applyUrgentBasket();
      } else if (type === 'wind') {
        this.applyMagicWind();
      } else if (type === 'pack') {
        this.applyEmergencyPack();
      }
    };

    if (this.platform.isNativeAdSupported() && this.platform.showNativeRewardedAd) {
      this.platform.showNativeRewardedAd(runReward);
      return;
    }

    this.platform.playSfx('click');
    this.adModal = {
      active: true,
      title: meta[type].title,
      desc: meta[type].desc,
      remaining: 3.0,
      onReward: runReward
    };
  }

  private applyUrgentBasket(): void {
    const counts = new Map<SheepColor, number>();
    for (const c of this.tray) {
      if (c) counts.set(c, (counts.get(c) || 0) + 1);
    }
    let bestColor: SheepColor = this.baskets[0]?.color || 'cream';
    let bestCount = -1;
    for (const [c, cnt] of counts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestColor = c;
      }
    }
    const newIdx = this.baskets.length;
    this.baskets.push({
      id: this.nextBasketId++,
      color: bestColor,
      count: 0,
      target: 3,
      isTemporary: true,
      bounceTimer: 0.25
    });
    this.pullMatchingFromTray(newIdx);
    this.addToast(`加急篮子已就位 (${COLOR_META[bestColor].name})！`, 187, 130);
  }

  private applyMagicWind(): void {
    const activeSheep = this.levelConfig.sheep.filter((s) => !s.removed);
    if (activeSheep.length === 0) return;

    const occupied = this.getOccupiedSet();
    const outerSheep = activeSheep.filter(
      (s) =>
        !s.sleeping &&
        isPathClear(s.row, s.col, s.dir, this.levelConfig.rows, this.levelConfig.cols, occupied)
    );
    const neededColors = this.baskets.map((b) => b.color);

    // 收集所有在场羊的颜色池并打乱
    const pool = activeSheep.map((s) => s.color);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    // 优先把顶部篮子急需的颜色换到无阻挡的外层
    for (const os of outerSheep) {
      const idx = pool.findIndex((c) => neededColors.includes(c));
      if (idx !== -1) {
        os.color = pool.splice(idx, 1)[0];
      } else {
        os.color = pool.pop()!;
      }
    }
    for (const s of activeSheep) {
      if (!outerSheep.includes(s)) {
        s.color = pool.pop()!;
      }
    }

    // 微风粒子
    for (let i = 0; i < 24; i++) {
      this.particles.push({
        x: 30,
        y: 330 + Math.random() * 340,
        vx: 180 + Math.random() * 140,
        vy: -20 + Math.random() * 40,
        size: 4 + Math.random() * 4,
        color: '#E0F7FA',
        alpha: 1,
        life: 0,
        maxLife: 0.7,
        gravity: 0
      });
    }
    this.addToast('魔法微风吹过，急需色已到外层！', 187, 300);
  }

  private applyEmergencyPack(): void {
    let removedCount = 0;
    for (let i = 0; i < this.tray.length && removedCount < 3; i++) {
      if (this.tray[i] !== null) {
        this.tray[i] = null;
        removedCount++;
      }
    }
    // 紧凑前移
    const compacted = this.tray.filter((c): c is SheepColor => c !== null);
    while (compacted.length < this.tray.length) compacted.push(null as unknown as SheepColor);
    this.tray = compacted.map((c) => c ?? null);
    this.addToast(`已紧急打包 ${removedCount} 个毛线球！`, 187, 230);
    this.checkGameState();
  }

  private addToast(text: string, x: number, y: number): void {
    this.toasts.push({ text, x, y, life: 0, maxLife: 1.3 });
  }

  private getCellCenter(row: number, col: number): { x: number; y: number } {
    const cellW = this.pastureRect.w / this.levelConfig.cols;
    const cellH = this.pastureRect.h / this.levelConfig.rows;
    return {
      x: this.pastureRect.x + (col + 0.5) * cellW,
      y: this.pastureRect.y + (row + 0.5) * cellH
    };
  }

  private getBasketPos(index: number): { x: number; y: number } {
    const count = Math.max(2, this.baskets.length);
    const startX = count === 2 ? 225 : 195;
    const gap = count === 2 ? 92 : 66;
    return { x: startX + index * gap, y: 62 };
  }

  private getTraySlotPos(index: number): { x: number; y: number } {
    const startX = 43;
    const gap = 58;
    return { x: startX + index * gap, y: this.trayY };
  }

  // ==================== 渲染逻辑 ====================

  private render(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 375, 812);

    this.drawBackground(ctx);

    if (this.screen === 'start') {
      this.drawStartScreen(ctx);
      return;
    }

    this.drawTopBar(ctx);
    this.drawShearingStage(ctx);
    this.drawTray(ctx);
    this.drawPasture(ctx);
    this.drawPropBar(ctx);
    this.drawFlyingYarns(ctx);
    this.drawParticles(ctx);
    this.drawToasts(ctx);

    if (this.screen === 'playing' && this.tutorialTimer > 0 && this.levelConfig.tutorialText) {
      this.drawTutorialBanner(ctx, this.levelConfig.tutorialText);
    }

    if (this.screen === 'level_clear') {
      this.drawModal(ctx, '第 1 关通关！', '小羊们都剪好毛啦，准备迎接挑战吧~', '进入第 2 关');
    } else if (this.screen === 'game_win') {
      this.drawModal(ctx, '恭喜全部通关！', '你真是牧场里最棒的剪羊毛大师！', '再玩一次');
    } else if (this.screen === 'game_over') {
      this.drawGameOverModal(ctx);
    }

    if (this.adModal.active) {
      this.drawAdModal(ctx);
    }
  }

  private drawBackground(ctx: CanvasRenderingContext2D): void {
    // 温暖水粉天空
    const sky = ctx.createLinearGradient(0, 0, 0, 260);
    sky.addColorStop(0, '#FFF6E3');
    sky.addColorStop(1, '#FCE7C8');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 375, 260);

    // 柔和草地
    const grass = ctx.createLinearGradient(0, 200, 0, 812);
    grass.addColorStop(0, '#D4EDC2');
    grass.addColorStop(1, '#A9D68D');
    ctx.fillStyle = grass;
    ctx.beginPath();
    ctx.moveTo(0, 210);
    ctx.quadraticCurveTo(187, 190, 375, 215);
    ctx.lineTo(375, 812);
    ctx.lineTo(0, 812);
    ctx.closePath();
    ctx.fill();
  }

  private drawStartScreen(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    // 标题木牌
    this.drawWoodSign(ctx, 37, 160, 301, 140, 22);
    ctx.fillStyle = '#5B3921';
    ctx.font = 'bold 34px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('暖暖剪羊毛', 187, 222);
    ctx.font = '16px "PingFang SC", sans-serif';
    ctx.fillStyle = '#8B5A3C';
    ctx.fillText('羊年治愈系休闲小游戏', 187, 262);

    // 展示一只可爱小羊
    if (this.assets?.sheep[0]) {
      const bob = Math.sin(this.animTime * 3) * 6;
      ctx.drawImage(this.assets.sheep[0] as CanvasImageSource, 123, 330 + bob, 128, 128);
    }

    // 开始按钮
    this.drawWoodButton(ctx, 87, 500, 201, 72, '开始游戏', '#FF9F68', '#FFF');
    ctx.restore();
  }

  private drawTopBar(ctx: CanvasRenderingContext2D): void {
    // 左上角关卡与剩余数量
    this.drawWoodSign(ctx, 14, 16, 138, 76, 14);
    ctx.fillStyle = '#5B3921';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`第 ${this.currentLevel} 关`, 28, 44);

    const leftCount = this.levelConfig.sheep.filter((s) => !s.removed).length;
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#7F5334';
    ctx.fillText(`剩余小羊: ${leftCount}`, 28, 72);

    // 右上方编织篮
    this.baskets.forEach((b, idx) => {
      const pos = this.getBasketPos(idx);
      const scale = b.bounceTimer > 0 ? 1 + Math.sin((b.bounceTimer / 0.25) * Math.PI) * 0.16 : 1;
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.scale(scale, scale);

      if (this.assets?.items[6]) {
        ctx.drawImage(this.assets.items[6] as CanvasImageSource, -34, -22, 68, 68);
      }
      // 顶部挂牌
      ctx.fillStyle = '#FFF7EA';
      ctx.strokeStyle = '#8C5828';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-28, -42, 56, 26, 8);
      ctx.fill();
      ctx.stroke();

      const yarnIdx = COLOR_META[b.color].yarnIndex;
      if (this.assets?.items[yarnIdx]) {
        ctx.drawImage(this.assets.items[yarnIdx] as CanvasImageSource, -24, -40, 22, 22);
      }
      ctx.fillStyle = '#5B3921';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${b.count}/${b.target}`, 0, -24);
      ctx.restore();
    });
  }

  private drawShearingStage(ctx: CanvasRenderingContext2D): void {
    // 左侧剪毛鲜花木拱门
    if (this.assets?.items[7]) {
      ctx.drawImage(
        this.assets.items[7] as CanvasImageSource,
        this.archPos.x - 44,
        this.archPos.y - 68,
        88,
        88
      );
    }

    // 奔跑中的小羊
    for (const rs of this.runningSheep) {
      const spriteIdx = rs.phase === 'to_arch' ? COLOR_META[rs.color].sheepIndex : 6; // 6 为害羞裸羊
      const sprite = this.assets?.sheep[spriteIdx];
      if (sprite) {
        ctx.save();
        ctx.translate(rs.x, rs.y);
        const squash = rs.phase === 'to_arch' ? 1 + Math.sin(rs.t * 25) * 0.1 : 1;
        ctx.scale(squash, 2 - squash);
        ctx.drawImage(sprite as CanvasImageSource, -28, -28, 56, 56);
        ctx.restore();
      }
    }
  }

  private drawTray(ctx: CanvasRenderingContext2D): void {
    // 暂存草坪木托盘底板
    ctx.fillStyle = 'rgba(255, 244, 220, 0.78)';
    ctx.strokeStyle = '#B88454';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(12, this.trayY - 30, 351, 60, 18);
    ctx.fill();
    ctx.stroke();

    const totalSlots = 6;
    for (let i = 0; i < totalSlots; i++) {
      const pos = this.getTraySlotPos(i);
      const isLocked = i === 5 && !this.trayExpanded;

      ctx.fillStyle = isLocked ? '#D9C5A8' : '#8CC678';
      ctx.strokeStyle = '#6E4C2F';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 23, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (isLocked) {
        ctx.fillStyle = '#5B3921';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('+1', pos.x, pos.y + 5);
      } else {
        const color = this.tray[i];
        if (color && this.assets) {
          const yarnIdx = COLOR_META[color].yarnIndex;
          ctx.drawImage(this.assets.items[yarnIdx] as CanvasImageSource, pos.x - 19, pos.y - 19, 38, 38);
        }
      }
    }
  }

  private drawPasture(ctx: CanvasRenderingContext2D): void {
    // 木围栏外框
    ctx.fillStyle = 'rgba(182, 224, 152, 0.65)';
    ctx.strokeStyle = '#8C5828';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(this.pastureRect.x - 6, this.pastureRect.y - 6, this.pastureRect.w + 12, this.pastureRect.h + 12, 18);
    ctx.fill();
    ctx.stroke();

    const { rows, cols, sheep } = this.levelConfig;
    const cellW = this.pastureRect.w / cols;
    const cellH = this.pastureRect.h / rows;
    const size = Math.min(cellW, cellH) * 0.84;

    for (const s of sheep) {
      if (s.removed) continue;
      const center = this.getCellCenter(s.row, s.col);
      const shakeX = s.shakeTimer > 0 ? Math.sin(s.shakeTimer * 45) * 5 : 0;

      ctx.save();
      ctx.translate(center.x + shakeX, center.y);

      const spriteIdx = s.sleeping ? 7 : COLOR_META[s.color].sheepIndex;
      const sprite = this.assets?.sheep[spriteIdx];
      if (sprite) {
        ctx.drawImage(sprite as CanvasImageSource, -size / 2, -size / 2 - 4, size, size);
      }

      // 脚下木质小箭头（打瞌睡时不显示）
      if (!s.sleeping) {
        this.drawDirectionArrow(ctx, 0, size * 0.36, s.dir);
      }

      ctx.restore();
    }
  }

  private drawDirectionArrow(ctx: CanvasRenderingContext2D, x: number, y: number, dir: Direction): void {
    ctx.save();
    ctx.translate(x, y);
    const angle =
      dir === 'up' ? 0 : dir === 'right' ? Math.PI / 2 : dir === 'down' ? Math.PI : -Math.PI / 2;
    ctx.rotate(angle);
    ctx.fillStyle = '#8C5828';
    ctx.strokeStyle = '#FFF7EA';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(6, 3);
    ctx.lineTo(2, 3);
    ctx.lineTo(2, 7);
    ctx.lineTo(-2, 7);
    ctx.lineTo(-2, 3);
    ctx.lineTo(-6, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawPropBar(ctx: CanvasRenderingContext2D): void {
    const names = ['扩建+1', '加急篮', '吹风机', '紧急包'];
    for (let i = 0; i < 4; i++) {
      const bx = 18 + i * 88;
      const by = this.propBarY;
      this.drawWoodSign(ctx, bx, by, 78, 72, 14);
      if (this.assets?.props[i]) {
        ctx.drawImage(this.assets.props[i] as CanvasImageSource, bx + 17, by + 6, 44, 44);
      }
      ctx.fillStyle = '#5B3921';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(names[i], bx + 39, by + 64);

      // 右下角小视频图标
      ctx.fillStyle = '#FF7B54';
      ctx.beginPath();
      ctx.roundRect(bx + 54, by + 4, 20, 14, 4);
      ctx.fill();
      ctx.fillStyle = '#FFF';
      ctx.beginPath();
      ctx.moveTo(bx + 61, by + 7);
      ctx.lineTo(bx + 68, by + 11);
      ctx.lineTo(bx + 61, by + 15);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawFlyingYarns(ctx: CanvasRenderingContext2D): void {
    for (const fy of this.flyingYarns) {
      const sprite = this.assets?.items[COLOR_META[fy.color].yarnIndex];
      if (sprite) {
        ctx.drawImage(sprite as CanvasImageSource, fy.x - 18, fy.y - 18, 36, 36);
      }
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawToasts(ctx: CanvasRenderingContext2D): void {
    for (const t of this.toasts) {
      const alpha = Math.max(0, 1 - t.life / t.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 14px sans-serif';
      const w = ctx.measureText(t.text).width + 24;
      ctx.fillStyle = 'rgba(91, 57, 33, 0.88)';
      ctx.beginPath();
      ctx.roundRect(t.x - w / 2, t.y - 16, w, 28, 14);
      ctx.fill();
      ctx.fillStyle = '#FFF7EA';
      ctx.textAlign = 'center';
      ctx.fillText(t.text, t.x, t.y + 3);
      ctx.restore();
    }
  }

  private drawTutorialBanner(ctx: CanvasRenderingContext2D, text: string): void {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 247, 234, 0.94)';
    ctx.strokeStyle = '#FF9F68';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(42, 272, 291, 34, 17);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#5B3921';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 187, 294);
    ctx.restore();
  }

  private drawModal(ctx: CanvasRenderingContext2D, title: string, desc: string, btnText: string): void {
    ctx.fillStyle = 'rgba(40, 26, 16, 0.55)';
    ctx.fillRect(0, 0, 375, 812);
    this.drawWoodSign(ctx, 32, 280, 311, 270, 22);
    ctx.fillStyle = '#5B3921';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, 187, 345);
    ctx.font = '15px sans-serif';
    ctx.fillStyle = '#7F5334';
    ctx.fillText(desc, 187, 395);
    this.drawWoodButton(ctx, 77, 460, 221, 66, btnText, '#FF9F68', '#FFF');
  }

  private drawGameOverModal(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(40, 26, 16, 0.6)';
    ctx.fillRect(0, 0, 375, 812);
    this.drawWoodSign(ctx, 32, 270, 311, 300, 22);
    ctx.fillStyle = '#B33939';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('草坪满啦！', 187, 330);
    ctx.font = '15px sans-serif';
    ctx.fillStyle = '#7F5334';
    ctx.fillText('暂存草坪已满，看视频紧急打包即可复活！', 187, 375);

    this.drawWoodButton(ctx, 67, 425, 241, 62, '看视频打包复活', '#FF8A5B', '#FFF');
    this.drawWoodButton(ctx, 107, 506, 161, 48, '重新挑战', '#D9C5A8', '#5B3921');
  }

  private drawAdModal(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(20, 14, 10, 0.72)';
    ctx.fillRect(0, 0, 375, 812);
    this.drawWoodSign(ctx, 32, 280, 311, 230, 22);
    ctx.fillStyle = '#5B3921';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`模拟激励视频：${this.adModal.title}`, 187, 336);

    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#7F5334';
    ctx.fillText(this.adModal.desc, 187, 376);

    const sec = Math.ceil(this.adModal.remaining);
    ctx.fillStyle = '#FF7B54';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(`${sec}s`, 187, 440);
    ctx.font = '13px sans-serif';
    ctx.fillStyle = '#8B5A3C';
    ctx.fillText('倒计时结束自动发奖...', 187, 476);
  }

  private drawWoodSign(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.fillStyle = '#FFF5E1';
    ctx.strokeStyle = '#9C6635';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.stroke();
  }

  private drawWoodButton(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    text: string,
    bg: string,
    fg: string
  ): void {
    ctx.fillStyle = bg;
    ctx.strokeStyle = '#7A4922';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h / 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 1);
    ctx.textBaseline = 'alphabetic';
  }
}
