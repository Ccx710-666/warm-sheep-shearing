import type { PlatformAdapter } from '../platform/PlatformAdapter';
import { AssetLoader, type LoadedAssets } from './AssetLoader';
import { generateLevel1, generateLevel2, PASTURE_BOUNDS, type LevelConfig } from './LevelGenerator';
import {
  COLOR_META,
  type AdModalState,
  type BasketSlot,
  type FlyingYarn,
  type GameScreen,
  type LassoState,
  type NakedSheepExit,
  type Particle,
  type SheepColor,
  type SheepEntity,
  type ToastMessage
} from './types';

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

  // 绳圈状态机
  private readonly launcherPos = { x: 187.5, y: 735 };
  private lassoState: LassoState = 'SWINGING';
  private lassoAngle = 0; // 弧度，0 为正上方
  private lassoDir = 1;
  private lassoLength = 42;
  private readonly baseLassoLength = 42;
  private caughtSheep: SheepEntity | null = null;

  private nakedExits: NakedSheepExit[] = [];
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
  private readonly trayY = 162;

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
    this.lassoState = 'SWINGING';
    this.lassoAngle = 0;
    this.lassoDir = 1;
    this.lassoLength = this.baseLassoLength;
    this.caughtSheep = null;
    this.nakedExits = [];
    this.flyingYarns = [];
    this.particles = [];
    this.toasts = [];
    this.tutorialTimer = level === 1 ? 6 : 0;
    this.screen = 'playing';
  }

  private update(dt: number): void {
    this.animTime += dt;
    if (this.tutorialTimer > 0) this.tutorialTimer = Math.max(0, this.tutorialTimer - dt);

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

    this.updateRoamingSheep(dt);
    this.updateLasso(dt);
    this.updateNakedExits(dt);
    this.updateFlyingYarns(dt);
    this.updateParticles(dt);

    for (const b of this.baskets) {
      if (b.bounceTimer > 0) b.bounceTimer = Math.max(0, b.bounceTimer - dt);
    }

    for (let i = this.toasts.length - 1; i >= 0; i--) {
      const t = this.toasts[i];
      t.life += dt;
      t.y -= 18 * dt;
      if (t.life >= t.maxLife) this.toasts.splice(i, 1);
    }
  }

  private updateRoamingSheep(dt: number): void {
    const minX = PASTURE_BOUNDS.x + 24;
    const maxX = PASTURE_BOUNDS.x + PASTURE_BOUNDS.w - 24;
    const minY = PASTURE_BOUNDS.y + 24;
    const maxY = PASTURE_BOUNDS.y + PASTURE_BOUNDS.h - 24;

    for (const s of this.levelConfig.sheep) {
      if (s.removed) continue;
      s.hopPhase += dt * (4 + s.speed * 0.06);
      s.x += s.vx * dt;
      s.y += s.vy * dt;

      if (s.x < minX) {
        s.x = minX;
        s.vx = Math.abs(s.vx);
      } else if (s.x > maxX) {
        s.x = maxX;
        s.vx = -Math.abs(s.vx);
      }

      if (s.y < minY) {
        s.y = minY;
        s.vy = Math.abs(s.vy);
      } else if (s.y > maxY) {
        s.y = maxY;
        s.vy = -Math.abs(s.vy);
      }

      s.turnTimer -= dt;
      if (s.turnTimer <= 0) {
        s.turnTimer = 1.6 + Math.random() * 2.6;
        const delta = (Math.random() - 0.5) * 1.1;
        const curAngle = Math.atan2(s.vy, s.vx) + delta;
        s.vx = Math.cos(curAngle) * s.speed;
        s.vy = Math.sin(curAngle) * s.speed;
      }
    }
  }

  private updateLasso(dt: number): void {
    const maxAngle = (65 * Math.PI) / 180;

    if (this.lassoState === 'SWINGING') {
      this.lassoAngle += this.lassoDir * this.levelConfig.swingSpeed * dt;
      if (this.lassoAngle >= maxAngle) {
        this.lassoAngle = maxAngle;
        this.lassoDir = -1;
      } else if (this.lassoAngle <= -maxAngle) {
        this.lassoAngle = -maxAngle;
        this.lassoDir = 1;
      }
      return;
    }

    const tip = this.getLassoTip();

    if (this.lassoState === 'EXTENDING') {
      const extendSpeed = 720;
      this.lassoLength += extendSpeed * dt;
      const newTip = this.getLassoTip();

      // 检测套索头部与牧场内小羊的圆形碰撞
      for (const s of this.levelConfig.sheep) {
        if (s.removed) continue;
        if (Math.hypot(newTip.x - s.x, newTip.y - s.y) <= s.radius + 10) {
          s.removed = true;
          this.caughtSheep = s;
          this.lassoState = 'RETRACTING';
          this.platform.playSfx('click');
          return;
        }
      }

      // 碰到牧场顶部或左右边界未套中
      if (
        newTip.y <= PASTURE_BOUNDS.y ||
        newTip.x <= PASTURE_BOUNDS.x ||
        newTip.x >= PASTURE_BOUNDS.x + PASTURE_BOUNDS.w ||
        this.lassoLength > 560
      ) {
        this.lassoState = 'RETRACTING';
      }
      return;
    }

    if (this.lassoState === 'RETRACTING') {
      const retractSpeed = this.caughtSheep ? 460 : 680;
      this.lassoLength -= retractSpeed * dt;
      if (this.caughtSheep) {
        this.caughtSheep.x = tip.x;
        this.caughtSheep.y = tip.y;
      }
      if (this.lassoLength <= this.baseLassoLength) {
        this.lassoLength = this.baseLassoLength;
        this.lassoState = 'SWINGING';
        if (this.caughtSheep) {
          const sheep = this.caughtSheep;
          this.caughtSheep = null;
          this.onSheepCaughtAndReturned(sheep.color);
        }
      }
    }
  }

  private getLassoTip(): { x: number; y: number } {
    return {
      x: this.launcherPos.x + Math.sin(this.lassoAngle) * this.lassoLength,
      y: this.launcherPos.y - Math.cos(this.lassoAngle) * this.lassoLength
    };
  }

  private onSheepCaughtAndReturned(color: SheepColor): void {
    const sx = this.launcherPos.x;
    const sy = this.launcherPos.y - 36;
    this.platform.playSfx('shear');

    // 爆出白色棉花粒子
    for (let i = 0; i < 16; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 50 + Math.random() * 100;
      this.particles.push({
        x: sx,
        y: sy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        size: 5 + Math.random() * 7,
        color: '#FFFFFF',
        alpha: 1,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.25,
        gravity: 160
      });
    }

    // 原地生成害羞裸羊向屏幕外跑去
    this.nakedExits.push({
      x: sx,
      y: sy,
      vx: Math.random() < 0.5 ? -260 : 260,
      t: 0
    });

    // 匹配顶部编织篮
    const basketIdx = this.baskets.findIndex((b) => b.color === color && b.count < b.target);
    if (basketIdx !== -1) {
      const pos = this.getBasketPos(basketIdx);
      this.spawnFlyingYarn(sx, sy, pos.x, pos.y, color, 'basket', basketIdx);
      return;
    }

    // 不匹配则飞入暂存草坪
    const emptyIdx = this.tray.findIndex((slot) => slot === null);
    if (emptyIdx !== -1) {
      this.tray[emptyIdx] = color;
      const pos = this.getTraySlotPos(emptyIdx);
      this.spawnFlyingYarn(sx, sy, pos.x, pos.y, color, 'tray', emptyIdx);
    } else {
      // 暂存草坪已满且再次套回不匹配的颜色 -> 触发失败复活弹窗
      this.platform.playSfx('fail');
      this.screen = 'game_over';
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
      ctrlX: (sx + ex) / 2 + (sx < 187 ? -40 : 40),
      ctrlY: (sy + ey) / 2 - 40,
      endX: ex,
      endY: ey,
      t: 0,
      duration: 0.38,
      color,
      targetType,
      targetIndex
    });
  }

  private updateNakedExits(dt: number): void {
    for (let i = this.nakedExits.length - 1; i >= 0; i--) {
      const n = this.nakedExits[i];
      n.t += dt;
      n.x += n.vx * dt;
      if (n.x < -50 || n.x > 425) {
        this.nakedExits.splice(i, 1);
      }
    }
  }

  private updateFlyingYarns(dt: number): void {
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
          this.onYarnArriveBasket(fy.targetIndex);
        } else {
          this.checkWinState();
        }
      }
    }
  }

  private onYarnArriveBasket(basketIdx: number): void {
    const basket = this.baskets[basketIdx];
    if (!basket) return;
    basket.count++;
    basket.bounceTimer = 0.25;
    this.platform.playSfx('basket_in');

    if (basket.count >= basket.target) {
      this.platform.playSfx('basket_done');
      const pos = this.getBasketPos(basketIdx);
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

    this.checkWinState();
  }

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

  private checkWinState(): void {
    const remainingSheep = this.levelConfig.sheep.filter((s) => !s.removed).length;
    const trayHasItems = this.tray.some((t) => t !== null);
    if (remainingSheep === 0 && !trayHasItems && this.flyingYarns.length === 0 && !this.caughtSheep) {
      this.platform.playSfx('win');
      this.screen = this.currentLevel === 1 ? 'level_clear' : 'game_win';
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
      if (p.life >= p.maxLife) this.particles.splice(i, 1);
    }
  }

  private handlePointerDown(x: number, y: number): void {
    if (this.adModal.active) return;

    if (this.screen === 'start') {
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
      if (x >= 67 && x <= 308 && y >= 425 && y <= 488) {
        this.triggerAd('清空 3 个暂存毛线球', '观看 3 秒模拟视频，立刻清理草坪并继续游戏', () => {
          this.clearThreeTrayItems();
          this.screen = 'playing';
        });
      } else if (x >= 107 && x <= 268 && y >= 506 && y <= 554) {
        this.platform.playSfx('click');
        this.startLevel(this.currentLevel);
      }
      return;
    }

    // playing 状态：先检测是否点击了右侧 +1 扩建槽
    if (!this.trayExpanded) {
      const lockPos = this.getTraySlotPos(5);
      if (Math.hypot(x - lockPos.x, y - lockPos.y) <= 26) {
        this.triggerAd('扩建草坪 +1', '观看 3 秒模拟视频，永久解锁第 6 个暂存槽', () => {
          this.trayExpanded = true;
          this.tray.push(null);
          this.addToast('已解锁第 6 个草坪槽！', 187, 210);
        });
        return;
      }
    }

    // 点击屏幕任意位置发射绳圈
    if (this.lassoState === 'SWINGING') {
      this.lassoState = 'EXTENDING';
      this.platform.playSfx('prop');
    }
  }

  private clearThreeTrayItems(): void {
    let removed = 0;
    for (let i = 0; i < this.tray.length && removed < 3; i++) {
      if (this.tray[i] !== null) {
        this.tray[i] = null;
        removed++;
      }
    }
    const compacted = this.tray.filter((c): c is SheepColor => c !== null);
    while (compacted.length < this.tray.length) compacted.push(null as unknown as SheepColor);
    this.tray = compacted.map((c) => c ?? null);
    this.addToast(`已清理 ${removed} 个毛线球，继续套羊吧！`, 187, 210);
  }

  private triggerAd(title: string, desc: string, onReward: () => void): void {
    if (this.platform.isNativeAdSupported() && this.platform.showNativeRewardedAd) {
      this.platform.showNativeRewardedAd(onReward);
      return;
    }
    this.platform.playSfx('click');
    this.adModal = { active: true, title, desc, remaining: 3.0, onReward };
  }

  private addToast(text: string, x: number, y: number): void {
    this.toasts.push({ text, x, y, life: 0, maxLife: 1.3 });
  }

  private getBasketPos(index: number): { x: number; y: number } {
    const startX = 225;
    const gap = 92;
    return { x: startX + index * gap, y: 62 };
  }

  private getTraySlotPos(index: number): { x: number; y: number } {
    return { x: 43 + index * 58, y: this.trayY };
  }

  // ==================== 渲染 ====================

  private render(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 375, 812);
    this.drawBackground(ctx);

    if (this.screen === 'start') {
      this.drawStartScreen(ctx);
      return;
    }

    this.drawTopBar(ctx);
    this.drawTray(ctx);
    this.drawPasture(ctx);
    this.drawLauncherAndLasso(ctx);
    this.drawNakedExits(ctx);
    this.drawFlyingYarns(ctx);
    this.drawParticles(ctx);
    this.drawToasts(ctx);

    if (this.screen === 'playing' && this.tutorialTimer > 0 && this.levelConfig.tutorialText) {
      this.drawTutorialBanner(ctx, this.levelConfig.tutorialText);
    }

    if (this.screen === 'level_clear') {
      this.drawModal(ctx, '第 1 关通关！', '套羊手艺真棒，准备迎接第 2 关挑战！', '进入第 2 关');
    } else if (this.screen === 'game_win') {
      this.drawModal(ctx, '恭喜全部通关！', '你真是牧场里最厉害的套羊大师！', '再玩一次');
    } else if (this.screen === 'game_over') {
      this.drawGameOverModal(ctx);
    }

    if (this.adModal.active) {
      this.drawAdModal(ctx);
    }
  }

  private drawBackground(ctx: CanvasRenderingContext2D): void {
    const sky = ctx.createLinearGradient(0, 0, 0, 240);
    sky.addColorStop(0, '#FFF6E3');
    sky.addColorStop(1, '#FCE7C8');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 375, 240);

    const grass = ctx.createLinearGradient(0, 190, 0, 812);
    grass.addColorStop(0, '#D4EDC2');
    grass.addColorStop(1, '#9FD082');
    ctx.fillStyle = grass;
    ctx.beginPath();
    ctx.moveTo(0, 200);
    ctx.quadraticCurveTo(187, 182, 375, 204);
    ctx.lineTo(375, 812);
    ctx.lineTo(0, 812);
    ctx.closePath();
    ctx.fill();
  }

  private drawStartScreen(ctx: CanvasRenderingContext2D): void {
    this.drawWoodSign(ctx, 37, 160, 301, 140, 22);
    ctx.fillStyle = '#5B3921';
    ctx.font = 'bold 34px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('暖暖剪羊毛', 187, 222);
    ctx.font = '16px "PingFang SC", sans-serif';
    ctx.fillStyle = '#8B5A3C';
    ctx.fillText('动态甩绳套羊版', 187, 262);

    if (this.assets?.sheep[0]) {
      const bob = Math.sin(this.animTime * 3) * 6;
      ctx.drawImage(this.assets.sheep[0] as CanvasImageSource, 123, 330 + bob, 128, 128);
    }

    this.drawWoodButton(ctx, 87, 500, 201, 72, '开始游戏', '#FF9F68', '#FFF');
  }

  private drawTopBar(ctx: CanvasRenderingContext2D): void {
    this.drawWoodSign(ctx, 14, 16, 138, 76, 14);
    ctx.fillStyle = '#5B3921';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`第 ${this.currentLevel} 关`, 28, 44);

    const leftCount = this.levelConfig.sheep.filter((s) => !s.removed).length + (this.caughtSheep ? 1 : 0);
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#7F5334';
    ctx.fillText(`剩余小羊: ${leftCount}`, 28, 72);

    this.baskets.forEach((b, idx) => {
      const pos = this.getBasketPos(idx);
      const scale = b.bounceTimer > 0 ? 1 + Math.sin((b.bounceTimer / 0.25) * Math.PI) * 0.16 : 1;
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.scale(scale, scale);

      if (this.assets?.items[6]) {
        ctx.drawImage(this.assets.items[6] as CanvasImageSource, -34, -22, 68, 68);
      }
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

  private drawTray(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(255, 244, 220, 0.82)';
    ctx.strokeStyle = '#B88454';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(12, this.trayY - 30, 351, 60, 18);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < 6; i++) {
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
    // 开放式木围栏牧场
    ctx.fillStyle = 'rgba(182, 224, 152, 0.55)';
    ctx.strokeStyle = '#8C5828';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(PASTURE_BOUNDS.x, PASTURE_BOUNDS.y, PASTURE_BOUNDS.w, PASTURE_BOUNDS.h, 20);
    ctx.fill();
    ctx.stroke();

    // 按 Y 坐标从小到大排序绘制（2.5D 遮挡层次感）
    const activeSheep = this.levelConfig.sheep
      .filter((s) => !s.removed)
      .sort((a, b) => a.y - b.y);

    for (const s of activeSheep) {
      const sprite = this.assets?.sheep[COLOR_META[s.color].sheepIndex];
      if (!sprite) continue;
      const hopY = Math.abs(Math.sin(s.hopPhase)) * 4;
      const squash = 1 + Math.sin(s.hopPhase * 2) * 0.05;
      const facing = s.vx < 0 ? -1 : 1;

      ctx.save();
      ctx.translate(s.x, s.y - hopY);
      ctx.scale(facing * squash, 2 - squash);
      ctx.drawImage(sprite as CanvasImageSource, -24, -24, 48, 48);
      ctx.restore();
    }
  }

  private drawLauncherAndLasso(ctx: CanvasRenderingContext2D): void {
    const tip = this.getLassoTip();

    // 摆动状态下绘制柔和半透明白色虚线瞄准辅助线
    if (this.lassoState === 'SWINGING') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(
        this.launcherPos.x + Math.sin(this.lassoAngle) * 440,
        this.launcherPos.y - Math.cos(this.lassoAngle) * 440
      );
      ctx.stroke();
      ctx.restore();
    }

    // 麻绳
    ctx.save();
    ctx.strokeStyle = '#C9965B';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(this.launcherPos.x, this.launcherPos.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();

    // 套索环 (Lasso)
    ctx.strokeStyle = '#A6723B';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 被套住回拉中的小羊（带轻微左右晃动惊讶动画）
    if (this.caughtSheep && this.assets) {
      const sprite = this.assets.sheep[COLOR_META[this.caughtSheep.color].sheepIndex];
      if (sprite) {
        ctx.save();
        ctx.translate(tip.x, tip.y);
        ctx.rotate(Math.sin(this.animTime * 28) * 0.18);
        ctx.drawImage(sprite as CanvasImageSource, -24, -24, 48, 48);
        ctx.restore();
      }
    }

    // 底部木桩底座
    ctx.save();
    ctx.translate(this.launcherPos.x, this.launcherPos.y + 10);
    ctx.fillStyle = '#B87B44';
    ctx.strokeStyle = '#6E421D';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-28, -14, 56, 36, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#E5B278';
    ctx.beginPath();
    ctx.arc(0, -10, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawNakedExits(ctx: CanvasRenderingContext2D): void {
    const sprite = this.assets?.sheep[6];
    if (!sprite) return;
    for (const n of this.nakedExits) {
      ctx.save();
      ctx.translate(n.x, n.y - Math.abs(Math.sin(n.t * 14)) * 10);
      ctx.scale(n.vx < 0 ? -1 : 1, 1);
      ctx.drawImage(sprite as CanvasImageSource, -24, -24, 48, 48);
      ctx.restore();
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
    ctx.roundRect(22, 212, 331, 34, 17);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#5B3921';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, 187.5, 233);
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
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#7F5334';
    ctx.fillText('看模拟广告清空 3 个暂存毛线球即可复活！', 187, 375);

    this.drawWoodButton(ctx, 67, 425, 241, 62, '看视频清空复活', '#FF8A5B', '#FFF');
    this.drawWoodButton(ctx, 107, 506, 161, 48, '重玩本关', '#D9C5A8', '#5B3921');
  }

  private drawAdModal(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(20, 14, 10, 0.72)';
    ctx.fillRect(0, 0, 375, 812);
    this.drawWoodSign(ctx, 32, 280, 311, 230, 22);
    ctx.fillStyle = '#5B3921';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`模拟激励视频：${this.adModal.title}`, 187, 336);

    ctx.font = '13px sans-serif';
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

  private drawWoodSign(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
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
