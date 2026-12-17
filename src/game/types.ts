export type SheepColor =
  | 'cream'   // 0: 奶白
  | 'sakura'  // 1: 樱粉
  | 'mint'    // 2: 薄荷绿
  | 'caramel' // 3: 焦糖棕
  | 'sky'     // 4: 天空蓝
  | 'red';    // 5: 新春红

export type Direction = 'up' | 'down' | 'left' | 'right';

export type PropType = 'expand' | 'urgent_basket' | 'wind' | 'pack';

export const SHEEP_COLORS: SheepColor[] = [
  'cream',
  'sakura',
  'mint',
  'caramel',
  'sky',
  'red'
];

export const COLOR_META: Record<
  SheepColor,
  { name: string; hex: string; border: string; yarnIndex: number; sheepIndex: number }
> = {
  cream: { name: '奶白', hex: '#FFF4DC', border: '#D8B98A', yarnIndex: 0, sheepIndex: 0 },
  sakura: { name: '樱粉', hex: '#FFB7C5', border: '#D97A92', yarnIndex: 1, sheepIndex: 1 },
  mint: { name: '薄荷绿', hex: '#9EE6C3', border: '#57A982', yarnIndex: 2, sheepIndex: 2 },
  caramel: { name: '焦糖棕', hex: '#D6945A', border: '#8F572B', yarnIndex: 3, sheepIndex: 3 },
  sky: { name: '天空蓝', hex: '#95D5FF', border: '#4E94C4', yarnIndex: 4, sheepIndex: 4 },
  red: { name: '新春红', hex: '#F26B6B', border: '#B33939', yarnIndex: 5, sheepIndex: 5 }
};

export interface SheepEntity {
  id: number;
  row: number;
  col: number;
  color: SheepColor;
  dir: Direction;
  sleeping: boolean;
  removed: boolean;
  // 动画状态
  shakeTimer: number;
  wakeTimer: number;
  scaleX: number;
  scaleY: number;
}

export interface BasketSlot {
  id: number;
  color: SheepColor;
  count: number;
  target: number; // 默认 3
  isTemporary?: boolean;
  bounceTimer: number;
}

export interface FlyingYarn {
  x: number;
  y: number;
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  endX: number;
  endY: number;
  t: number;
  duration: number;
  color: SheepColor;
  targetType: 'basket' | 'tray';
  targetIndex: number;
}

export interface RunningSheepAnim {
  color: SheepColor;
  x: number;
  y: number;
  phase: 'to_arch' | 'sheared_exit';
  t: number;
  startX: number;
  startY: number;
  archX: number;
  archY: number;
  shearedTriggered: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
}

export interface ToastMessage {
  text: string;
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

export type GameScreen = 'start' | 'playing' | 'level_clear' | 'game_win' | 'game_over';

export interface AdModalState {
  active: boolean;
  title: string;
  desc: string;
  remaining: number;
  onReward: () => void;
}
