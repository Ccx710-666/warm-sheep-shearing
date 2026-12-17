import { SHEEP_COLORS, type SheepColor, type SheepEntity } from './types';

export interface LevelConfig {
  level: number;
  sheep: SheepEntity[];
  basketQueue: SheepColor[];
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

function createRoamingSheep(
  id: number,
  color: SheepColor,
  speed: number,
  yMin: number,
  yMax: number,
  horizontalBias = false
): SheepEntity {
  const pad = 26;
  const x = PASTURE_BOUNDS.x + pad + Math.random() * (PASTURE_BOUNDS.w - pad * 2);
  const y = yMin + Math.random() * Math.max(10, yMax - yMin);
  const angle = horizontalBias
    ? (Math.random() < 0.5 ? 0 : Math.PI) + (Math.random() - 0.5) * 0.45
    : Math.random() * Math.PI * 2;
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
    hopPhase: Math.random() * Math.PI * 2,
    dashTimer: 0
  };
}

export function generateLevel1(): LevelConfig {
  const colors = shuffle<SheepColor>([
    'cream', 'cream', 'cream', 'cream', 'cream', 'cream',
    'sakura', 'sakura', 'sakura',
    'mint', 'mint', 'mint'
  ]);

  const yMin = PASTURE_BOUNDS.y + 30;
  const yMax = PASTURE_BOUNDS.y + PASTURE_BOUNDS.h - 30;
  const sheep = colors.map((c, idx) =>
    createRoamingSheep(idx + 1, c, 25 + Math.random() * 15, yMin, yMax)
  );
  const basketQueue: SheepColor[] = ['cream', 'sakura', 'mint', 'cream'];

  return {
    level: 1,
    sheep,
    basketQueue,
    tutorialText: '点击你想套的小羊，牧羊人就会朝那个方向丢出绳圈！'
  };
}

export function generateLevel2(): LevelConfig {
  const pool: SheepColor[] = [];
  for (const c of SHEEP_COLORS) {
    for (let i = 0; i < 6; i++) pool.push(c);
  }
  const colors = shuffle(pool);
  const basketQueue = shuffle<SheepColor>([
    'cream', 'sakura', 'mint', 'caramel', 'sky', 'red',
    'cream', 'sakura', 'mint', 'caramel', 'sky', 'red'
  ]);

  const initialTargets = new Set([basketQueue[0], basketQueue[1]]);
  const backYMin = PASTURE_BOUNDS.y + 28;
  const backYMax = PASTURE_BOUNDS.y + PASTURE_BOUNDS.h * 0.56;
  const frontYMin = PASTURE_BOUNDS.y + PASTURE_BOUNDS.h * 0.52;
  const frontYMax = PASTURE_BOUNDS.y + PASTURE_BOUNDS.h - 28;

  const sheep = colors.map((c, idx) => {
    const isTarget = initialTargets.has(c);
    if (isTarget) {
      // 目标颜色羊倾向于在中后排游走
      return createRoamingSheep(idx + 1, c, 36 + Math.random() * 20, backYMin, backYMax, false);
    }
    // 非目标杂色羊大量集中在前排通道横向来回巡逻，形成动态“人墙”
    return createRoamingSheep(idx + 1, c, 55 + Math.random() * 40, frontYMin, frontYMax, true);
  });

  return {
    level: 2,
    sheep,
    basketQueue
  };
}
