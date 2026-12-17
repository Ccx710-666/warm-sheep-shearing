import type {
  CanvasImageSourceLike,
  OffscreenCanvasLike,
  PlatformAdapter
} from '../platform/PlatformAdapter';
import { COLOR_META, SHEEP_COLORS } from './types';

export interface LoadedAssets {
  // 8 张羊：0..5 为 6 色羊，6 为害羞裸羊，7 为打瞌睡盖被子羊
  sheep: OffscreenCanvasLike[];
  // 8 张道具：0..5 为 6 色毛线球，6 为编织篮，7 为剪毛鲜花木拱门
  items: OffscreenCanvasLike[];
  // 4 张底部道具：0扩建草坪+1, 1加急编织篮, 2魔法吹风机, 3紧急打包/复活
  props: OffscreenCanvasLike[];
  // 3 张牧羊小人：0待机甩圈(IDLE), 1前倾丢圈(THROWING), 2双手后仰拉绳(PULLING)
  shepherd: OffscreenCanvasLike[];
}

export class AssetLoader {
  private platform: PlatformAdapter;

  constructor(platform: PlatformAdapter) {
    this.platform = platform;
  }

  public async loadAll(): Promise<LoadedAssets> {
    const [sheepImg, itemsImg, propsImg, shepherdImg] = await Promise.all([
      this.platform.loadImage('./assets/sprites_sheep.png'),
      this.platform.loadImage('./assets/sprites_items.png'),
      this.platform.loadImage('./assets/sprites_props.png'),
      this.platform.loadImage('./assets/sprites_shepherd.png')
    ]);

    const sheep = sheepImg
      ? this.sliceAndChromaKey(sheepImg, 2, 4)
      : this.buildFallbackSheep();

    const items = itemsImg
      ? this.sliceAndChromaKey(itemsImg, 2, 4)
      : this.buildFallbackItems();

    const props = propsImg
      ? this.sliceAndChromaKey(propsImg, 1, 4)
      : this.buildFallbackProps();

    const shepherd = shepherdImg
      ? this.sliceAndChromaKey(shepherdImg, 1, 3)
      : this.buildFallbackShepherd();

    return { sheep, items, props, shepherd };
  }

  /**
   * 将精灵图集均匀切分，并用离屏 Canvas 自动将纯白背景 (r>245 && g>245 && b>245) 的像素 Alpha 置为 0。
   */
  private sliceAndChromaKey(
    img: CanvasImageSourceLike,
    rows: number,
    cols: number
  ): OffscreenCanvasLike[] {
    const fullW = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width;
    const fullH = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height;
    const cellW = Math.floor(fullW / cols);
    const cellH = Math.floor(fullH / rows);
    const results: OffscreenCanvasLike[] = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = this.platform.createOffscreenCanvas(cellW, cellH);
        const ctx = cell.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, c * cellW, r * cellH, cellW, cellH, 0, 0, cellW, cellH);
          const imgData = ctx.getImageData(0, 0, cellW, cellH);
          const data = imgData.data;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245) {
              data[i + 3] = 0;
            }
          }
          ctx.putImageData(imgData, 0, 0);
        }
        results.push(cell);
      }
    }
    return results;
  }

  /**
   * 兜底手绘水粉风矢量贴图（当外部 assets/*.png 尚未放入时保证 100% 可玩）
   */
  private buildFallbackSheep(): OffscreenCanvasLike[] {
    const list: OffscreenCanvasLike[] = [];
    // 0..5 六色羊
    for (const colorKey of SHEEP_COLORS) {
      const meta = COLOR_META[colorKey];
      const c = this.platform.createOffscreenCanvas(128, 128);
      const ctx = c.getContext('2d')!;
      this.drawCuteSheep(ctx, meta.hex, meta.border, false, false);
      list.push(c);
    }
    // 6: 害羞裸羊
    const naked = this.platform.createOffscreenCanvas(128, 128);
    this.drawCuteSheep(naked.getContext('2d')!, '#FFE8D6', '#D6A684', true, false);
    list.push(naked);

    // 7: 打瞌睡盖被子羊
    const sleepy = this.platform.createOffscreenCanvas(128, 128);
    this.drawCuteSheep(sleepy.getContext('2d')!, '#EAE3D5', '#B0A08A', false, true);
    list.push(sleepy);

    return list;
  }

  private drawCuteSheep(
    ctx: CanvasRenderingContext2D,
    woolColor: string,
    borderColor: string,
    isNaked: boolean,
    isSleeping: boolean
  ): void {
    ctx.save();
    ctx.translate(64, 68);

    // 小脚
    ctx.fillStyle = '#6D4C3D';
    ctx.beginPath();
    ctx.roundRect(-24, 24, 12, 18, 5);
    ctx.roundRect(12, 24, 12, 18, 5);
    ctx.fill();

    // 身体
    ctx.fillStyle = woolColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 3;
    if (isNaked) {
      ctx.beginPath();
      ctx.ellipse(0, 6, 30, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      const puffs = [
        [-22, -4, 18],
        [22, -4, 18],
        [-14, 16, 18],
        [14, 16, 18],
        [0, -16, 20],
        [0, 8, 24]
      ];
      for (const [px, py, pr] of puffs) {
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 盖被子
    if (isSleeping) {
      ctx.fillStyle = '#8EC5B6';
      ctx.strokeStyle = '#578F80';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-34, -2, 68, 34, 14);
      ctx.fill();
      ctx.stroke();
    }

    // 羊头
    ctx.fillStyle = '#FFE8D2';
    ctx.strokeStyle = '#9C735B';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, -18, 20, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 耳朵
    ctx.fillStyle = '#F5CBB0';
    ctx.beginPath();
    ctx.ellipse(-22, -20, 9, 5, -0.35, 0, Math.PI * 2);
    ctx.ellipse(22, -20, 9, 5, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 眼睛
    ctx.strokeStyle = '#4A3328';
    ctx.fillStyle = '#4A3328';
    ctx.lineWidth = 2.5;
    if (isSleeping) {
      ctx.beginPath();
      ctx.arc(-8, -18, 4, 0, Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(8, -18, 4, 0, Math.PI);
      ctx.stroke();
      ctx.font = 'bold 14px sans-serif';
      ctx.fillStyle = '#6A8CAF';
      ctx.fillText('Z', 18, -32);
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('z', 28, -42);
    } else {
      ctx.beginPath();
      ctx.arc(-8, -19, 3, 0, Math.PI * 2);
      ctx.arc(8, -19, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 腮红
    ctx.fillStyle = isNaked ? 'rgba(255, 105, 130, 0.75)' : 'rgba(255, 145, 165, 0.5)';
    ctx.beginPath();
    ctx.ellipse(-13, -13, 5, 3, 0, 0, Math.PI * 2);
    ctx.ellipse(13, -13, 5, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private buildFallbackItems(): OffscreenCanvasLike[] {
    const list: OffscreenCanvasLike[] = [];
    for (const colorKey of SHEEP_COLORS) {
      const meta = COLOR_META[colorKey];
      const c = this.platform.createOffscreenCanvas(96, 96);
      const ctx = c.getContext('2d')!;
      ctx.save();
      ctx.translate(48, 48);
      ctx.fillStyle = meta.hex;
      ctx.strokeStyle = meta.border;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 毛线纹理
      ctx.beginPath();
      ctx.arc(-8, -6, 22, -0.5, 1.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(10, 6, 20, 2.2, 4.1);
      ctx.stroke();
      ctx.restore();
      list.push(c);
    }

    // 6: 编织篮
    const basket = this.platform.createOffscreenCanvas(128, 128);
    const bCtx = basket.getContext('2d')!;
    bCtx.save();
    bCtx.translate(64, 72);
    bCtx.fillStyle = '#D9A066';
    bCtx.strokeStyle = '#8C5828';
    bCtx.lineWidth = 4;
    bCtx.beginPath();
    bCtx.moveTo(-42, -16);
    bCtx.lineTo(42, -16);
    bCtx.lineTo(32, 32);
    bCtx.lineTo(-32, 32);
    bCtx.closePath();
    bCtx.fill();
    bCtx.stroke();
    bCtx.beginPath();
    bCtx.roundRect(-46, -24, 92, 12, 6);
    bCtx.fillStyle = '#EBB87C';
    bCtx.fill();
    bCtx.stroke();
    bCtx.restore();
    list.push(basket);

    // 7: 剪毛鲜花木拱门
    const arch = this.platform.createOffscreenCanvas(128, 128);
    const aCtx = arch.getContext('2d')!;
    aCtx.save();
    aCtx.translate(64, 108);
    aCtx.strokeStyle = '#8C5828';
    aCtx.fillStyle = '#C98A52';
    aCtx.lineWidth = 4;
    aCtx.beginPath();
    aCtx.arc(0, -40, 38, Math.PI, 0, false);
    aCtx.lineTo(38, 0);
    aCtx.lineTo(24, 0);
    aCtx.lineTo(24, -40);
    aCtx.arc(0, -40, 24, 0, Math.PI, true);
    aCtx.lineTo(-24, 0);
    aCtx.lineTo(-38, 0);
    aCtx.closePath();
    aCtx.fill();
    aCtx.stroke();
    // 鲜花点缀
    const flowers = [
      [-30, -58, '#FF9EB5'],
      [0, -76, '#FFE066'],
      [30, -58, '#9EE6C3']
    ] as const;
    for (const [fx, fy, fc] of flowers) {
      aCtx.fillStyle = fc;
      aCtx.beginPath();
      aCtx.arc(fx, fy, 8, 0, Math.PI * 2);
      aCtx.fill();
    }
    aCtx.restore();
    list.push(arch);

    return list;
  }

  private buildFallbackProps(): OffscreenCanvasLike[] {
    const labels = ['+1', '篮', '风', '包'];
    const bgColors = ['#A8E6CF', '#FFD3B6', '#A0D8EF', '#FFAAA5'];
    return labels.map((label, idx) => {
      const c = this.platform.createOffscreenCanvas(96, 96);
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = bgColors[idx];
      ctx.strokeStyle = '#7A5434';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(48, 48, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#5A3A22';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 48, 50);
      return c;
    });
  }

  private buildFallbackShepherd(): OffscreenCanvasLike[] {
    // 0: IDLE, 1: THROWING, 2: PULLING
    return [0, 1, 2].map((pose) => {
      const c = this.platform.createOffscreenCanvas(128, 128);
      const ctx = c.getContext('2d')!;
      ctx.save();
      ctx.translate(64, 72);
      if (pose === 1) ctx.rotate(0.14);
      if (pose === 2) ctx.rotate(-0.18);

      // 身体（温暖背带裤）
      ctx.fillStyle = '#E89B6C';
      ctx.strokeStyle = '#6E421D';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-18, -6, 36, 38, 12);
      ctx.fill();
      ctx.stroke();

      // 头部
      ctx.fillStyle = '#FFE3C8';
      ctx.beginPath();
      ctx.arc(0, -22, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 草帽
      ctx.fillStyle = '#F7D07A';
      ctx.beginPath();
      ctx.ellipse(0, -34, 24, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -36, 13, Math.PI, 0);
      ctx.fill();
      ctx.stroke();

      // 眼睛
      ctx.fillStyle = '#4A3328';
      ctx.beginPath();
      ctx.arc(-6, -21, 2.5, 0, Math.PI * 2);
      ctx.arc(6, -21, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // 手臂与绳圈姿态
      ctx.strokeStyle = '#6E421D';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      if (pose === 0) {
        ctx.beginPath();
        ctx.moveTo(16, 2);
        ctx.lineTo(28, -18);
        ctx.stroke();
        ctx.strokeStyle = '#C9965B';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(26, -28, 14, 7, -0.2, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pose === 1) {
        ctx.beginPath();
        ctx.moveTo(16, 0);
        ctx.lineTo(34, -8);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(-16, 4);
        ctx.lineTo(-30, -4);
        ctx.moveTo(16, 4);
        ctx.lineTo(30, -4);
        ctx.stroke();
      }
      ctx.restore();
      return c;
    });
  }
}
