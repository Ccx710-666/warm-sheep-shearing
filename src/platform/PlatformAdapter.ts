export type SfxType =
  | 'click'
  | 'blocked'
  | 'shear'
  | 'basket_in'
  | 'basket_done'
  | 'win'
  | 'fail'
  | 'prop'
  | 'wake';

export interface OffscreenCanvasLike {
  width: number;
  height: number;
  getContext(type: '2d'): CanvasRenderingContext2D | null;
}

export type CanvasImageSourceLike = HTMLImageElement | HTMLCanvasElement | OffscreenCanvas;

/**
 * 平台适配层接口：
 * 逻辑层与渲染层仅依赖此接口，零 DOM 直接耦合，
 * 后续可直接替换为微信小游戏 (wx.*) 或抖音小游戏 (tt.*) 适配器。
 */
export interface PlatformAdapter {
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  getContext(): CanvasRenderingContext2D;
  createOffscreenCanvas(width: number, height: number): OffscreenCanvasLike;
  loadImage(src: string): Promise<CanvasImageSourceLike | null>;
  onPointerDown(handler: (x: number, y: number) => void): void;
  playSfx(type: SfxType): void;
  requestAnimationFrame(cb: (timestamp: number) => void): number;
  /**
   * 激励视频广告接口：
   * Web 端由游戏内“模拟激励视频弹窗”承接；
   * 微信/抖音小游戏端可在此处直接调用 wx.createRewardedVideoAd / tt.createRewardedVideoAd。
   */
  isNativeAdSupported(): boolean;
  showNativeRewardedAd?(onSuccess: () => void, onCancel?: () => void): void;
}
