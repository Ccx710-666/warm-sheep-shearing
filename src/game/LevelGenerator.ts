import { SHEEP_COLORS, type SheepColor, type SheepEntity } from './types';

export interface LevelConfig {
  level: number;
  sheep: SheepEntity[];
  basketQueue: SheepColor[];
  swingSpeed: number;
  tutorialText?: string;
}

export const PASTURE_BOUNDS = {
  x: 24,
  y: 264,
  w: 327,
  h: 400
};

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createRoamingSheep(id: number, color: SheepColor, speed: number): SheepEntity {
  const pad = 28;
  const x = PASTURE_BOUNDS.x + pad + Math.random() * (PASTURE_BOUNDS.w - pad * 2);
  const y = PASTURE_BOUNDS.y + pad + Math.random() * (PASTURE_BOUNDS.h - pad * 2);
  const angle = Math.random() * Math.PI * 2;
  return {
    id,
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    speed,
    color,
    radius: 21,
    removed: false,
    turnTimer: 1.5 + Math.random() * 2.5,
    hopPhase: Math.random() * Math.PI * 2
  };
}

export function generateLevel1(): LevelConfig {
  // 奶白6、樱粉3、薄荷绿3 -> 共12只，4个篮子
  const colors = shuffle<SheepColor>([
    'cream', 'cream', 'cream', 'cream', 'cream', 'cream',
    'sakura', 'sakura', 'sakura',
    'mint', 'mint', 'mint'
  ]);

  const sheep = colors.map((c, idx) => createRoamingSheep(idx + 1, c, 28 + Math.random() * 14));
  const basketQueue: SheepColor[] = ['cream', 'sakura', 'mint', 'cream'];

  return {
    level: 1,
    sheep,
    basketQueue,
    swingSpeed: 1.45,
    tutorialText: '看准时机点击屏幕，甩出绳圈套住目标颜色的小羊！'
  };
}

export function generateLevel2(): LevelConfig {
  // 6种颜色各6只，共36只，12个篮子
  const pool: SheepColor[] = [];
  for (const c of SHEEP_COLORS) {
    for (let i = 0; i < 6; i++) pool.push(c);
  }
  const colors = shuffle(pool);
  const basketQueue = shuffle<SheepColor>([
    'cream', 'sakura', 'mint', 'caramel', 'sky', 'red',
    'cream', 'sakura', 'mint', 'caramel', 'sky', 'red'
  ]);

  const fastTargets = new Set([basketQueue[0], basketQueue[1]]);
  const sheep = colors.map((c, idx) => {
    // 杂色羊走得更快，容易横穿挡住目标羊
    const speed = fastTargets.has(c) ? 38 + Math.random() * 22 : 58 + Math.random() * 34;
    return createRoamingSheep(idx + 1, c, speed);
  });

  return {
    level: 2,
    sheep,
    basketQueue,
    swingSpeed: 1.85
  };
}
